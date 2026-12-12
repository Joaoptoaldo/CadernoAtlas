import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { MutationSyncError as SharedMutationSyncError } from '../../../src/CadernoAtlas.Web/src/features/shared/mutationOutcome'
import { useContestDisciplineMutations } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineMutations'
import { clearAllUncertainDisciplineDeletions } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainDeletions'
import { clearAllUncertainDisciplineEdits } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainEdits'

const listPath = '/api/concursos/10/disciplinas'
const storageKey = 'cadernoatlas:uncertain-discipline-deletions'
const editStorageKey = 'cadernoatlas:uncertain-discipline-edits'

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
  clearAllUncertainDisciplineEdits()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  clearAllUncertainDisciplineDeletions()
  clearAllUncertainDisciplineEdits()
  sessionStorage.clear()
  vi.clearAllMocks()
})

function seedUncertainDeletions(ids) {
  sessionStorage.setItem(
    storageKey,
    JSON.stringify(
      ids.map((id) => ({
        concursoId: 10,
        disciplineId: id,
        disciplineName: disciplinas[id - 1].nome,
        ordem: disciplinas[id - 1].ordem,
        operation: 'delete',
        timestamp: Date.now(),
      })),
    ),
  )
}

function seedUncertainEdits(entries) {
  sessionStorage.setItem(
    editStorageKey,
    JSON.stringify(
      entries.map((entry) => ({
        concursoId: 10,
        disciplineId: entry.id,
        disciplineName: disciplinas[entry.id - 1].nome,
        requested: entry.requested,
        operation: 'edit',
        timestamp: Date.now(),
      })),
    ),
  )
}

function readStoredEdits() {
  const stored = sessionStorage.getItem(editStorageKey)

  return stored ? JSON.parse(stored) : []
}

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

    // A pendência sai do estado global e vai para a coleção
    // persistida, com os valores enviados.
    expect(result.current.state).toEqual({ status: 'idle' })
    expect(result.current.uncertainEdits).toEqual([
      expect.objectContaining({
        disciplineId: 1,
        requested: {
          nome: 'Direito Constitucional Atualizado',
          ordem: 0,
        },
      }),
    ])
    expect(readStoredEdits()).toHaveLength(1)

    await act(async () => {
      await expect(result.current.reconcileEdit(1)).resolves.toEqual({
        status: 'updated',
        discipline: updatedDiscipline,
      })
    })

    expect(apiGet).toHaveBeenCalledWith('/api/concursos/10/disciplinas/1')
    expect(apiPut).toHaveBeenCalledTimes(1)
    expect(result.current.uncertainEdits).toEqual([])
    expect(readStoredEdits()).toEqual([])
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
      await expect(result.current.reconcileEdit(1)).resolves.toEqual({
        status: 'different',
        discipline: disciplineWithOldData,
      })
    })

    expect(result.current.state).toEqual({ status: 'idle' })
    expect(result.current.uncertainEdits).toHaveLength(1)
    expect(result.current.editReconciliationResults[1]).toEqual({
      status: 'different',
      discipline: disciplineWithOldData,
    })

    await expect(
      result.current.updateDiscipline(1, {
        nome: 'Direito Constitucional Atualizado',
        ordem: 0,
      }),
    ).rejects.toThrow(/edição não reconciliada/i)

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
      await expect(result.current.reconcileDelete(1)).resolves.toEqual({
        status: 'deleted',
      })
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
      await expect(result.current.reconcileDelete(1)).resolves.toEqual({
        status: 'exists',
        discipline: disciplinas[0],
      })
    })

    expect(result.current.state).toEqual({ status: 'idle' })
    expect(result.current.deleteReconciliationResults[1]).toEqual({
      status: 'exists',
      discipline: disciplinas[0],
    })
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

    // A falha de consulta não relança: o resultado fica associado
    // à exclusão e o registro permanece para uma nova consulta.
    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toEqual({
        status: 'unavailable',
        message: 'Falha ao consultar disciplina',
      })
    })

    expect(result.current.state).toEqual({ status: 'idle' })
    expect(result.current.deleteReconciliationResults[1]).toEqual({
      status: 'unavailable',
      message: 'Falha ao consultar disciplina',
    })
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
      ).resolves.toEqual({ status: 'deleted' })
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
      await expect(result.current.reconcileDelete(1)).resolves.toEqual({
        status: 'deleted',
      })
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
      await expect(result.current.reconcileDelete(1)).resolves.toEqual({
        status: 'deleted',
      })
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
      await expect(result.current.reconcileDelete(1)).resolves.toEqual({
        status: 'deleted',
      })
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

  it('resolve como ausente quando a edição incerta não existe mais na reconciliação', async () => {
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

    expect(result.current.state).toEqual({ status: 'idle' })
    expect(result.current.uncertainEdits).toHaveLength(1)

    await act(async () => {
      await expect(result.current.reconcileEdit(1)).resolves.toEqual({
        status: 'missing',
      })
    })

    // Sem estado global not-found bloqueando o painel: só a
    // pendência correspondente foi removida.
    expect(result.current.state).toEqual({ status: 'idle' })
    expect(result.current.uncertainEdits).toEqual([])
    expect(readStoredEdits()).toEqual([])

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
      await expect(result.current.reconcileDelete(1)).resolves.toEqual({
        status: 'deleted',
      })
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

  it('bloqueia somente a disciplina pendente e libera edição e exclusão das demais', async () => {
    const apiDelete = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(undefined)
    const apiGet = vi.fn().mockResolvedValue(disciplinas)
    const apiPut = vi.fn().mockResolvedValue({
      id: 2,
      concursoId: 10,
      nome: 'Língua Portuguesa Atualizada',
      ordem: 1,
    })

    const { result } = renderHook(() =>
      useContestDisciplineMutations({
        concursoId: 10,
        apiGet,
        apiPut,
        apiDelete,
      }),
    )

    await act(async () => {
      await expect(
        result.current.deleteDiscipline(disciplinas[0]),
      ).rejects.toThrow()
    })

    // A própria disciplina pendente continua protegida.
    await expect(
      result.current.updateDiscipline(1, request),
    ).rejects.toThrow(/exclusão não reconciliada/i)

    await expect(
      result.current.deleteDiscipline(disciplinas[0]),
    ).rejects.toThrow(
      /esta disciplina possui uma exclusão não reconciliada/i,
    )

    expect(apiPut).not.toHaveBeenCalled()
    expect(apiDelete).toHaveBeenCalledTimes(1)

    // Outra disciplina pode ser editada...
    await act(async () => {
      await expect(
        result.current.updateDiscipline(2, {
          nome: 'Língua Portuguesa Atualizada',
          ordem: 1,
        }),
      ).resolves.toMatchObject({ id: 2 })
    })

    expect(apiPut).toHaveBeenCalledTimes(1)
    expect(readStoredDeletions()).toHaveLength(1)

    // ...e excluída pelo fluxo normal, sem tocar a pendência.
    await act(async () => {
      await result.current.deleteDiscipline(disciplinas[2])
    })

    expect(apiDelete).toHaveBeenCalledTimes(2)
    expect(apiDelete).toHaveBeenLastCalledWith(
      '/api/concursos/10/disciplinas/3',
    )
    expect(readStoredDeletions()).toEqual([
      expect.objectContaining({ disciplineId: 1 }),
    ])
  })

  it('reset com somente exclusão incerta não apaga o registro nem libera a disciplina pendente', async () => {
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
      result.current.updateDiscipline(1, request),
    ).rejects.toThrow(/exclusão não reconciliada/i)

    expect(apiPut).not.toHaveBeenCalled()
    expect(readStoredDeletions()).toHaveLength(1)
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
    expect(result.current.deleteResolutionInProgress).toEqual({
      disciplineId: 1,
      action: 'reconcile',
    })

    await expect(
      result.current.createDiscipline({
        nome: 'Direito Administrativo',
        ordem: 3,
      }),
    ).rejects.toThrow(/reconciliação em andamento/i)

    expect(apiPost).not.toHaveBeenCalled()

    await act(async () => {
      resolveGet(disciplinas[0])
      await expect(reconciliation).resolves.toEqual({
        status: 'exists',
        discipline: disciplinas[0],
      })
    })

    expect(result.current.isReconciling).toBe(false)
    expect(result.current.deleteResolutionInProgress).toBeNull()
    expect(result.current.deleteReconciliationResults[1]).toEqual({
      status: 'exists',
      discipline: disciplinas[0],
    })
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
      await expect(result.current.reconcileDelete(1)).resolves.toEqual({
        status: 'deleted',
      })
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
      result.current.updateDiscipline(1, request),
    ).rejects.toThrow(/exclusão não reconciliada/i)

    expect(apiPut).toHaveBeenCalledTimes(1)
    expect(readStoredDeletions()).toHaveLength(1)
  })

  it('manter disciplina reconfirma com nova consulta e remove somente a pendência correspondente', async () => {
    seedUncertainDeletions([1, 2])

    const apiGet = vi.fn(async (path) =>
      path.endsWith('/1') ? disciplinas[0] : disciplinas[1],
    )
    const apiPut = vi.fn().mockResolvedValue(updatedDiscipline)

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPut }),
    )

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toEqual({
        status: 'exists',
        discipline: disciplinas[0],
      })
    })

    // Resultado de um identificador não altera o outro.
    expect(result.current.deleteReconciliationResults[2]).toBeUndefined()

    await act(async () => {
      await expect(
        result.current.keepDisciplineAfterUncertainDelete(1),
      ).resolves.toEqual({ status: 'kept', discipline: disciplinas[0] })
    })

    // Consulta inicial + reconfirmação da decisão.
    expect(apiGet).toHaveBeenCalledTimes(2)
    expect(apiGet).toHaveBeenLastCalledWith(
      '/api/concursos/10/disciplinas/1',
    )
    expect(readStoredDeletions()).toEqual([
      expect.objectContaining({ disciplineId: 2 }),
    ])
    expect(result.current.deleteReconciliationResults[1]).toBeUndefined()

    // A disciplina mantida volta a permitir edição normal.
    apiGet.mockResolvedValue(disciplinas)

    await act(async () => {
      await expect(
        result.current.updateDiscipline(1, request),
      ).resolves.toEqual(updatedDiscipline)
    })

    expect(apiPut).toHaveBeenCalledTimes(1)
  })

  it('manter disciplina resolve como excluída quando a reconfirmação retorna 404', async () => {
    seedUncertainDeletions([1])

    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas[0])
      .mockRejectedValueOnce(
        new HttpError('Disciplina não encontrada.', 404),
      )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet }),
    )

    await act(async () => {
      await result.current.reconcileDelete(1)
    })

    await act(async () => {
      await expect(
        result.current.keepDisciplineAfterUncertainDelete(1),
      ).resolves.toEqual({ status: 'deleted' })
    })

    expect(readStoredDeletions()).toEqual([])
    expect(result.current.uncertainDeletions).toEqual([])
  })

  it('manter disciplina preserva a pendência e descarta o exists quando a reconfirmação falha', async () => {
    seedUncertainDeletions([1])

    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas[0])
      .mockRejectedValueOnce(new Error('Falha de rede'))

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet }),
    )

    await act(async () => {
      await result.current.reconcileDelete(1)
    })

    await act(async () => {
      await expect(
        result.current.keepDisciplineAfterUncertainDelete(1),
      ).resolves.toEqual({
        status: 'unavailable',
        message: 'Falha de rede',
      })
    })

    expect(readStoredDeletions()).toHaveLength(1)
    expect(result.current.deleteReconciliationResults[1]).toEqual({
      status: 'unavailable',
      message: 'Falha de rede',
    })

    // Sem 'exists' atual, resolver de novo exige consultar antes.
    await expect(
      result.current.keepDisciplineAfterUncertainDelete(1),
    ).rejects.toThrow(/consulte a disciplina/i)
    await expect(
      result.current.retryDeleteAfterUncertain(1),
    ).rejects.toThrow(/consulte a disciplina/i)
  })

  it('resolver sem registro ou sem consulta exists não chama a API', async () => {
    const apiGet = vi.fn()
    const apiDelete = vi.fn()

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiDelete }),
    )

    await expect(
      result.current.keepDisciplineAfterUncertainDelete(1),
    ).rejects.toThrow(/não existe uma exclusão incerta/i)
    await expect(
      result.current.retryDeleteAfterUncertain(1),
    ).rejects.toThrow(/não existe uma exclusão incerta/i)

    seedUncertainDeletions([1])

    const second = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiDelete }),
    )

    await expect(
      second.result.current.keepDisciplineAfterUncertainDelete(1),
    ).rejects.toThrow(/consulte a disciplina/i)
    await expect(
      second.result.current.retryDeleteAfterUncertain(1),
    ).rejects.toThrow(/consulte a disciplina/i)

    expect(apiGet).not.toHaveBeenCalled()
    expect(apiDelete).not.toHaveBeenCalled()
    expect(readStoredDeletions()).toHaveLength(1)
  })

  it('excluir novamente reconfirma, envia um único DELETE e remove a pendência no sucesso', async () => {
    seedUncertainDeletions([1, 2])

    const calls = []
    const apiGet = vi.fn(async (path) => {
      calls.push(path === listPath ? 'GET lista' : 'GET individual')

      return path === listPath ? disciplinas : disciplinas[0]
    })
    const apiDelete = vi.fn(async () => {
      calls.push('DELETE')
    })

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiDelete }),
    )

    await act(async () => {
      await result.current.reconcileDelete(1)
    })

    await act(async () => {
      await expect(
        result.current.retryDeleteAfterUncertain(1),
      ).resolves.toEqual({ status: 'deleted' })
    })

    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(apiDelete).toHaveBeenCalledWith(
      '/api/concursos/10/disciplinas/1',
    )
    // Consulta, reconfirmação da decisão, um único DELETE e
    // conferência da lista, nesta ordem.
    expect(calls).toEqual([
      'GET individual',
      'GET individual',
      'DELETE',
      'GET lista',
    ])
    expect(result.current.state).toMatchObject({
      status: 'deleted',
      disciplineId: 1,
    })
    expect(readStoredDeletions()).toEqual([
      expect.objectContaining({ disciplineId: 2 }),
    ])
  })

  it('excluir novamente remove a pendência quando o DELETE retorna 404', async () => {
    seedUncertainDeletions([1])

    const apiGet = vi.fn(async (path) =>
      path === listPath ? disciplinas : disciplinas[0],
    )
    const apiDelete = vi.fn().mockRejectedValue(
      new HttpError('Disciplina não encontrada.', 404),
    )

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiDelete }),
    )

    await act(async () => {
      await result.current.reconcileDelete(1)
    })

    await act(async () => {
      await expect(
        result.current.retryDeleteAfterUncertain(1),
      ).resolves.toEqual({ status: 'deleted' })
    })

    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(readStoredDeletions()).toEqual([])
    expect(result.current.state.message).toMatch(/já havia sido excluída/i)
  })

  it.each([408, 429, 503])(
    'excluir novamente preserva a pendência e descarta o exists com HTTP %s',
    async (status) => {
      seedUncertainDeletions([1])

      const apiGet = vi.fn().mockResolvedValue(disciplinas[0])
      const apiDelete = vi
        .fn()
        .mockRejectedValue(new HttpError('Falha incerta.', status))

      const { result } = renderHook(() =>
        useContestDisciplineMutations({
          concursoId: 10,
          apiGet,
          apiDelete,
        }),
      )

      await act(async () => {
        await result.current.reconcileDelete(1)
      })

      await act(async () => {
        await expect(
          result.current.retryDeleteAfterUncertain(1),
        ).resolves.toMatchObject({ status: 'unavailable' })
      })

      expect(apiDelete).toHaveBeenCalledTimes(1)
      expect(readStoredDeletions()).toHaveLength(1)
      expect(
        result.current.deleteReconciliationResults[1].status,
      ).toBe('unavailable')

      await expect(
        result.current.retryDeleteAfterUncertain(1),
      ).rejects.toThrow(/consulte a disciplina/i)
      expect(apiDelete).toHaveBeenCalledTimes(1)
    },
  )

  it('excluir novamente com erro HTTP definido preserva pendência, exists e mensagem', async () => {
    seedUncertainDeletions([1])

    const apiGet = vi.fn().mockResolvedValue(disciplinas[0])
    const apiDelete = vi
      .fn()
      .mockRejectedValue(new HttpError('Exclusão recusada.', 400))

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiDelete }),
    )

    await act(async () => {
      await result.current.reconcileDelete(1)
    })

    await act(async () => {
      await expect(
        result.current.retryDeleteAfterUncertain(1),
      ).resolves.toEqual({
        status: 'unavailable',
        message: 'Exclusão recusada.',
      })
    })

    expect(readStoredDeletions()).toHaveLength(1)
    expect(result.current.deleteReconciliationResults[1]).toEqual({
      status: 'exists',
      discipline: disciplinas[0],
      message: 'Exclusão recusada.',
    })

    // O 'exists' preservado permite decidir manter em seguida.
    await act(async () => {
      await expect(
        result.current.keepDisciplineAfterUncertainDelete(1),
      ).resolves.toEqual({ status: 'kept', discipline: disciplinas[0] })
    })

    expect(readStoredDeletions()).toEqual([])
  })

  it('excluir novamente confirmado com falha de sincronização informa MutationSyncError e remove a pendência', async () => {
    seedUncertainDeletions([1])

    const apiGet = vi.fn(async (path) => {
      if (path === listPath) throw new Error('Lista indisponível')

      return disciplinas[0]
    })
    const apiDelete = vi.fn().mockResolvedValue(undefined)

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiDelete }),
    )

    await act(async () => {
      await result.current.reconcileDelete(1)
    })

    await act(async () => {
      await expect(
        result.current.retryDeleteAfterUncertain(1),
      ).rejects.toThrow(SharedMutationSyncError)
    })

    expect(result.current.state).toMatchObject({
      status: 'sync-failed',
      mode: 'delete',
    })
    expect(readStoredDeletions()).toEqual([])
    expect(apiDelete).toHaveBeenCalledTimes(1)
  })

  it('nova tentativa em andamento bloqueia cadastro e outra resolução, com indicador individual', async () => {
    seedUncertainDeletions([1])

    const apiGet = vi.fn(async (path) =>
      path === listPath ? disciplinas : disciplinas[0],
    )
    let resolveDelete
    const apiDelete = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveDelete = resolve
        }),
    )
    const apiPost = vi.fn()

    const { result } = renderHook(() =>
      useContestDisciplineMutations({
        concursoId: 10,
        apiGet,
        apiPost,
        apiDelete,
      }),
    )

    await act(async () => {
      await result.current.reconcileDelete(1)
    })

    let retry

    await act(async () => {
      retry = result.current.retryDeleteAfterUncertain(1)

      await waitFor(() => {
        expect(apiDelete).toHaveBeenCalledTimes(1)
      })
    })

    expect(result.current.isSubmitting).toBe(true)
    expect(result.current.deleteResolutionInProgress).toEqual({
      disciplineId: 1,
      action: 'retry',
    })

    await expect(
      result.current.createDiscipline({
        nome: 'Direito Administrativo',
        ordem: 3,
      }),
    ).rejects.toThrow(/em andamento/i)
    await expect(
      result.current.keepDisciplineAfterUncertainDelete(1),
    ).rejects.toThrow(/em andamento/i)
    await expect(result.current.reconcileDelete(1)).rejects.toThrow(
      /em andamento/i,
    )

    expect(apiPost).not.toHaveBeenCalled()

    await act(async () => {
      resolveDelete(undefined)
      await expect(retry).resolves.toEqual({ status: 'deleted' })
    })

    expect(result.current.deleteResolutionInProgress).toBeNull()
    expect(readStoredDeletions()).toEqual([])
  })

  it('resolução da exclusão não apaga cadastro incerto nem possibleMatch', async () => {
    seedUncertainDeletions([1])

    let listCalls = 0
    const apiGet = vi.fn(async (path) => {
      if (path === '/api/concursos/10/disciplinas/1') {
        return disciplinas[0]
      }

      listCalls += 1
      return listCalls === 1
        ? disciplinas
        : [...disciplinas, createdDiscipline]
    })
    const apiPost = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )
    const apiDelete = vi.fn()

    const { result } = renderHook(() =>
      useContestDisciplineMutations({
        concursoId: 10,
        apiGet,
        apiPost,
        apiDelete,
      }),
    )

    await act(async () => {
      await result.current.reconcileDelete(1)
    })

    await act(async () => {
      await expect(
        result.current.createDiscipline({
          nome: 'Direito Administrativo',
          ordem: 3,
        }),
      ).rejects.toThrow('Failed to fetch')
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state).toMatchObject({
      status: 'uncertain',
      mode: 'create',
      possibleMatch: createdDiscipline,
    })

    // Com cadastro incerto pendente, resolver a exclusão é
    // bloqueado e nada é enviado nem apagado.
    await expect(
      result.current.keepDisciplineAfterUncertainDelete(1),
    ).rejects.toThrow(/reconcilie a operação anterior/i)
    await expect(
      result.current.retryDeleteAfterUncertain(1),
    ).rejects.toThrow(/reconcilie a operação anterior/i)

    expect(apiDelete).not.toHaveBeenCalled()
    expect(readStoredDeletions()).toHaveLength(1)
    expect(result.current.state).toMatchObject({
      status: 'uncertain',
      mode: 'create',
      possibleMatch: createdDiscipline,
    })
  })
  it.each(['sync-failed', 'not-found'])(
    'manter e excluir novamente são bloqueados com %s global, sem chamar a API nem sobrescrever o estado',
    async (globalStatus) => {
      seedUncertainDeletions([1])

      let listCalls = 0
      const apiGet = vi.fn(async (path) => {
        if (path !== listPath) return disciplinas[0]

        listCalls += 1

        // Consulta inicial do cadastro; a conferência da lista
        // após o POST confirmado falha (sync-failed).
        if (listCalls === 1) return disciplinas

        throw new Error('Falha ao atualizar a lista')
      })
      const apiPost =
        globalStatus === 'sync-failed'
          ? vi.fn().mockResolvedValue(createdDiscipline)
          : vi
              .fn()
              .mockRejectedValue(
                new HttpError('Concurso não encontrado.', 404),
              )
      const apiDelete = vi.fn()

      const { result } = renderHook(() =>
        useContestDisciplineMutations({
          concursoId: 10,
          apiGet,
          apiPost,
          apiDelete,
        }),
      )

      await act(async () => {
        await result.current.reconcileDelete(1)
      })

      await act(async () => {
        await expect(
          result.current.createDiscipline({
            nome: 'Direito Administrativo',
            ordem: 3,
          }),
        ).rejects.toThrow()
      })

      expect(result.current.state.status).toBe(globalStatus)
      const stateBefore = result.current.state
      const getCallsBefore = apiGet.mock.calls.length

      await expect(
        result.current.keepDisciplineAfterUncertainDelete(1),
      ).rejects.toThrow(/atualize a lista/i)
      await expect(
        result.current.retryDeleteAfterUncertain(1),
      ).rejects.toThrow(/atualize a lista/i)

      // Nenhum GET/DELETE da resolução e o estado global intacto:
      // resolver não apaga o aviso nem reabilita o formulário.
      expect(apiGet).toHaveBeenCalledTimes(getCallsBefore)
      expect(apiDelete).not.toHaveBeenCalled()
      expect(result.current.state).toEqual(stateBefore)
      expect(readStoredDeletions()).toHaveLength(1)
      expect(result.current.deleteReconciliationResults[1]).toEqual({
        status: 'exists',
        discipline: disciplinas[0],
      })

      // Consultar continua liberado nesse estado.
      await act(async () => {
        await expect(result.current.reconcileDelete(1)).resolves.toEqual({
          status: 'exists',
          discipline: disciplinas[0],
        })
      })
      expect(result.current.state).toEqual(stateBefore)
    },
  )

  it('excluir novamente resolve como excluída sem DELETE quando a reconfirmação retorna 404', async () => {
    seedUncertainDeletions([1])

    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas[0])
      .mockRejectedValueOnce(
        new HttpError('Disciplina não encontrada.', 404),
      )
      .mockResolvedValueOnce([disciplinas[1], disciplinas[2]])
    const apiDelete = vi.fn()

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiDelete }),
    )

    await act(async () => {
      await result.current.reconcileDelete(1)
    })

    await act(async () => {
      await expect(
        result.current.retryDeleteAfterUncertain(1),
      ).resolves.toEqual({ status: 'deleted' })
    })

    expect(apiDelete).not.toHaveBeenCalled()
    expect(readStoredDeletions()).toEqual([])
    expect(result.current.uncertainDeletions).toEqual([])
    expect(result.current.deleteReconciliationResults[1]).toBeUndefined()
    expect(result.current.state).toMatchObject({ status: 'deleted' })
    expect(result.current.state.message).toMatch(/já havia sido excluída/i)
  })

  it('excluir novamente preserva a pendência e descarta o exists quando a reconfirmação falha, sem DELETE', async () => {
    seedUncertainDeletions([1])

    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas[0])
      .mockRejectedValueOnce(new Error('Falha de rede'))
    const apiDelete = vi.fn()

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiDelete }),
    )

    await act(async () => {
      await result.current.reconcileDelete(1)
    })

    await act(async () => {
      await expect(
        result.current.retryDeleteAfterUncertain(1),
      ).resolves.toEqual({
        status: 'unavailable',
        message: 'Falha de rede',
      })
    })

    expect(apiDelete).not.toHaveBeenCalled()
    expect(readStoredDeletions()).toHaveLength(1)
    expect(result.current.deleteReconciliationResults[1]).toEqual({
      status: 'unavailable',
      message: 'Falha de rede',
    })

    await expect(
      result.current.retryDeleteAfterUncertain(1),
    ).rejects.toThrow(/consulte a disciplina/i)
    expect(apiDelete).not.toHaveBeenCalled()
  })

  it('excluir novamente atualiza o exists com os dados frescos da reconfirmação', async () => {
    seedUncertainDeletions([1])

    const renamed = {
      ...disciplinas[0],
      nome: 'Direito Constitucional Renomeado',
      ordem: 5,
    }
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas[0])
      .mockResolvedValueOnce(renamed)
    const apiDelete = vi
      .fn()
      .mockRejectedValue(new HttpError('Exclusão recusada.', 400))

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiDelete }),
    )

    await act(async () => {
      await result.current.reconcileDelete(1)
    })

    await act(async () => {
      await expect(
        result.current.retryDeleteAfterUncertain(1),
      ).resolves.toEqual({
        status: 'unavailable',
        message: 'Exclusão recusada.',
      })
    })

    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(readStoredDeletions()).toHaveLength(1)
    // Erro HTTP definido preserva o 'exists', agora com o dado
    // fresco da reconfirmação, não o da consulta anterior.
    expect(result.current.deleteReconciliationResults[1]).toEqual({
      status: 'exists',
      discipline: renamed,
      message: 'Exclusão recusada.',
    })
  })

})

describe('useContestDisciplineMutations — edições incertas', () => {
  const requested = { nome: 'Direito Constitucional Atualizado', ordem: 5 }

  async function renderWithDifferent(apiGet, apiPut, extra = {}) {
    seedUncertainEdits([{ id: 1, requested }])

    const view = renderHook(() =>
      useContestDisciplineMutations({
        concursoId: 10,
        apiGet,
        apiPut,
        ...extra,
      }),
    )

    await act(async () => {
      await expect(
        view.result.current.reconcileEdit(1),
      ).resolves.toMatchObject({ status: 'different' })
    })

    return view
  }

  it('edição incerta não bloqueia cadastro, edição nem exclusão de outras disciplinas', async () => {
    seedUncertainEdits([{ id: 1, requested }])
    const apiGet = vi.fn().mockResolvedValue(disciplinas)
    const apiPost = vi.fn().mockResolvedValue(createdDiscipline)
    const apiPut = vi
      .fn()
      .mockResolvedValue({ ...disciplinas[1], nome: 'LP Atualizada' })
    const apiDelete = vi.fn().mockResolvedValue(undefined)

    const { result } = renderHook(() =>
      useContestDisciplineMutations({
        concursoId: 10,
        apiGet,
        apiPost,
        apiPut,
        apiDelete,
      }),
    )

    await act(async () => {
      await result.current.createDiscipline({
        nome: 'Direito Administrativo',
        ordem: 3,
      })
      await result.current.updateDiscipline(2, {
        nome: 'LP Atualizada',
        ordem: 1,
      })
      await result.current.deleteDiscipline(disciplinas[2])
    })

    expect(result.current.uncertainEdits).toHaveLength(1)
    expect(readStoredEdits()).toHaveLength(1)
  })

  it('proteção cruzada: edição incerta bloqueia excluir e exclusão incerta bloqueia editar a mesma disciplina', async () => {
    seedUncertainEdits([{ id: 1, requested }])
    seedUncertainDeletions([2])
    const apiPut = vi.fn()
    const apiDelete = vi.fn()

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiPut, apiDelete }),
    )

    await expect(
      result.current.deleteDiscipline(disciplinas[0]),
    ).rejects.toThrow(/edição não reconciliada/i)
    await expect(
      result.current.updateDiscipline(2, request),
    ).rejects.toThrow(/exclusão não reconciliada/i)
    await expect(
      result.current.deleteDiscipline(disciplinas[1]),
    ).rejects.toThrow(/exclusão não reconciliada/i)

    expect(apiPut).not.toHaveBeenCalled()
    expect(apiDelete).not.toHaveBeenCalled()
  })

  it('várias edições incertas coexistem e resolver uma não remove a outra', async () => {
    seedUncertainEdits([
      { id: 1, requested },
      { id: 2, requested: { nome: 'LP Atualizada', ordem: 1 } },
    ])
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce({ ...disciplinas[0], ...requested })

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet }),
    )

    expect(result.current.uncertainEdits).toHaveLength(2)

    await act(async () => {
      await expect(result.current.reconcileEdit(1)).resolves.toMatchObject(
        { status: 'updated' },
      )
    })

    expect(result.current.uncertainEdits).toEqual([
      expect.objectContaining({ disciplineId: 2 }),
    ])
    expect(readStoredEdits()).toHaveLength(1)
  })

  it('falha de consulta e id divergente preservam a pendência como unavailable', async () => {
    seedUncertainEdits([{ id: 1, requested }])
    const apiGet = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(disciplinas[1])

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet }),
    )

    await act(async () => {
      await expect(result.current.reconcileEdit(1)).resolves.toMatchObject(
        { status: 'unavailable' },
      )
      await expect(result.current.reconcileEdit(1)).resolves.toMatchObject(
        { status: 'unavailable' },
      )
    })

    expect(result.current.uncertainEdits).toHaveLength(1)
    expect(result.current.editReconciliationResults[1].status).toBe(
      'unavailable',
    )
  })

  it('usar dados atuais exige different, reconfirma e não envia PUT', async () => {
    const apiGet = vi.fn().mockResolvedValue(disciplinas[0])
    const apiPut = vi.fn()
    seedUncertainEdits([{ id: 1, requested }])

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPut }),
    )

    await expect(
      result.current.keepCurrentDisciplineAfterUncertainEdit(1),
    ).rejects.toThrow(/consulte a disciplina/i)

    await act(async () => {
      await result.current.reconcileEdit(1)
    })
    await act(async () => {
      await expect(
        result.current.keepCurrentDisciplineAfterUncertainEdit(1),
      ).resolves.toEqual({ status: 'kept', discipline: disciplinas[0] })
    })

    expect(apiGet).toHaveBeenCalledTimes(2)
    expect(apiPut).not.toHaveBeenCalled()
    expect(result.current.uncertainEdits).toEqual([])
  })

  it('usar dados atuais com 404 resolve como ausente e falha preserva descartando o different', async () => {
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas[0])
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(disciplinas[0])
      .mockRejectedValueOnce(new HttpError('Não encontrada.', 404))

    const { result } = await renderWithDifferent(apiGet, vi.fn())

    await act(async () => {
      await expect(
        result.current.keepCurrentDisciplineAfterUncertainEdit(1),
      ).resolves.toMatchObject({ status: 'unavailable' })
    })

    expect(result.current.uncertainEdits).toHaveLength(1)
    expect(result.current.editReconciliationResults[1].status).toBe(
      'unavailable',
    )

    await act(async () => {
      await result.current.reconcileEdit(1)
    })
    await act(async () => {
      await expect(
        result.current.keepCurrentDisciplineAfterUncertainEdit(1),
      ).resolves.toEqual({ status: 'missing' })
    })

    expect(result.current.uncertainEdits).toEqual([])
  })

  it('reaplicar sem different é recusado e com dados já iguais não envia PUT', async () => {
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas[0])
      .mockResolvedValueOnce({ ...disciplinas[0], ...requested })
      .mockResolvedValue(disciplinas)
    const apiPut = vi.fn()
    seedUncertainEdits([{ id: 1, requested }])

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPut }),
    )

    await expect(
      result.current.retryEditAfterUncertainOutcome(1),
    ).rejects.toThrow(/consulte a disciplina/i)

    await act(async () => {
      await result.current.reconcileEdit(1)
    })
    await act(async () => {
      await expect(
        result.current.retryEditAfterUncertainOutcome(1),
      ).resolves.toMatchObject({ status: 'updated' })
    })

    expect(apiPut).not.toHaveBeenCalled()
    expect(result.current.uncertainEdits).toEqual([])
  })

  it('reaplicar envia exatamente um PUT com os valores originais após reconfirmar', async () => {
    const updated = { ...disciplinas[0], ...requested }
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas[0])
      .mockResolvedValueOnce(disciplinas[0])
      .mockResolvedValue(disciplinas)
    const apiPut = vi.fn().mockResolvedValue(updated)

    const { result } = await renderWithDifferent(apiGet, apiPut)

    await act(async () => {
      await expect(
        result.current.retryEditAfterUncertainOutcome(1),
      ).resolves.toEqual({ status: 'updated', discipline: updated })
    })

    expect(apiPut).toHaveBeenCalledTimes(1)
    expect(apiPut).toHaveBeenCalledWith(
      '/api/concursos/10/disciplinas/1',
      requested,
    )
    expect(result.current.uncertainEdits).toEqual([])
    expect(result.current.state).toMatchObject({
      status: 'success',
      mode: 'edit',
    })
  })

  it.each([408, 429, 503])(
    'reaplicar com falha incerta %s preserva a pendência e exige nova consulta',
    async (status) => {
      const apiGet = vi.fn().mockResolvedValue(disciplinas[0])
      const apiPut = vi
        .fn()
        .mockRejectedValue(new HttpError('Falha incerta.', status))

      const { result } = await renderWithDifferent(apiGet, apiPut)

      await act(async () => {
        await expect(
          result.current.retryEditAfterUncertainOutcome(1),
        ).resolves.toMatchObject({ status: 'unavailable' })
      })

      expect(result.current.uncertainEdits).toHaveLength(1)
      expect(readStoredEdits()).toHaveLength(1)
      expect(result.current.editReconciliationResults[1].status).toBe(
        'unavailable',
      )
      await expect(
        result.current.retryEditAfterUncertainOutcome(1),
      ).rejects.toThrow(/consulte a disciplina/i)
      expect(apiPut).toHaveBeenCalledTimes(1)
    },
  )

  it('reaplicar com erro HTTP definido preserva a incerteza e exige nova consulta', async () => {
    const apiGet = vi.fn().mockResolvedValue(disciplinas[0])
    const apiPut = vi
      .fn()
      .mockRejectedValue(new HttpError('Nome inválido.', 400))

    const { result } = await renderWithDifferent(apiGet, apiPut)

    await act(async () => {
      await expect(
        result.current.retryEditAfterUncertainOutcome(1),
      ).resolves.toEqual({
        status: 'unavailable',
        message: 'Nome inválido.',
      })
    })

    expect(result.current.uncertainEdits).toHaveLength(1)
    expect(result.current.editReconciliationResults[1].status).toBe(
      'unavailable',
    )
  })

  it('reaplicar com PUT 404 e reconfirmação 404 resolve como ausente sem repetir', async () => {
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas[0])
      .mockResolvedValueOnce(disciplinas[0])
      .mockResolvedValue(disciplinas)
    const apiPut = vi
      .fn()
      .mockRejectedValue(new HttpError('Não encontrada.', 404))

    const { result } = await renderWithDifferent(apiGet, apiPut)

    await act(async () => {
      await expect(
        result.current.retryEditAfterUncertainOutcome(1),
      ).resolves.toEqual({ status: 'missing' })
    })

    expect(apiPut).toHaveBeenCalledTimes(1)
    expect(result.current.uncertainEdits).toEqual([])
  })

  it('reset não apaga edição incerta e pendência de outro concurso não bloqueia', async () => {
    seedUncertainEdits([{ id: 1, requested }])
    const apiPut = vi.fn().mockResolvedValue(updatedDiscipline)
    const apiGet = vi.fn().mockResolvedValue(disciplinas)

    const { result, rerender } = renderHook(
      ({ concursoId }) =>
        useContestDisciplineMutations({ concursoId, apiGet, apiPut }),
      { initialProps: { concursoId: 10 } },
    )

    act(() => {
      result.current.reset()
    })

    expect(result.current.uncertainEdits).toHaveLength(1)

    rerender({ concursoId: 11 })

    expect(result.current.uncertainEdits).toEqual([])

    await act(async () => {
      await result.current.updateDiscipline(1, request)
    })

    expect(apiPut).toHaveBeenCalledTimes(1)
    expect(readStoredEdits()).toHaveLength(1)
  })

  it('decisão de edição espera sync-failed global sem sobrescrevê-lo', async () => {
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas[0])
      .mockResolvedValueOnce(disciplinas)
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const apiPost = vi.fn().mockResolvedValue(createdDiscipline)
    const apiPut = vi.fn()

    const { result } = await renderWithDifferent(apiGet, apiPut, {
      apiPost,
    })

    await act(async () => {
      await expect(
        result.current.createDiscipline({
          nome: 'Direito Administrativo',
          ordem: 3,
        }),
      ).rejects.toThrow(SharedMutationSyncError)
    })

    expect(result.current.state.status).toBe('sync-failed')

    await expect(
      result.current.keepCurrentDisciplineAfterUncertainEdit(1),
    ).rejects.toThrow(/atualize a lista/i)
    await expect(
      result.current.retryEditAfterUncertainOutcome(1),
    ).rejects.toThrow(/atualize a lista/i)

    expect(result.current.state.status).toBe('sync-failed')
    expect(result.current.uncertainEdits).toHaveLength(1)
    expect(apiPut).not.toHaveBeenCalled()
  })

  it('resolver edição não apaga cadastro incerto nem possibleMatch', async () => {
    seedUncertainEdits([{ id: 1, requested }])
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas)
      .mockResolvedValueOnce([...disciplinas, createdDiscipline])
      .mockResolvedValueOnce(disciplinas[0])
    const apiPost = vi.fn().mockRejectedValue(new TypeError('Failed'))

    const { result } = renderHook(() =>
      useContestDisciplineMutations({ concursoId: 10, apiGet, apiPost }),
    )

    await act(async () => {
      await expect(
        result.current.createDiscipline({
          nome: 'Direito Administrativo',
          ordem: 3,
        }),
      ).rejects.toThrow()
      await result.current.reconcile()
    })

    expect(result.current.state).toMatchObject({
      status: 'uncertain',
      possibleMatch: createdDiscipline,
    })

    // Consultar a edição é liberado e não toca o cadastro incerto;
    // decidir espera a resolução do cadastro.
    await act(async () => {
      await expect(result.current.reconcileEdit(1)).resolves.toMatchObject(
        { status: 'different' },
      )
    })

    expect(result.current.state).toMatchObject({
      status: 'uncertain',
      possibleMatch: createdDiscipline,
    })
    await expect(
      result.current.keepCurrentDisciplineAfterUncertainEdit(1),
    ).rejects.toThrow(/reconcilie a operação anterior/i)
  })
})
