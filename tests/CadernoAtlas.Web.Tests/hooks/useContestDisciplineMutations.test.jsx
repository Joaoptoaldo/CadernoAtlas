import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { MutationSyncError as SharedMutationSyncError } from '../../../src/CadernoAtlas.Web/src/features/shared/mutationOutcome'
import { useContestDisciplineMutations } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineMutations'
import { clearAllUncertainDisciplineDeletions } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainDeletions'

const listPath = '/api/concursos/10/disciplinas'
const storageKey = 'cadernoatlas:uncertain-discipline-deletions'

const request = { nome: 'Direito Constitucional', ordem: 0 }

const disciplinas = [
  { id: 1, concursoId: 10, nome: 'Direito Constitucional', ordem: 0 },
  { id: 2, concursoId: 10, nome: 'Língua Portuguesa', ordem: 1 },
  { id: 3, concursoId: 10, nome: 'Raciocínio Lógico', ordem: 2 },
]

const createdDiscipline = {
  id: 4,
  concursoId: 10,
  nome: 'Direito Administrativo',
  ordem: 3,
}

const updatedDiscipline = {
  id: 1,
  concursoId: 10,
  nome: 'Direito Constitucional Atualizado',
  ordem: 0,
}

beforeEach(() => {
  clearAllUncertainDisciplineDeletions()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  clearAllUncertainDisciplineDeletions()
  sessionStorage.clear()
  vi.clearAllMocks()
})

function readStoredDeletions() {
  const stored = sessionStorage.getItem(storageKey)

  return stored ? JSON.parse(stored) : []
}

describe('useContestDisciplineMutations', () => {
  it('cadastra uma disciplina após consultar a lista existente', async () => {
    const apiGet = vi.fn().mockResolvedValue(disciplinas)
    const apiPost = vi.fn().mockResolvedValue(createdDiscipline)

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPost }),
    )

    await act(async () => {
      await expect(
        result.current.createDiscipline({
          nome: 'Direito Administrativo',
          ordem: 3,
        }),
      ).resolves.toEqual(createdDiscipline)
    })

    expect(apiGet).toHaveBeenCalledWith(listPath)
    expect(apiPost).toHaveBeenCalledWith(listPath, {
      nome: 'Direito Administrativo',
      ordem: 3,
    })
    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(result.current.state).toEqual({
      status: 'success',
      mode: 'create',
      discipline: createdDiscipline,
    })
  })

  it('não envia o cadastro quando a consulta inicial falha', async () => {
    const apiGet = vi.fn().mockRejectedValue(
      new Error('Falha ao consultar disciplinas'),
    )
    const apiPost = vi.fn()

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPost }),
    )

    await act(async () => {
      await expect(result.current.createDiscipline(request)).rejects.toThrow(
        'Falha ao consultar disciplinas',
      )
    })

    expect(apiPost).not.toHaveBeenCalled()
    expect(result.current.state).toMatchObject({
      status: 'error',
      mode: 'create',
    })
  })

  it('mantém o cadastro incerto quando encontra um único registro compatível', async () => {
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas)
      .mockResolvedValueOnce([...disciplinas, createdDiscipline])

    const apiPost = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPost }),
    )

    await act(async () => {
      await expect(result.current.createDiscipline({
        nome: 'Direito Administrativo',
        ordem: 3,
      })).rejects.toThrow('Failed to fetch')
    })

    expect(result.current.state.status).toBe('uncertain')
    expect(result.current.state.mode).toBe('create')

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state).toMatchObject({
      status: 'uncertain',
      mode: 'create',
      possibleMatch: createdDiscipline,
    })
    expect(result.current.state.message).toMatch(/não é possível confirmar/i)

    await expect(
      result.current.createDiscipline({
        nome: 'Direito Administrativo',
        ordem: 3,
      }),
    ).rejects.toThrow(/reconcilie a operação anterior/i)

    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('permite aceitar explicitamente um registro compatível após a reconciliação', async () => {
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas)
      .mockResolvedValueOnce([...disciplinas, createdDiscipline])

    const apiPost = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPost }),
    )

    await act(async () => {
      await expect(result.current.createDiscipline({
        nome: 'Direito Administrativo',
        ordem: 3,
      })).rejects.toThrow('Failed to fetch')
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    let acceptedDiscipline
    act(() => {
      acceptedDiscipline = result.current.acceptPossibleMatch()
    })

    expect(acceptedDiscipline).toEqual(createdDiscipline)
    expect(result.current.state).toMatchObject({
      status: 'reconciled',
      discipline: createdDiscipline,
    })
    expect(result.current.state.message).toMatch(/optou por utilizar/i)
    expect(result.current.acceptPossibleMatch()).toBeNull()

    await expect(result.current.reconcile()).rejects.toThrow(
      'Não existe uma operação pendente de reconciliação.',
    )

    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('mantém o cadastro incerto quando nenhum registro correspondente é encontrado', async () => {
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas)
      .mockResolvedValueOnce(disciplinas)

    const apiPost = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPost }),
    )

    await act(async () => {
      await expect(result.current.createDiscipline(request)).rejects.toThrow()
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state.status).toBe('uncertain')
    expect(result.current.state.message).toMatch(/ainda não confirmou/i)

    await expect(result.current.createDiscipline(request)).rejects.toThrow(
      /reconcilie a operação anterior/i,
    )

    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('não identifica automaticamente um cadastro quando há vários registros compatíveis', async () => {
    const anotherDiscipline = { ...createdDiscipline, id: 5 }

    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas)
      .mockResolvedValueOnce([
        ...disciplinas,
        createdDiscipline,
        anotherDiscipline,
      ])

    const apiPost = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPost }),
    )

    await act(async () => {
      await expect(result.current.createDiscipline({
        nome: 'Direito Administrativo',
        ordem: 3,
      })).rejects.toThrow()
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state.status).toBe('uncertain')
    expect(result.current.state.message).toMatch(/vários cadastros/i)
  })

  it('bloqueia uma segunda submissão enquanto a primeira está em andamento', async () => {
    let resolvePost

    const apiGet = vi.fn().mockResolvedValue(disciplinas)
    const apiPost = vi.fn(
      () =>
        new Promise((resolve) => {
          resolvePost = resolve
        }),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPost }),
    )

    let firstSubmission

    await act(async () => {
      firstSubmission = result.current.createDiscipline(request)

      await waitFor(() => {
        expect(apiPost).toHaveBeenCalledTimes(1)
      })
    })

    expect(result.current.isSubmitting).toBe(true)

    await expect(result.current.createDiscipline(request)).rejects.toThrow(
      /operação de disciplina em andamento/i,
    )

    expect(apiPost).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolvePost(createdDiscipline)
      await firstSubmission
    })

    expect(result.current.isSubmitting).toBe(false)
  })

  it('atualiza uma disciplina e envia somente nome e ordem', async () => {
    const apiGet = vi.fn().mockResolvedValue(disciplinas)
    const apiPut = vi.fn().mockResolvedValue(updatedDiscipline)

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPut }),
    )

    await act(async () => {
      await expect(
        result.current.updateDiscipline(1, {
          nome: 'Direito Constitucional Atualizado',
          ordem: 0,
        }),
      ).resolves.toEqual(updatedDiscipline)
    })

    expect(apiPut).toHaveBeenCalledWith(
      '/api/concursos/10/disciplinas/1',
      { nome: 'Direito Constitucional Atualizado', ordem: 0 },
    )

    expect(apiPut.mock.calls[0][1]).not.toHaveProperty('id')
    expect(apiPut.mock.calls[0][1]).not.toHaveProperty('concursoId')

    expect(result.current.state).toMatchObject({
      status: 'success',
      mode: 'edit',
      discipline: updatedDiscipline,
    })
  })

  it('confirma uma edição incerta pela consulta individual da disciplina', async () => {
    const apiPut = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )
    const apiGet = vi.fn().mockResolvedValue(updatedDiscipline)

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPut }),
    )

    await act(async () => {
      await expect(
        result.current.updateDiscipline(1, {
          nome: 'Direito Constitucional Atualizado',
          ordem: 0,
        }),
      ).rejects.toThrow('Failed to fetch')
    })

    expect(result.current.state.status).toBe('uncertain')

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toEqual(
        updatedDiscipline,
      )
    })

    expect(apiGet).toHaveBeenCalledWith('/api/concursos/10/disciplinas/1')
    expect(result.current.state).toMatchObject({
      status: 'success',
      mode: 'edit',
      discipline: updatedDiscipline,
    })
  })

  it('mantém a edição incerta quando os dados atuais diferem dos enviados', async () => {
    const disciplineWithOldData = { ...disciplinas[0] }

    const apiPut = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )
    const apiGet = vi.fn().mockResolvedValue(disciplineWithOldData)

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPut }),
    )

    await act(async () => {
      await expect(
        result.current.updateDiscipline(1, {
          nome: 'Direito Constitucional Atualizado',
          ordem: 0,
        }),
      ).rejects.toThrow()
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state.status).toBe('uncertain')

    await expect(
      result.current.updateDiscipline(1, {
        nome: 'Direito Constitucional Atualizado',
        ordem: 0,
      }),
    ).rejects.toThrow(/reconcilie a operação anterior/i)

    expect(apiPut).toHaveBeenCalledTimes(1)
  })

  it('informa quando a disciplina não existe durante uma edição', async () => {
    const apiPut = vi.fn().mockRejectedValue(
      new HttpError('Disciplina não encontrada.', 404),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiPut }),
    )

    await act(async () => {
      await expect(
        result.current.updateDiscipline(1, request),
      ).rejects.toThrow('Disciplina não encontrada.')
    })

    expect(result.current.state).toMatchObject({ status: 'not-found' })

    await act(async () => {
      await expect(
        result.current.updateDiscipline(1, request),
      ).rejects.toThrow()
    })

    expect(apiPut).toHaveBeenCalledTimes(2)
  })

  it('trata 400 na edição como erro, não como incerteza', async () => {
    const apiPut = vi.fn().mockRejectedValue(
      new HttpError('Nome inválido.', 400),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiPut }),
    )

    await act(async () => {
      await expect(
        result.current.updateDiscipline(1, request),
      ).rejects.toThrow('Nome inválido.')
    })

    expect(result.current.state).toMatchObject({
      status: 'error',
      mode: 'edit',
      message: 'Nome inválido.',
    })
  })

  it('exclui uma disciplina com sucesso', async () => {
    const apiGet = vi.fn().mockResolvedValue(
      disciplinas.filter((discipline) => discipline.id !== 1),
    )
    const apiDelete = vi.fn().mockResolvedValue(undefined)

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiDelete }),
    )

    await act(async () => {
      await expect(
        result.current.deleteDiscipline(disciplinas[0]),
      ).resolves.toBeUndefined()
    })

    expect(apiDelete).toHaveBeenCalledWith('/api/concursos/10/disciplinas/1')
    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(result.current.state).toMatchObject({
      status: 'deleted',
      disciplineId: 1,
      disciplineName: 'Direito Constitucional',
    })
    expect(readStoredDeletions()).toEqual([])
  })

  it('registra a exclusão incerta em sessionStorage quando o DELETE falha', async () => {
    const apiDelete = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiDelete }),
    )

    await act(async () => {
      await expect(
        result.current.deleteDiscipline(disciplinas[0]),
      ).rejects.toThrow('Failed to fetch')
    })

    expect(apiDelete).toHaveBeenCalledTimes(1)
    // O estado global não representa mais a exclusão incerta: o
    // acompanhamento é somente a coleção persistida.
    expect(result.current.state).toEqual({ status: 'idle' })
    expect(result.current.uncertainDeletions).toEqual([
      expect.objectContaining({
        concursoId: 10,
        disciplineId: 1,
        disciplineName: 'Direito Constitucional',
      }),
    ])

    expect(readStoredDeletions()).toEqual([
      expect.objectContaining({
        concursoId: 10,
        disciplineId: 1,
        disciplineName: 'Direito Constitucional',
        ordem: 0,
        operation: 'delete',
      }),
    ])

    await expect(
      result.current.deleteDiscipline(disciplinas[0]),
    ).rejects.toThrow(
      /esta disciplina possui uma exclusão não reconciliada/i,
    )

    expect(apiDelete).toHaveBeenCalledTimes(1)
  })

  it('reconcilia a exclusão incerta quando a disciplina não existe mais', async () => {
    const apiDelete = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )
    const apiGet = vi.fn().mockRejectedValue(
      new HttpError('Disciplina não encontrada.', 404),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiDelete }),
    )

    await act(async () => {
      await expect(
        result.current.deleteDiscipline(disciplinas[0]),
      ).rejects.toThrow()
    })

    expect(result.current.uncertainDeletions).toHaveLength(1)

    // A reconciliação genérica não seleciona a exclusão persistida.
    await expect(result.current.reconcile()).rejects.toThrow(
      'Não existe uma operação pendente de reconciliação.',
    )

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toBe(true)
    })

    expect(apiGet).toHaveBeenCalledWith('/api/concursos/10/disciplinas/1')
    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(result.current.state).toEqual({ status: 'idle' })
    expect(result.current.uncertainDeletions).toEqual([])
    expect(readStoredDeletions()).toEqual([])
  })

  it('mantém a exclusão incerta quando a disciplina ainda existe', async () => {
    const apiDelete = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )
    const apiGet = vi.fn().mockResolvedValue(disciplinas[0])

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiDelete }),
    )

    await act(async () => {
      await expect(
        result.current.deleteDiscipline(disciplinas[0]),
      ).rejects.toThrow()
    })

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toBe(false)
    })

    expect(result.current.state).toEqual({ status: 'idle' })
    expect(result.current.deleteReconciliationMessages[1]).toMatch(
      /ainda existe/i,
    )
    expect(result.current.uncertainDeletions).toHaveLength(1)
    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(readStoredDeletions()).toHaveLength(1)
  })

  it('mantém a exclusão incerta quando a consulta de reconciliação falha', async () => {
    const apiDelete = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )
    const apiGet = vi.fn().mockRejectedValue(
      new Error('Falha ao consultar disciplina'),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiDelete }),
    )

    await act(async () => {
      await expect(
        result.current.deleteDiscipline(disciplinas[0]),
      ).rejects.toThrow()
    })

    // A falha de consulta não relança: a mensagem fica no mapa da
    // exclusão e o registro permanece para uma nova consulta.
    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toBe(false)
    })

    expect(result.current.state).toEqual({ status: 'idle' })
    expect(result.current.deleteReconciliationMessages[1]).toBe(
      'Falha ao consultar disciplina',
    )
    expect(result.current.uncertainDeletions).toHaveLength(1)
    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(readStoredDeletions()).toHaveLength(1)
  })

  it('recupera uma exclusão incerta após desmontar e montar novamente e permite cadastrar', async () => {
    const apiDelete = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )

    const { result, unmount } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiDelete }),
    )

    await act(async () => {
      await expect(
        result.current.deleteDiscipline(disciplinas[0]),
      ).rejects.toThrow()
    })

    expect(result.current.uncertainDeletions).toHaveLength(1)

    unmount()

    const apiGet = vi.fn(async (path) => {
      if (path === '/api/concursos/10/disciplinas/1') {
        throw new HttpError('Disciplina não encontrada.', 404)
      }

      return disciplinas
    })
    const apiPost = vi.fn().mockResolvedValue(createdDiscipline)

    const secondRender = renderHook(() =>
      useContestDisciplineMutations({
        concursoId: 10,
        apiGet,
        apiPost,
        apiDelete,
      }),
    )

    expect(secondRender.result.current.state).toEqual({ status: 'idle' })
    expect(secondRender.result.current.uncertainDeletions).toEqual([
      expect.objectContaining({
        disciplineId: 1,
        disciplineName: 'Direito Constitucional',
      }),
    ])

    // Após a remontagem, um novo cadastro funciona e não apaga o
    // registro restaurado.
    await act(async () => {
      await expect(
        secondRender.result.current.createDiscipline({
          nome: 'Direito Administrativo',
          ordem: 3,
        }),
      ).resolves.toEqual(createdDiscipline)
    })

    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(readStoredDeletions()).toHaveLength(1)

    await act(async () => {
      await expect(
        secondRender.result.current.reconcileDelete(1),
      ).resolves.toBe(true)
    })

    expect(secondRender.result.current.uncertainDeletions).toEqual([])
    expect(readStoredDeletions()).toEqual([])
    expect(apiDelete).toHaveBeenCalledTimes(1)
  })

  it('reconcilia uma exclusão incerta restaurada de sessionStorage sem mutação anterior no hook', async () => {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([
        {
          concursoId: 10,
          disciplineId: 1,
          disciplineName: 'Direito Constitucional',
          ordem: 0,
          operation: 'delete',
          timestamp: Date.now(),
        },
      ]),
    )

    const apiGet = vi.fn().mockRejectedValue(
      new HttpError('Disciplina não encontrada.', 404),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet }),
    )

    expect(result.current.state).toEqual({ status: 'idle' })
    expect(result.current.uncertainDeletions).toEqual([
      expect.objectContaining({
        disciplineId: 1,
        disciplineName: 'Direito Constitucional',
      }),
    ])

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toBe(true)
    })

    expect(apiGet).toHaveBeenCalledWith('/api/concursos/10/disciplinas/1')
    expect(result.current.uncertainDeletions).toEqual([])
    expect(readStoredDeletions()).toEqual([])
  })

  it('acompanha o concurso atual ao trocar de concurso com registro incerto', async () => {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([
        {
          concursoId: 10,
          disciplineId: 1,
          disciplineName: 'Direito Constitucional',
          ordem: 0,
          operation: 'delete',
          timestamp: Date.now(),
        },
      ]),
    )

    const apiGet = vi.fn(async (path) => {
      if (path === '/api/concursos/10/disciplinas/1') {
        throw new HttpError('Disciplina não encontrada.', 404)
      }

      return disciplinas
    })
    const apiPost = vi.fn().mockResolvedValue(createdDiscipline)

    const { result, rerender } = renderHook(
      ({ concursoId }) =>
        useContestDisciplineMutations({ concursoId, apiGet, apiPost }),
      { initialProps: { concursoId: 10 } },
    )

    expect(result.current.state).toEqual({ status: 'idle' })
    expect(result.current.uncertainDeletions).toHaveLength(1)

    rerender({ concursoId: 20 })

    expect(result.current.state.status).toBe('idle')
    // A pendência do concurso 10 não aparece nem bloqueia o 20.
    expect(result.current.uncertainDeletions).toEqual([])

    await act(async () => {
      await expect(
        result.current.createDiscipline({
          nome: 'Direito Administrativo',
          ordem: 3,
        }),
      ).resolves.toEqual(createdDiscipline)
    })

    expect(apiPost).toHaveBeenCalledWith('/api/concursos/20/disciplinas', {
      nome: 'Direito Administrativo',
      ordem: 3,
    })
    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(result.current.state).toMatchObject({
      status: 'success',
      mode: 'create',
    })

    rerender({ concursoId: 10 })

    expect(result.current.state).toEqual({ status: 'idle' })
    expect(result.current.uncertainDeletions).toEqual([
      expect.objectContaining({
        disciplineId: 1,
        disciplineName: 'Direito Constitucional',
      }),
    ])

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toBe(true)
    })

    expect(result.current.uncertainDeletions).toEqual([])
    expect(readStoredDeletions()).toEqual([])
  })

  it('recupera a exclusão incerta a partir de sessionStorage após recarregar os módulos', async () => {
    // Escreve diretamente em sessionStorage, sem passar por
    // registerDeleteUncertain: a recuperação não pode vir do cache
    // em memória, que é descartado junto com os módulos.
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([
        {
          concursoId: 10,
          disciplineId: 1,
          disciplineName: 'Direito Constitucional',
          ordem: 0,
          operation: 'delete',
          timestamp: Date.now(),
        },
      ]),
    )

    vi.resetModules()

    const { useContestDisciplineMutations: freshHook } = await import(
      '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineMutations'
    )

    const apiGet = vi.fn().mockRejectedValue(
      new HttpError('Disciplina não encontrada.', 404),
    )

    const { result } = renderHook(() =>
      freshHook({ concursoId: 10, apiGet }),
    )

    expect(result.current.state).toEqual({ status: 'idle' })
    expect(result.current.uncertainDeletions).toEqual([
      expect.objectContaining({
        disciplineId: 1,
        disciplineName: 'Direito Constitucional',
      }),
    ])

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toBe(true)
    })

    expect(result.current.uncertainDeletions).toEqual([])
    expect(readStoredDeletions()).toEqual([])
  })

  it('informa MutationSyncError quando o cadastro é confirmado mas a lista não atualiza', async () => {
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas)
      .mockRejectedValueOnce(new Error('Falha ao atualizar a lista'))
    const apiPost = vi.fn().mockResolvedValue(createdDiscipline)

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPost }),
    )

    await act(async () => {
      await expect(
        result.current.createDiscipline({
          nome: 'Direito Administrativo',
          ordem: 3,
        }),
      ).rejects.toThrow(SharedMutationSyncError)
    })

    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(result.current.state).toMatchObject({
      status: 'sync-failed',
      mode: 'create',
    })
    expect(result.current.state.message).toMatch(/lista não pôde ser atualizada/i)
  })

  it('informa MutationSyncError quando a edição é confirmada mas a lista não atualiza', async () => {
    const apiGet = vi.fn().mockRejectedValue(
      new Error('Falha ao atualizar a lista'),
    )
    const apiPut = vi.fn().mockResolvedValue(updatedDiscipline)

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPut }),
    )

    await act(async () => {
      await expect(
        result.current.updateDiscipline(1, {
          nome: 'Direito Constitucional Atualizado',
          ordem: 0,
        }),
      ).rejects.toThrow(SharedMutationSyncError)
    })

    expect(apiPut).toHaveBeenCalledTimes(1)
    expect(result.current.state).toMatchObject({
      status: 'sync-failed',
      mode: 'edit',
    })
  })

  it('resolve para não encontrado quando a edição incerta não existe mais na reconciliação', async () => {
    const apiPut = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(updatedDiscipline)
    const apiGet = vi
      .fn()
      .mockRejectedValueOnce(
        new HttpError('Disciplina não encontrada.', 404),
      )
      .mockResolvedValue(disciplinas)

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPut }),
    )

    await act(async () => {
      await expect(
        result.current.updateDiscipline(1, {
          nome: 'Direito Constitucional Atualizado',
          ordem: 0,
        }),
      ).rejects.toThrow('Failed to fetch')
    })

    expect(result.current.state.status).toBe('uncertain')

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state).toMatchObject({ status: 'not-found' })
    expect(result.current.state.message).toMatch(
      /não foi encontrada durante a reconciliação/i,
    )

    // A reconciliação resolveu o caso terminal: novas operações
    // voltam a funcionar sem recarregar a aba.
    await act(async () => {
      await expect(
        result.current.updateDiscipline(1, {
          nome: 'Direito Constitucional Atualizado',
          ordem: 0,
        }),
      ).resolves.toEqual(updatedDiscipline)
    })

    expect(apiPut).toHaveBeenCalledTimes(2)
    expect(result.current.state).toMatchObject({
      status: 'success',
      mode: 'edit',
      discipline: updatedDiscipline,
    })
  })

  it('informa quando o concurso não existe durante um cadastro', async () => {
    const apiGet = vi.fn().mockResolvedValue(disciplinas)
    const apiPost = vi.fn().mockRejectedValue(
      new HttpError('Concurso não encontrado.', 404),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPost }),
    )

    await act(async () => {
      await expect(
        result.current.createDiscipline({
          nome: 'Direito Administrativo',
          ordem: 3,
        }),
      ).rejects.toThrow('Concurso não encontrado.')
    })

    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(result.current.state).toMatchObject({
      status: 'not-found',
      message:
        'O concurso selecionado não foi encontrado. Atualize a lista de concursos.',
    })
  })

  it('informa MutationSyncError quando a exclusão é confirmada mas a lista não atualiza', async () => {
    const apiGet = vi.fn().mockRejectedValue(
      new Error('Falha ao atualizar a lista'),
    )
    const apiDelete = vi.fn().mockResolvedValue(undefined)

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiDelete }),
    )

    await act(async () => {
      await expect(
        result.current.deleteDiscipline(disciplinas[0]),
      ).rejects.toThrow(SharedMutationSyncError)
    })

    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(result.current.state).toMatchObject({
      status: 'sync-failed',
      mode: 'delete',
    })
  })

  it('trata DELETE com 404 como exclusão já aplicada', async () => {
    const apiDelete = vi.fn().mockRejectedValue(
      new HttpError('Disciplina não encontrada.', 404),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiDelete }),
    )

    await act(async () => {
      await expect(
        result.current.deleteDiscipline(disciplinas[0]),
      ).resolves.toBeUndefined()
    })

    expect(apiDelete).toHaveBeenCalledWith('/api/concursos/10/disciplinas/1')
    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(result.current.state).toMatchObject({
      status: 'deleted',
      disciplineId: 1,
      disciplineName: 'Direito Constitucional',
    })
    expect(result.current.state.message).toMatch(/já havia sido excluída/i)
    expect(readStoredDeletions()).toEqual([])
  })

  it('bloqueia uma nova operação enquanto há uma incerta pendente', async () => {
    const apiGet = vi.fn().mockResolvedValue(disciplinas)
    const apiPost = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPost }),
    )

    await act(async () => {
      await expect(result.current.createDiscipline(request)).rejects.toThrow()
    })

    expect(result.current.state.status).toBe('uncertain')

    await expect(
      result.current.updateDiscipline(1, request),
    ).rejects.toThrow(/reconcilie a operação anterior/i)

    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('impede reconciliação sem operação pendente', async () => {
    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10 }),
    )

    await expect(result.current.reconcile()).rejects.toThrow(
      'Não existe uma operação pendente de reconciliação.',
    )
  })

  it('cadastra outra disciplina com uma exclusão incerta existente sem perder o registro', async () => {
    const apiDelete = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )
    const apiGet = vi.fn().mockResolvedValue(disciplinas)
    const apiPost = vi.fn().mockResolvedValue(createdDiscipline)

    const { result } = renderHook(() =>
      useContestDisciplineMutations({
        concursoId: 10,
        apiGet,
        apiPost,
        apiDelete,
      }),
    )

    await act(async () => {
      await expect(
        result.current.deleteDiscipline(disciplinas[0]),
      ).rejects.toThrow('Failed to fetch')
    })

    expect(readStoredDeletions()).toHaveLength(1)

    await act(async () => {
      await expect(
        result.current.createDiscipline({
          nome: 'Direito Administrativo',
          ordem: 3,
        }),
      ).resolves.toEqual(createdDiscipline)
    })

    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(result.current.state).toMatchObject({
      status: 'success',
      mode: 'create',
      discipline: createdDiscipline,
    })
    // O cadastro confirmado não resolve nem apaga a exclusão.
    expect(result.current.uncertainDeletions).toHaveLength(1)
    expect(readStoredDeletions()).toEqual([
      expect.objectContaining({ disciplineId: 1 }),
    ])
  })

  it('mantém cadastro incerto e exclusão incerta independentes nas duas reconciliações', async () => {
    const apiDelete = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )
    let listCalls = 0
    const apiGet = vi.fn(async (path) => {
      if (path === '/api/concursos/10/disciplinas/1') {
        throw new HttpError('Disciplina não encontrada.', 404)
      }

      listCalls += 1

      return listCalls === 1
        ? disciplinas
        : [...disciplinas, createdDiscipline]
    })
    const apiPost = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({
        concursoId: 10,
        apiGet,
        apiPost,
        apiDelete,
      }),
    )

    await act(async () => {
      await expect(
        result.current.deleteDiscipline(disciplinas[0]),
      ).rejects.toThrow()
    })

    await act(async () => {
      await expect(
        result.current.createDiscipline({
          nome: 'Direito Administrativo',
          ordem: 3,
        }),
      ).rejects.toThrow('Failed to fetch')
    })

    // As duas pendências coexistem sem uma sobrescrever a outra.
    expect(result.current.state).toMatchObject({
      status: 'uncertain',
      mode: 'create',
    })
    expect(result.current.uncertainDeletions).toHaveLength(1)
    expect(readStoredDeletions()).toHaveLength(1)

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state).toMatchObject({
      status: 'uncertain',
      mode: 'create',
      possibleMatch: createdDiscipline,
    })
    expect(readStoredDeletions()).toHaveLength(1)

    // Reconciliar a exclusão (404) não apaga a pendência do
    // cadastro nem o possibleMatch.
    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toBe(true)
    })

    expect(result.current.uncertainDeletions).toEqual([])
    expect(readStoredDeletions()).toEqual([])
    expect(result.current.state).toMatchObject({
      status: 'uncertain',
      mode: 'create',
      possibleMatch: createdDiscipline,
    })
    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(apiDelete).toHaveBeenCalledTimes(1)
  })

  it('bloqueia edição e nova exclusão enquanto há uma exclusão incerta', async () => {
    const apiDelete = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )
    const apiPut = vi.fn()

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiPut, apiDelete }),
    )

    await act(async () => {
      await expect(
        result.current.deleteDiscipline(disciplinas[0]),
      ).rejects.toThrow()
    })

    await expect(
      result.current.updateDiscipline(2, {
        nome: 'Língua Portuguesa Atualizada',
        ordem: 1,
      }),
    ).rejects.toThrow(/exclusão incerta/i)

    await expect(
      result.current.deleteDiscipline(disciplinas[1]),
    ).rejects.toThrow(/exclusão incerta/i)

    // Repetir a exclusão da própria disciplina mantém a mensagem
    // específica.
    await expect(
      result.current.deleteDiscipline(disciplinas[0]),
    ).rejects.toThrow(
      /esta disciplina possui uma exclusão não reconciliada/i,
    )

    expect(apiPut).not.toHaveBeenCalled()
    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(readStoredDeletions()).toHaveLength(1)
  })

  it('reset com somente exclusão incerta não apaga o registro nem libera edição', async () => {
    const apiDelete = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )
    const apiPut = vi.fn()

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiPut, apiDelete }),
    )

    await act(async () => {
      await expect(
        result.current.deleteDiscipline(disciplinas[0]),
      ).rejects.toThrow()
    })

    act(() => {
      result.current.reset()
    })

    expect(result.current.state).toEqual({ status: 'idle' })
    expect(result.current.uncertainDeletions).toHaveLength(1)
    expect(readStoredDeletions()).toHaveLength(1)

    await expect(
      result.current.updateDiscipline(2, request),
    ).rejects.toThrow(/exclusão incerta/i)

    expect(apiPut).not.toHaveBeenCalled()
  })

  it('cadastro incerto com mesmo nome e ordem da disciplina fantasma encontra somente o registro novo', async () => {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([
        {
          concursoId: 10,
          disciplineId: 1,
          disciplineName: 'Direito Constitucional',
          ordem: 0,
          operation: 'delete',
          timestamp: Date.now(),
        },
      ]),
    )

    const recreatedDiscipline = {
      id: 4,
      concursoId: 10,
      nome: 'Direito Constitucional',
      ordem: 0,
    }
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas)
      .mockResolvedValueOnce([...disciplinas, recreatedDiscipline])
    const apiPost = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPost }),
    )

    await act(async () => {
      await expect(
        result.current.createDiscipline({
          nome: 'Direito Constitucional',
          ordem: 0,
        }),
      ).rejects.toThrow('Failed to fetch')
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    // O baseline exclui a disciplina fantasma (id 1): o único
    // correspondente possível é o registro novo (id 4).
    expect(result.current.state).toMatchObject({
      status: 'uncertain',
      mode: 'create',
      possibleMatch: recreatedDiscipline,
    })
    expect(readStoredDeletions()).toHaveLength(1)
    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('reconcileDelete sem registro correspondente informa erro sem consultar a API', async () => {
    const apiGet = vi.fn()

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet }),
    )

    await expect(result.current.reconcileDelete(999)).rejects.toThrow(
      /não existe uma exclusão incerta/i,
    )

    expect(apiGet).not.toHaveBeenCalled()
  })

  it('bloqueia cadastro durante a reconciliação de uma exclusão e indica o registro consultado', async () => {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([
        {
          concursoId: 10,
          disciplineId: 1,
          disciplineName: 'Direito Constitucional',
          ordem: 0,
          operation: 'delete',
          timestamp: Date.now(),
        },
      ]),
    )

    let resolveGet
    const apiGet = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveGet = resolve
        }),
    )
    const apiPost = vi.fn()

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPost }),
    )

    let reconciliation

    await act(async () => {
      reconciliation = result.current.reconcileDelete(1)

      await waitFor(() => {
        expect(apiGet).toHaveBeenCalledTimes(1)
      })
    })

    expect(result.current.isReconciling).toBe(true)
    expect(result.current.reconcilingDeleteId).toBe(1)

    await expect(
      result.current.createDiscipline({
        nome: 'Direito Administrativo',
        ordem: 3,
      }),
    ).rejects.toThrow(/reconciliação em andamento/i)

    expect(apiPost).not.toHaveBeenCalled()

    await act(async () => {
      resolveGet(disciplinas[0])
      await expect(reconciliation).resolves.toBe(false)
    })

    expect(result.current.isReconciling).toBe(false)
    expect(result.current.reconcilingDeleteId).toBeNull()
    expect(result.current.deleteReconciliationMessages[1]).toMatch(
      /ainda existe/i,
    )
    expect(readStoredDeletions()).toHaveLength(1)
  })

  it('reconcilia somente o registro correspondente quando há várias exclusões incertas', async () => {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([
        {
          concursoId: 10,
          disciplineId: 1,
          disciplineName: 'Direito Constitucional',
          ordem: 0,
          operation: 'delete',
          timestamp: Date.now(),
        },
        {
          concursoId: 10,
          disciplineId: 2,
          disciplineName: 'Língua Portuguesa',
          ordem: 1,
          operation: 'delete',
          timestamp: Date.now(),
        },
      ]),
    )

    const apiGet = vi.fn().mockRejectedValue(
      new HttpError('Disciplina não encontrada.', 404),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet }),
    )

    expect(result.current.uncertainDeletions).toHaveLength(2)

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toBe(true)
    })

    expect(result.current.uncertainDeletions).toEqual([
      expect.objectContaining({ disciplineId: 2 }),
    ])
    expect(readStoredDeletions()).toEqual([
      expect.objectContaining({ disciplineId: 2 }),
    ])
  })

  it('exclusão incerta de outro concurso não bloqueia edição no concurso atual', async () => {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([
        {
          concursoId: 10,
          disciplineId: 1,
          disciplineName: 'Direito Constitucional',
          ordem: 0,
          operation: 'delete',
          timestamp: Date.now(),
        },
      ]),
    )

    const apiGet = vi.fn().mockResolvedValue(disciplinas)
    const apiPut = vi.fn().mockResolvedValue(updatedDiscipline)

    const { result, rerender } = renderHook(
      ({ concursoId }) =>
        useContestDisciplineMutations({ concursoId, apiGet, apiPut }),
      { initialProps: { concursoId: 20 } },
    )

    expect(result.current.uncertainDeletions).toEqual([])

    await act(async () => {
      await expect(
        result.current.updateDiscipline(1, {
          nome: 'Direito Constitucional Atualizado',
          ordem: 0,
        }),
      ).resolves.toEqual(updatedDiscipline)
    })

    expect(apiPut).toHaveBeenCalledWith(
      '/api/concursos/20/disciplinas/1',
      { nome: 'Direito Constitucional Atualizado', ordem: 0 },
    )

    rerender({ concursoId: 10 })

    expect(result.current.uncertainDeletions).toHaveLength(1)

    await expect(
      result.current.updateDiscipline(2, request),
    ).rejects.toThrow(/exclusão incerta/i)

    expect(apiPut).toHaveBeenCalledTimes(1)
    expect(readStoredDeletions()).toHaveLength(1)
  })
})
