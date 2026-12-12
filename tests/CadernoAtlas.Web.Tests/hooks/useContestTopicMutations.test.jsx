import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { MutationSyncError as SharedMutationSyncError } from '../../../src/CadernoAtlas.Web/src/features/shared/mutationOutcome'
import { useContestTopicMutations } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicMutations'
import { clearAllUncertainTopicDeletions } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainDeletions'
import { clearAllUncertainTopicEdits } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainEdits'

const listPath = '/api/concursos/10/disciplinas/2/topicos'
const storageKey = 'cadernoatlas:uncertain-topic-deletions'

const request = {
  descricao: 'Direitos Fundamentais',
  ordem: 1,
  topicoPaiId: 1,
  status: 'Pendente',
}

const topicos = [
  {
    id: 1,
    disciplinaEditalId: 2,
    topicoPaiId: null,
    descricao: 'Direito Constitucional',
    ordem: 0,
    status: 'Pendente',
  },
  {
    id: 2,
    disciplinaEditalId: 2,
    topicoPaiId: 1,
    descricao: 'Controle de Constitucionalidade',
    ordem: 0,
    status: 'Estudando',
  },
  {
    id: 3,
    disciplinaEditalId: 2,
    topicoPaiId: null,
    descricao: 'Direito Administrativo',
    ordem: 1,
    status: 'Pendente',
  },
]

const createdTopic = {
  id: 4,
  disciplinaEditalId: 2,
  topicoPaiId: 1,
  descricao: 'Direitos Fundamentais',
  ordem: 1,
  status: 'Pendente',
}

const updateRequest = {
  descricao: 'Direito Constitucional Atualizado',
  ordem: 0,
  topicoPaiId: null,
  status: 'Estudando',
}

const updatedTopic = {
  id: 1,
  disciplinaEditalId: 2,
  topicoPaiId: null,
  descricao: 'Direito Constitucional Atualizado',
  ordem: 0,
  status: 'Estudando',
}

beforeEach(() => {
  clearAllUncertainTopicDeletions()
  clearAllUncertainTopicEdits()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  clearAllUncertainTopicDeletions()
  clearAllUncertainTopicEdits()
  sessionStorage.clear()
  vi.clearAllMocks()
})

function readStoredDeletions() {
  const stored = sessionStorage.getItem(storageKey)

  return stored ? JSON.parse(stored) : []
}

function storedDeletionRecord() {
  return {
    concursoId: 10,
    disciplinaId: 2,
    topicoId: 1,
    descricao: 'Direito Constitucional',
    ordem: 0,
    operation: 'delete',
    timestamp: Date.now(),
  }
}

describe('useContestTopicMutations', () => {
  it('cadastra um subtópico após consultar a lista existente', async () => {
    const apiGet = vi.fn().mockResolvedValue(topicos)
    const apiPost = vi.fn().mockResolvedValue(createdTopic)

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiPost,
      }),
    )

    await act(async () => {
      await expect(result.current.createTopic(request)).resolves.toEqual(
        createdTopic,
      )
    })

    expect(apiGet).toHaveBeenCalledWith(listPath)
    expect(apiPost).toHaveBeenCalledWith(listPath, request)
    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(result.current.state).toEqual({
      status: 'success',
      mode: 'create',
      topic: createdTopic,
    })
  })

  it('não envia o cadastro quando a consulta inicial falha', async () => {
    const apiGet = vi
      .fn()
      .mockRejectedValue(new Error('Falha ao consultar tópicos'))
    const apiPost = vi.fn()

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiPost,
      }),
    )

    await act(async () => {
      await expect(result.current.createTopic(request)).rejects.toThrow(
        'Falha ao consultar tópicos',
      )
    })

    expect(apiPost).not.toHaveBeenCalled()
    expect(result.current.state).toMatchObject({
      status: 'error',
      mode: 'create',
    })
  })

  it('trata 400 no cadastro como erro, não como incerteza', async () => {
    const apiGet = vi.fn().mockResolvedValue(topicos)
    const apiPost = vi
      .fn()
      .mockRejectedValue(new HttpError('Tópico pai inválido.', 400))

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiPost,
      }),
    )

    await act(async () => {
      await expect(result.current.createTopic(request)).rejects.toThrow(
        'Tópico pai inválido.',
      )
    })

    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(result.current.state).toMatchObject({
      status: 'error',
      mode: 'create',
      message: 'Tópico pai inválido.',
    })
  })

  it('mantém o cadastro incerto quando encontra um único registro compatível', async () => {
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(topicos)
      .mockResolvedValueOnce([...topicos, createdTopic])

    const apiPost = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiPost,
      }),
    )

    await act(async () => {
      await expect(result.current.createTopic(request)).rejects.toThrow(
        'Failed to fetch',
      )
    })

    expect(result.current.state.status).toBe('uncertain')
    expect(result.current.state.mode).toBe('create')

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state).toMatchObject({
      status: 'uncertain',
      mode: 'create',
      possibleMatch: createdTopic,
    })
    expect(result.current.state.message).toMatch(/não é possível confirmar/i)

    await expect(result.current.createTopic(request)).rejects.toThrow(
      /reconcilie o cadastro anterior/i,
    )

    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('permite aceitar explicitamente um registro compatível após a reconciliação', async () => {
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(topicos)
      .mockResolvedValueOnce([...topicos, createdTopic])

    const apiPost = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiPost,
      }),
    )

    await act(async () => {
      await expect(result.current.createTopic(request)).rejects.toThrow(
        'Failed to fetch',
      )
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    let acceptedTopic
    act(() => {
      acceptedTopic = result.current.acceptPossibleMatch()
    })

    expect(acceptedTopic).toEqual(createdTopic)
    expect(result.current.state).toMatchObject({
      status: 'reconciled',
      topic: createdTopic,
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
      .mockResolvedValueOnce(topicos)
      .mockResolvedValueOnce(topicos)

    const apiPost = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiPost,
      }),
    )

    await act(async () => {
      await expect(result.current.createTopic(request)).rejects.toThrow()
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state.status).toBe('uncertain')
    expect(result.current.state.message).toMatch(/ainda não confirmou/i)

    await expect(result.current.createTopic(request)).rejects.toThrow(
      /reconcilie o cadastro anterior/i,
    )

    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('não identifica automaticamente um cadastro quando há vários registros compatíveis', async () => {
    const anotherTopic = { ...createdTopic, id: 5 }

    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(topicos)
      .mockResolvedValueOnce([...topicos, createdTopic, anotherTopic])

    const apiPost = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiPost,
      }),
    )

    await act(async () => {
      await expect(result.current.createTopic(request)).rejects.toThrow()
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state.status).toBe('uncertain')
    expect(result.current.state.message).toMatch(/vários cadastros/i)
  })

  it('bloqueia uma segunda submissão enquanto a primeira está em andamento', async () => {
    let resolvePost

    const apiGet = vi.fn().mockResolvedValue(topicos)
    const apiPost = vi.fn(
      () =>
        new Promise((resolve) => {
          resolvePost = resolve
        }),
    )

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiPost,
      }),
    )

    let firstSubmission

    await act(async () => {
      firstSubmission = result.current.createTopic(request)

      await waitFor(() => {
        expect(apiPost).toHaveBeenCalledTimes(1)
      })
    })

    expect(result.current.isSubmitting).toBe(true)

    await expect(result.current.createTopic(request)).rejects.toThrow(
      /operação de tópico em andamento/i,
    )

    expect(apiPost).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolvePost(createdTopic)
      await firstSubmission
    })

    expect(result.current.isSubmitting).toBe(false)
  })

  it('atualiza um tópico e envia somente descrição, ordem, pai e status', async () => {
    const apiGet = vi.fn().mockResolvedValue(topicos)
    const apiPut = vi.fn().mockResolvedValue(updatedTopic)

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiPut,
      }),
    )

    await act(async () => {
      await expect(
        result.current.updateTopic(1, updateRequest),
      ).resolves.toEqual(updatedTopic)
    })

    expect(apiPut).toHaveBeenCalledWith(`${listPath}/1`, updateRequest)
    expect(Object.keys(apiPut.mock.calls[0][1])).toEqual([
      'descricao',
      'ordem',
      'topicoPaiId',
      'status',
    ])
    expect(result.current.state).toMatchObject({
      status: 'success',
      mode: 'edit',
      topic: updatedTopic,
    })
  })

  it('confirma uma edição incerta pela consulta individual do tópico', async () => {
    const apiPut = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const apiGet = vi.fn().mockResolvedValue(updatedTopic)

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiPut,
      }),
    )

    await act(async () => {
      await expect(
        result.current.updateTopic(1, updateRequest),
      ).rejects.toThrow('Failed to fetch')
    })

    expect(result.current.state.status).toBe('idle')
    expect(result.current.uncertainEdits).toHaveLength(1)

    await act(async () => {
      await expect(result.current.reconcileEdit(1)).resolves.toMatchObject({
        status: 'updated',
        topic: updatedTopic,
      })
    })
    expect(result.current.uncertainEdits).toEqual([])

    expect(apiGet).toHaveBeenCalledWith(`${listPath}/1`)
    expect(result.current.state).toMatchObject({
      status: 'success',
      mode: 'edit',
      topic: updatedTopic,
    })
  })

  it('mantém a edição incerta quando os dados atuais diferem dos enviados', async () => {
    const topicWithOldData = { ...topicos[0] }

    const apiPut = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const apiGet = vi.fn(async (path) =>
      path === listPath ? topicos : topicWithOldData,
    )

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: topicos,
        apiGet,
        apiPut,
      }),
    )

    await act(async () => {
      await expect(
        result.current.updateTopic(1, updateRequest),
      ).rejects.toThrow()
    })

    await act(async () => {
      await expect(result.current.reconcileEdit(1)).resolves.toMatchObject({
        status: 'different',
      })
    })

    expect(result.current.uncertainEdits).toHaveLength(1)
    expect(result.current.editReconciliationResults[1].status).toBe(
      'different',
    )

    await expect(result.current.updateTopic(1, updateRequest)).rejects.toThrow(
      /edição não reconciliada/i,
    )

    expect(apiPut).toHaveBeenCalledTimes(1)
  })

  it('informa quando o tópico não existe durante uma edição', async () => {
    const apiPut = vi
      .fn()
      .mockRejectedValue(new HttpError('Tópico não encontrado.', 404))

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiPut,
      }),
    )

    await act(async () => {
      await expect(
        result.current.updateTopic(1, updateRequest),
      ).rejects.toThrow('Tópico não encontrado.')
    })

    expect(result.current.state).toMatchObject({ status: 'not-found' })

    await act(async () => {
      await expect(
        result.current.updateTopic(1, updateRequest),
      ).rejects.toThrow()
    })

    expect(apiPut).toHaveBeenCalledTimes(2)
  })

  it('trata 400 na edição como erro, não como incerteza', async () => {
    const apiPut = vi
      .fn()
      .mockRejectedValue(new HttpError('Tópico pai inválido.', 400))

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiPut,
      }),
    )

    await act(async () => {
      await expect(
        result.current.updateTopic(1, updateRequest),
      ).rejects.toThrow('Tópico pai inválido.')
    })

    expect(result.current.state).toMatchObject({
      status: 'error',
      mode: 'edit',
      message: 'Tópico pai inválido.',
    })
  })

  it('exclui um tópico com sucesso e informa a cascata', async () => {
    const apiGet = vi
      .fn()
      .mockResolvedValue(topicos.filter((topic) => topic.id !== 1))
    const apiDelete = vi.fn().mockResolvedValue(undefined)

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiDelete,
      }),
    )

    await act(async () => {
      await expect(
        result.current.deleteTopic(topicos[0]),
      ).resolves.toBeUndefined()
    })

    // Um único DELETE no tópico pai: os descendentes saem em
    // cascata no backend, nunca um a um.
    expect(apiDelete).toHaveBeenCalledWith(`${listPath}/1`)
    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(result.current.state).toMatchObject({
      status: 'deleted',
      topicId: 1,
      topicDescricao: 'Direito Constitucional',
    })
    expect(result.current.state.message).toMatch(/descendentes/i)
    expect(readStoredDeletions()).toEqual([])
  })

  it('registra a exclusão incerta em sessionStorage quando o DELETE falha', async () => {
    const apiDelete = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const apiGet = vi.fn().mockResolvedValue(topicos)

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: topicos,
        apiGet,
        apiDelete,
      }),
    )

    await act(async () => {
      await expect(result.current.deleteTopic(topicos[0])).rejects.toThrow(
        'Failed to fetch',
      )
    })

    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(result.current.state.status).toBe('idle')
    expect(result.current.uncertainDeletions).toEqual([
      expect.objectContaining({ topicoId: 1 }),
    ])

    expect(readStoredDeletions()).toEqual([
      expect.objectContaining({
        concursoId: 10,
        disciplinaId: 2,
        topicoId: 1,
        descricao: 'Direito Constitucional',
        ordem: 0,
        operation: 'delete',
      }),
    ])

    await expect(result.current.deleteTopic(topicos[0])).rejects.toThrow(
      /região de uma exclusão ainda não confirmada/i,
    )

    expect(apiDelete).toHaveBeenCalledTimes(1)
  })

  it('reconcilia a exclusão incerta quando o tópico não existe mais', async () => {
    const apiDelete = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const apiGet = vi.fn(async (path) => {
      if (path === listPath) return topicos.slice(2)
      throw new HttpError('Tópico não encontrado.', 404)
    })

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiDelete,
      }),
    )

    await act(async () => {
      await expect(result.current.deleteTopic(topicos[0])).rejects.toThrow()
    })

    expect(result.current.uncertainDeletions).toHaveLength(1)

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toEqual({
        status: 'deleted',
      })
    })

    expect(apiGet).toHaveBeenCalledWith(`${listPath}/1`)
    expect(result.current.state).toMatchObject({
      status: 'deleted',
      topicId: 1,
      topicDescricao: 'Direito Constitucional',
    })
    expect(readStoredDeletions()).toEqual([])
  })

  it('mantém a exclusão incerta quando o tópico ainda existe', async () => {
    const apiDelete = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const apiGet = vi.fn(async (path) =>
      path === listPath ? topicos : topicos[0],
    )

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiDelete,
      }),
    )

    await act(async () => {
      await expect(result.current.deleteTopic(topicos[0])).rejects.toThrow()
    })

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toMatchObject({
        status: 'exists',
      })
    })

    expect(result.current.uncertainDeletions).toHaveLength(1)
    expect(
      result.current.deleteReconciliationResults[1].message,
    ).toMatch(/ainda existe/i)
    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(readStoredDeletions()).toHaveLength(1)
  })

  it('mantém a exclusão incerta quando a consulta de reconciliação falha', async () => {
    const apiDelete = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const apiGet = vi
      .fn()
      .mockRejectedValue(new Error('Falha ao consultar tópico'))

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiDelete,
      }),
    )

    await act(async () => {
      await expect(result.current.deleteTopic(topicos[0])).rejects.toThrow()
    })

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toMatchObject({
        status: 'unavailable',
        message: 'Falha ao consultar tópico',
      })
    })

    expect(result.current.uncertainDeletions).toHaveLength(1)
    expect(result.current.unverifiedDeletionIds).toEqual([1])
    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(readStoredDeletions()).toHaveLength(1)
  })

  it('recupera uma exclusão incerta após desmontar e montar novamente', async () => {
    const apiDelete = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))

    const { result, unmount } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiDelete,
      }),
    )

    await act(async () => {
      await expect(result.current.deleteTopic(topicos[0])).rejects.toThrow()
    })

    expect(result.current.uncertainDeletions).toHaveLength(1)

    unmount()

    const apiGet = vi.fn(async (path) => {
      if (path === listPath) return topicos.slice(2)
      throw new HttpError('Tópico não encontrado.', 404)
    })

    const secondRender = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiDelete,
      }),
    )

    expect(secondRender.result.current.uncertainDeletions).toEqual([
      expect.objectContaining({
        topicoId: 1,
        descricao: 'Direito Constitucional',
      }),
    ])
    // Restaurado: ainda não verificado nesta montagem.
    expect(secondRender.result.current.unverifiedDeletionIds).toEqual([1])

    await act(async () => {
      await expect(
        secondRender.result.current.reconcileDelete(1),
      ).resolves.toEqual({ status: 'deleted' })
    })

    expect(secondRender.result.current.state).toMatchObject({
      status: 'deleted',
      topicId: 1,
    })
    expect(readStoredDeletions()).toEqual([])
  })

  it('reconcilia uma exclusão incerta restaurada de sessionStorage sem mutação anterior no hook', async () => {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([storedDeletionRecord()]),
    )

    const apiGet = vi.fn(async (path) => {
      if (path === listPath) return topicos.slice(2)
      throw new HttpError('Tópico não encontrado.', 404)
    })

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
      }),
    )

    expect(result.current.uncertainDeletions).toEqual([
      expect.objectContaining({
        topicoId: 1,
        descricao: 'Direito Constitucional',
      }),
    ])
    expect(result.current.unverifiedDeletionIds).toEqual([1])

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toEqual({
        status: 'deleted',
      })
    })

    expect(apiGet).toHaveBeenCalledWith(`${listPath}/1`)
    expect(result.current.state).toMatchObject({
      status: 'deleted',
      topicId: 1,
    })
    expect(readStoredDeletions()).toEqual([])
  })

  it('acompanha a disciplina atual ao trocar de disciplina com registro incerto', async () => {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([storedDeletionRecord()]),
    )

    const apiGet = vi.fn(async (path) => {
      if (path === `${listPath}/1`) {
        throw new HttpError('Tópico não encontrado.', 404)
      }

      return topicos
    })
    const apiPost = vi.fn().mockResolvedValue(createdTopic)

    const { result, rerender } = renderHook(
      ({ disciplinaId }) =>
        useContestTopicMutations({
          concursoId: 10,
          disciplinaId,
          apiGet,
          apiPost,
        }),
      { initialProps: { disciplinaId: 2 } },
    )

    expect(result.current.uncertainDeletions).toHaveLength(1)

    rerender({ disciplinaId: 3 })

    expect(result.current.state.status).toBe('idle')

    await act(async () => {
      await expect(result.current.createTopic(request)).resolves.toEqual(
        createdTopic,
      )
    })

    expect(apiPost).toHaveBeenCalledWith(
      '/api/concursos/10/disciplinas/3/topicos',
      request,
    )
    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(result.current.state).toMatchObject({
      status: 'success',
      mode: 'create',
    })

    rerender({ disciplinaId: 2 })

    expect(result.current.uncertainDeletions).toHaveLength(1)

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toEqual({
        status: 'deleted',
      })
    })

    expect(result.current.state).toMatchObject({
      status: 'deleted',
      topicId: 1,
    })
    expect(readStoredDeletions()).toEqual([])
  })

  it('não bloqueia outro concurso com registro incerto de um concurso diferente', async () => {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([storedDeletionRecord()]),
    )

    const apiGet = vi.fn().mockResolvedValue(topicos)
    const apiPost = vi.fn().mockResolvedValue(createdTopic)

    const { result, rerender } = renderHook(
      ({ concursoId }) =>
        useContestTopicMutations({
          concursoId,
          disciplinaId: 2,
          apiGet,
          apiPost,
        }),
      { initialProps: { concursoId: 10 } },
    )

    expect(result.current.uncertainDeletions).toHaveLength(1)

    rerender({ concursoId: 20 })

    expect(result.current.state.status).toBe('idle')

    await act(async () => {
      await expect(result.current.createTopic(request)).resolves.toEqual(
        createdTopic,
      )
    })

    expect(apiPost).toHaveBeenCalledWith(
      '/api/concursos/20/disciplinas/2/topicos',
      request,
    )
    expect(apiPost).toHaveBeenCalledTimes(1)

    // O registro do concurso 10 continua guardado para reconciliação.
    expect(readStoredDeletions()).toHaveLength(1)
  })

  it('recupera a exclusão incerta a partir de sessionStorage após recarregar os módulos', async () => {
    // Escreve diretamente em sessionStorage, sem passar por
    // registerDeleteUncertain: a recuperação não pode vir do cache
    // em memória, que é descartado junto com os módulos.
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([storedDeletionRecord()]),
    )

    vi.resetModules()

    const { useContestTopicMutations: freshHook } = await import(
      '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicMutations'
    )

    const apiGet = vi.fn(async (path) => {
      if (path === listPath) return topicos.slice(2)
      throw new HttpError('Tópico não encontrado.', 404)
    })

    const { result } = renderHook(() =>
      freshHook({ concursoId: 10, disciplinaId: 2, apiGet }),
    )

    expect(result.current.uncertainDeletions).toEqual([
      expect.objectContaining({
        topicoId: 1,
        descricao: 'Direito Constitucional',
      }),
    ])
    expect(result.current.unverifiedDeletionIds).toEqual([1])

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toEqual({
        status: 'deleted',
      })
    })

    expect(result.current.state).toMatchObject({
      status: 'deleted',
      topicId: 1,
    })
    expect(readStoredDeletions()).toEqual([])
  })

  it('informa MutationSyncError quando o cadastro é confirmado mas a lista não atualiza', async () => {
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(topicos)
      .mockRejectedValueOnce(new Error('Falha ao atualizar a lista'))
    const apiPost = vi.fn().mockResolvedValue(createdTopic)

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiPost,
      }),
    )

    await act(async () => {
      await expect(result.current.createTopic(request)).rejects.toThrow(
        SharedMutationSyncError,
      )
    })

    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(result.current.state).toMatchObject({
      status: 'sync-failed',
      mode: 'create',
    })
    expect(result.current.state.message).toMatch(
      /lista não pôde ser atualizada/i,
    )
  })

  it('informa MutationSyncError quando a edição é confirmada mas a lista não atualiza', async () => {
    const apiGet = vi
      .fn()
      .mockRejectedValue(new Error('Falha ao atualizar a lista'))
    const apiPut = vi.fn().mockResolvedValue(updatedTopic)

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiPut,
      }),
    )

    await act(async () => {
      await expect(
        result.current.updateTopic(1, updateRequest),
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
      .mockResolvedValue(updatedTopic)
    const apiGet = vi
      .fn()
      .mockRejectedValueOnce(new HttpError('Tópico não encontrado.', 404))
      .mockResolvedValue(topicos)

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiPut,
      }),
    )

    await act(async () => {
      await expect(
        result.current.updateTopic(1, updateRequest),
      ).rejects.toThrow('Failed to fetch')
    })

    expect(result.current.uncertainEdits).toHaveLength(1)

    await act(async () => {
      await expect(result.current.reconcileEdit(1)).resolves.toEqual({
        status: 'missing',
      })
    })

    expect(result.current.uncertainEdits).toEqual([])
    expect(result.current.state).toMatchObject({ status: 'not-found' })
    expect(result.current.state.message).toMatch(
      /não foi encontrado durante a reconciliação/i,
    )

    // A reconciliação resolveu o caso terminal: novas operações
    // voltam a funcionar sem recarregar a aba.
    await act(async () => {
      await expect(
        result.current.updateTopic(1, updateRequest),
      ).resolves.toEqual(updatedTopic)
    })

    expect(apiPut).toHaveBeenCalledTimes(2)
    expect(result.current.state).toMatchObject({
      status: 'success',
      mode: 'edit',
      topic: updatedTopic,
    })
  })

  it('informa quando a disciplina não existe durante um cadastro', async () => {
    const apiGet = vi.fn().mockResolvedValue(topicos)
    const apiPost = vi
      .fn()
      .mockRejectedValue(new HttpError('Disciplina não encontrada.', 404))

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiPost,
      }),
    )

    await act(async () => {
      await expect(result.current.createTopic(request)).rejects.toThrow(
        'Disciplina não encontrada.',
      )
    })

    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(result.current.state).toMatchObject({
      status: 'not-found',
      message:
        'A disciplina selecionada não foi encontrada. Atualize a lista de disciplinas.',
    })
  })

  it('informa MutationSyncError quando a exclusão é confirmada mas a lista não atualiza', async () => {
    const apiGet = vi
      .fn()
      .mockRejectedValue(new Error('Falha ao atualizar a lista'))
    const apiDelete = vi.fn().mockResolvedValue(undefined)

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiDelete,
      }),
    )

    await act(async () => {
      await expect(result.current.deleteTopic(topicos[0])).rejects.toThrow(
        SharedMutationSyncError,
      )
    })

    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(result.current.state).toMatchObject({
      status: 'sync-failed',
      mode: 'delete',
    })
  })

  it('trata DELETE com 404 como exclusão já aplicada', async () => {
    const apiDelete = vi
      .fn()
      .mockRejectedValue(new HttpError('Tópico não encontrado.', 404))

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiDelete,
      }),
    )

    await act(async () => {
      await expect(
        result.current.deleteTopic(topicos[0]),
      ).resolves.toBeUndefined()
    })

    expect(apiDelete).toHaveBeenCalledWith(`${listPath}/1`)
    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(result.current.state).toMatchObject({
      status: 'deleted',
      topicId: 1,
      topicDescricao: 'Direito Constitucional',
    })
    expect(result.current.state.message).toMatch(/já havia sido excluído/i)
    expect(readStoredDeletions()).toEqual([])
  })

  it('bloqueia uma nova operação enquanto há um cadastro incerto pendente', async () => {
    const apiGet = vi.fn().mockResolvedValue(topicos)
    const apiPost = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiPost,
      }),
    )

    await act(async () => {
      await expect(result.current.createTopic(request)).rejects.toThrow()
    })

    expect(result.current.state.status).toBe('uncertain')

    await expect(result.current.updateTopic(1, updateRequest)).rejects.toThrow(
      /reconcilie o cadastro anterior/i,
    )

    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('impede reconciliação sem operação pendente', async () => {
    const { result } = renderHook(() =>
      useContestTopicMutations({ concursoId: 10, disciplinaId: 2 }),
    )

    await expect(result.current.reconcile()).rejects.toThrow(
      'Não existe uma operação pendente de reconciliação.',
    )
  })
})

describe('useContestTopicMutations — exclusão incerta delimitada', () => {
  const arvore = [
    ...topicos,
    {
      id: 4,
      disciplinaEditalId: 2,
      topicoPaiId: 2,
      descricao: 'Controle concentrado',
      ordem: 0,
      status: 'Pendente',
    },
    {
      id: 5,
      disciplinaEditalId: 2,
      topicoPaiId: 3,
      descricao: 'Atos administrativos',
      ordem: 0,
      status: 'Pendente',
    },
  ]

  function seedDeletion(topicoId, descricao) {
    const stored = JSON.parse(
      sessionStorage.getItem(storageKey) ?? '[]',
    )
    stored.push({
      concursoId: 10,
      disciplinaId: 2,
      topicoId,
      descricao,
      ordem: 0,
      operation: 'delete',
      timestamp: Date.now(),
    })
    sessionStorage.setItem(storageKey, JSON.stringify(stored))
  }

  async function makePendingDelete(result, topic) {
    await act(async () => {
      await expect(result.current.deleteTopic(topic)).rejects.toThrow()
    })
  }

  it('permite cadastrar raiz e subtópico independente e editar independente com exclusão incerta em outro ramo', async () => {
    const apiDelete = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const apiGet = vi.fn().mockResolvedValue(arvore)
    const apiPost = vi.fn().mockResolvedValue(createdTopic)
    const apiPut = vi.fn().mockResolvedValue({ ...arvore[2], ordem: 2 })

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
        apiPost,
        apiPut,
        apiDelete,
      }),
    )

    await makePendingDelete(result, arvore[0])
    expect(result.current.uncertainDeletions).toHaveLength(1)
    expect(result.current.unverifiedDeletionIds).toEqual([])

    await act(async () => {
      await expect(
        result.current.createTopic({
          descricao: 'Novo tópico principal',
          ordem: 2,
          topicoPaiId: null,
          status: 'Pendente',
        }),
      ).resolves.toEqual(createdTopic)
    })

    await act(async () => {
      await expect(
        result.current.createTopic({
          descricao: 'Subtópico independente',
          ordem: 1,
          topicoPaiId: 3,
          status: 'Pendente',
        }),
      ).resolves.toEqual(createdTopic)
    })

    await act(async () => {
      await expect(
        result.current.updateTopic(3, {
          descricao: 'Direito Administrativo',
          ordem: 2,
          topicoPaiId: null,
          status: 'Estudando',
        }),
      ).resolves.toMatchObject({ id: 3 })
    })

    // A pendência anterior continua registrada e visível.
    expect(result.current.uncertainDeletions).toHaveLength(1)
    expect(readStoredDeletions()).toHaveLength(1)
    expect(apiDelete).toHaveBeenCalledTimes(1)
  })

  it('permite excluir tópico independente com exclusão incerta em outro ramo', async () => {
    const apiDelete = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(undefined)
    const apiGet = vi.fn().mockResolvedValue(arvore)

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
        apiDelete,
      }),
    )

    await makePendingDelete(result, arvore[0])

    await act(async () => {
      await expect(result.current.deleteTopic(arvore[2])).resolves.toBeUndefined()
    })

    expect(apiDelete).toHaveBeenCalledTimes(2)
    expect(result.current.uncertainDeletions).toHaveLength(1)
  })

  it('bloqueia no hook operações dentro da região protegida e mover para ela', async () => {
    const apiDelete = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const apiGet = vi.fn().mockResolvedValue(arvore)
    const apiPost = vi.fn()
    const apiPut = vi.fn()

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
        apiPost,
        apiPut,
        apiDelete,
      }),
    )

    await makePendingDelete(result, arvore[0])

    // Cadastrar no pendente e em descendente.
    await expect(
      result.current.createTopic({
        descricao: 'Filho do pendente',
        ordem: 0,
        topicoPaiId: 1,
        status: 'Pendente',
      }),
    ).rejects.toThrow(/região de uma exclusão/i)
    await expect(
      result.current.createTopic({
        descricao: 'Filho de descendente',
        ordem: 0,
        topicoPaiId: 4,
        status: 'Pendente',
      }),
    ).rejects.toThrow(/região de uma exclusão/i)

    // Editar pendente e descendente.
    await expect(
      result.current.updateTopic(1, updateRequest),
    ).rejects.toThrow(/região de uma exclusão/i)
    await expect(
      result.current.updateTopic(2, {
        descricao: 'Controle de Constitucionalidade',
        ordem: 0,
        topicoPaiId: 1,
        status: 'Estudando',
      }),
    ).rejects.toThrow(/região de uma exclusão/i)

    // Mover independente para dentro da região.
    await expect(
      result.current.updateTopic(3, {
        descricao: 'Direito Administrativo',
        ordem: 0,
        topicoPaiId: 2,
        status: 'Pendente',
      }),
    ).rejects.toThrow(/região de uma exclusão/i)

    // Excluir pendente ou descendente.
    await expect(result.current.deleteTopic(arvore[1])).rejects.toThrow(
      /região de uma exclusão/i,
    )

    expect(apiPost).not.toHaveBeenCalled()
    expect(apiPut).not.toHaveBeenCalled()
    expect(apiDelete).toHaveBeenCalledTimes(1)
    // Nenhum bloqueio registra incerteza falsa: só a exclusão
    // original permanece, sem edição incerta criada.
    expect(
      result.current.uncertainDeletions.map((d) => d.topicoId),
    ).toEqual([1])
    expect(result.current.uncertainEdits).toEqual([])
    expect(readStoredDeletions()).toHaveLength(1)
    expect(
      JSON.parse(
        sessionStorage.getItem('cadernoatlas:uncertain-topic-edits') ??
          '[]',
      ),
    ).toEqual([])
  })

  it('bloqueia excluir ancestral cuja cascata alcançaria o tópico pendente', async () => {
    const apiDelete = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const apiGet = vi.fn().mockResolvedValue(arvore)

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
        apiDelete,
      }),
    )

    await makePendingDelete(result, arvore[1])

    await expect(result.current.deleteTopic(arvore[0])).rejects.toThrow(
      /alcançaria um subtópico/i,
    )
    expect(apiDelete).toHaveBeenCalledTimes(1)
    // O ancestral bloqueado não ganha registro de exclusão incerta.
    expect(
      result.current.uncertainDeletions.map((d) => d.topicoId),
    ).toEqual([2])
    expect(readStoredDeletions()).toHaveLength(1)
  })

  it('restaurado após reload exige consultar cada exclusão antes de mutar', async () => {
    seedDeletion(1, 'Direito Constitucional')

    const apiGet = vi.fn(async (path) =>
      path === listPath ? arvore : arvore[0],
    )
    const apiPost = vi.fn().mockResolvedValue(createdTopic)

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
        apiPost,
      }),
    )

    expect(result.current.unverifiedDeletionIds).toEqual([1])

    await expect(
      result.current.createTopic({
        descricao: 'Independente',
        ordem: 2,
        topicoPaiId: null,
        status: 'Pendente',
      }),
    ).rejects.toThrow(/consulte novamente cada exclusão/i)
    expect(apiPost).not.toHaveBeenCalled()

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toMatchObject({
        status: 'exists',
      })
    })

    expect(result.current.unverifiedDeletionIds).toEqual([])
    // GET 200 mantém o registro, sem repetir DELETE.
    expect(result.current.uncertainDeletions).toHaveLength(1)

    await act(async () => {
      await expect(
        result.current.createTopic({
          descricao: 'Independente',
          ordem: 2,
          topicoPaiId: null,
          status: 'Pendente',
        }),
      ).resolves.toEqual(createdTopic)
    })
  })

  it('falha de consulta ou de atualização da lista não libera mutações dependentes', async () => {
    seedDeletion(1, 'Direito Constitucional')

    let listFails = false
    const apiGet = vi.fn(async (path) => {
      if (path === listPath) {
        if (listFails) throw new Error('Falha na lista')
        return arvore
      }
      if (listFails) return arvore[0]
      throw new Error('Falha ao consultar tópico')
    })
    const apiPost = vi.fn().mockResolvedValue(createdTopic)

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
        apiPost,
      }),
    )

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toMatchObject({
        status: 'unavailable',
      })
    })
    expect(result.current.unverifiedDeletionIds).toEqual([1])
    expect(readStoredDeletions()).toHaveLength(1)

    // Individual 200, mas lista falha: continua sem liberar.
    listFails = true
    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toMatchObject({
        status: 'unavailable',
      })
    })
    expect(result.current.unverifiedDeletionIds).toEqual([1])

    await expect(
      result.current.createTopic({
        descricao: 'Independente',
        ordem: 2,
        topicoPaiId: null,
        status: 'Pendente',
      }),
    ).rejects.toThrow(/consulte novamente cada exclusão/i)
    expect(apiPost).not.toHaveBeenCalled()
  })

  it('reconcilia várias exclusões incertas independentemente', async () => {
    seedDeletion(1, 'Direito Constitucional')
    seedDeletion(3, 'Direito Administrativo')

    const apiGet = vi.fn(async (path) => {
      if (path === listPath) return arvore
      if (path === `${listPath}/1`) {
        throw new HttpError('Tópico não encontrado.', 404)
      }
      return arvore[2]
    })

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
      }),
    )

    expect(result.current.uncertainDeletions).toHaveLength(2)
    expect(result.current.unverifiedDeletionIds).toEqual([1, 3])

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toEqual({
        status: 'deleted',
      })
    })

    // Só o registro correspondente saiu; o outro segue pendente.
    expect(result.current.uncertainDeletions).toEqual([
      expect.objectContaining({ topicoId: 3 }),
    ])
    expect(result.current.unverifiedDeletionIds).toEqual([3])
    expect(readStoredDeletions()).toHaveLength(1)

    await act(async () => {
      await expect(result.current.reconcileDelete(3)).resolves.toMatchObject({
        status: 'exists',
      })
    })

    expect(result.current.uncertainDeletions).toHaveLength(1)
    expect(result.current.unverifiedDeletionIds).toEqual([])
  })

  it('edição incerta persiste, não bloqueia independentes e reconcilia sem repetir PUT', async () => {
    const apiPut = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue({ ...arvore[2], ordem: 2 })
    const apiGet = vi.fn().mockResolvedValue(arvore)

    const { result, unmount } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
        apiPut,
      }),
    )

    await act(async () => {
      await expect(
        result.current.updateTopic(1, updateRequest, 'Direito Constitucional'),
      ).rejects.toThrow('Failed to fetch')
    })

    expect(result.current.uncertainEdits).toEqual([
      expect.objectContaining({
        topicoId: 1,
        requested: updateRequest,
      }),
    ])
    expect(
      JSON.parse(
        sessionStorage.getItem('cadernoatlas:uncertain-topic-edits'),
      ),
    ).toHaveLength(1)

    // Independente continua editável; o próprio tópico, não.
    await act(async () => {
      await expect(
        result.current.updateTopic(3, {
          descricao: 'Direito Administrativo',
          ordem: 2,
          topicoPaiId: null,
          status: 'Estudando',
        }),
      ).resolves.toMatchObject({ id: 3 })
    })
    await expect(
      result.current.updateTopic(1, updateRequest),
    ).rejects.toThrow(/edição não reconciliada/i)
    expect(apiPut).toHaveBeenCalledTimes(2)
    // O bloqueio não cria um segundo registro de edição incerta.
    expect(result.current.uncertainEdits).toHaveLength(1)

    unmount()

    // Após reload/remontagem, a edição pendente é restaurada.
    const apiGetAfterReload = vi.fn().mockResolvedValue(updatedTopic)
    const second = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet: apiGetAfterReload,
        apiPut,
      }),
    )

    expect(second.result.current.uncertainEdits).toHaveLength(1)

    await act(async () => {
      await expect(
        second.result.current.reconcileEdit(1),
      ).resolves.toMatchObject({ status: 'updated' })
    })

    expect(second.result.current.uncertainEdits).toEqual([])
    expect(apiPut).toHaveBeenCalledTimes(2)
  })

  it('falha da consulta prévia não registra incerteza de PUT/DELETE não enviados', async () => {
    const apiDelete = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const apiPut = vi.fn()
    let listFails = false
    const apiGet = vi.fn(async () => {
      if (listFails) throw new TypeError('Failed to fetch')
      return arvore
    })

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
        apiPut,
        apiDelete,
      }),
    )

    await makePendingDelete(result, arvore[0])
    listFails = true

    await act(async () => {
      await expect(
        result.current.updateTopic(3, {
          descricao: 'Direito Administrativo',
          ordem: 2,
          topicoPaiId: null,
          status: 'Estudando',
        }),
      ).rejects.toThrow('Failed to fetch')
    })
    await act(async () => {
      await expect(result.current.deleteTopic(arvore[2])).rejects.toThrow(
        'Failed to fetch',
      )
    })

    expect(apiPut).not.toHaveBeenCalled()
    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(result.current.uncertainEdits).toEqual([])
    expect(
      result.current.uncertainDeletions.map((d) => d.topicoId),
    ).toEqual([1])
    expect(result.current.state).toMatchObject({
      status: 'error',
      mode: 'delete',
    })
  })

  it('reconciliar exclusão não sobrescreve sync-failed do cadastro', async () => {
    const apiDelete = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const apiPost = vi.fn().mockResolvedValue(createdTopic)
    let listCalls = 0
    const apiGet = vi.fn(async (path) => {
      if (path !== listPath) {
        throw new HttpError('Tópico não encontrado.', 404)
      }
      listCalls += 1
      // 1ª: lista inicial do cadastro; 2ª: refresh pós-POST falha.
      if (listCalls === 2) throw new Error('Falha ao atualizar lista')
      return arvore
    })

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
        apiPost,
        apiDelete,
      }),
    )

    await makePendingDelete(result, arvore[0])

    await act(async () => {
      await expect(
        result.current.createTopic({
          descricao: 'Novo tópico principal',
          ordem: 2,
          topicoPaiId: null,
          status: 'Pendente',
        }),
      ).rejects.toThrow()
    })
    expect(result.current.state).toMatchObject({
      status: 'sync-failed',
      mode: 'create',
    })

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toEqual({
        status: 'deleted',
      })
    })

    // Registro limpo, mas o aviso de sincronização do cadastro
    // permanece: o formulário confirmado não reabilita.
    expect(result.current.uncertainDeletions).toEqual([])
    expect(result.current.state).toMatchObject({
      status: 'sync-failed',
      mode: 'create',
    })
    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('reconciliar edição não sobrescreve cadastro incerto', async () => {
    const apiPut = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const apiPost = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const apiGet = vi.fn(async (path) =>
      path === listPath ? arvore : updatedTopic,
    )

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
        apiPost,
        apiPut,
      }),
    )

    await act(async () => {
      await expect(
        result.current.updateTopic(1, updateRequest, 'Direito Constitucional'),
      ).rejects.toThrow('Failed to fetch')
    })
    expect(result.current.uncertainEdits).toHaveLength(1)

    await act(async () => {
      await expect(
        result.current.createTopic({
          descricao: 'Novo tópico principal',
          ordem: 2,
          topicoPaiId: null,
          status: 'Pendente',
        }),
      ).rejects.toThrow()
    })
    expect(result.current.state.status).toBe('uncertain')

    await act(async () => {
      await expect(result.current.reconcileEdit(1)).resolves.toMatchObject({
        status: 'updated',
      })
    })

    // Edição reconciliada e limpa, mas o cadastro incerto continua
    // visível e reconciliável, sem beco sem saída.
    expect(result.current.uncertainEdits).toEqual([])
    expect(result.current.state.status).toBe('uncertain')
    expect(apiPut).toHaveBeenCalledTimes(1)
    expect(apiPost).toHaveBeenCalledTimes(1)
  })
})

describe('useContestTopicMutations — liberação explícita da exclusão incerta', () => {
  const arvore = [
    ...topicos,
    {
      id: 4,
      disciplinaEditalId: 2,
      topicoPaiId: 2,
      descricao: 'Controle concentrado',
      ordem: 0,
      status: 'Pendente',
    },
    {
      id: 5,
      disciplinaEditalId: 2,
      topicoPaiId: 3,
      descricao: 'Atos administrativos',
      ordem: 0,
      status: 'Pendente',
    },
  ]

  function seedDeletion(topicoId, descricao) {
    const stored = JSON.parse(sessionStorage.getItem(storageKey) ?? '[]')
    stored.push({
      concursoId: 10,
      disciplinaId: 2,
      topicoId,
      descricao,
      ordem: 0,
      operation: 'delete',
      timestamp: Date.now(),
    })
    sessionStorage.setItem(storageKey, JSON.stringify(stored))
  }

  function apiGetArvore() {
    return vi.fn(async (path) => {
      if (path === listPath) return arvore
      const topic = arvore.find(
        (candidate) => path === `${listPath}/${candidate.id}`,
      )
      if (topic) return topic
      throw new HttpError('Tópico não encontrado.', 404)
    })
  }

  it('recusa liberação sem consulta, com consulta falha e com lista não atualizada; libera após GET 200 com lista ok', async () => {
    seedDeletion(1, 'Direito Constitucional')
    seedDeletion(3, 'Direito Administrativo')

    let mode = 'query-fails'
    const apiGet = vi.fn(async (path) => {
      if (mode === 'query-fails' && path === `${listPath}/1`) {
        throw new TypeError('Failed to fetch')
      }
      if (mode === 'list-fails' && path === listPath) {
        throw new TypeError('Failed to fetch')
      }
      if (path === listPath) return arvore
      return arvore.find(
        (candidate) => path === `${listPath}/${candidate.id}`,
      )
    })
    const apiPost = vi.fn()
    const apiPut = vi.fn()
    const apiDelete = vi.fn()

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
        apiPost,
        apiPut,
        apiDelete,
      }),
    )

    // Antes de qualquer consulta individual: recusada no hook.
    expect(() => result.current.releaseDeleteTracking(1)).toThrow(
      /Consulte novamente/,
    )
    expect(result.current.uncertainDeletions).toHaveLength(2)

    // Consulta individual falhou: continua recusada.
    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toMatchObject({
        status: 'unavailable',
      })
    })
    expect(() => result.current.releaseDeleteTracking(1)).toThrow(
      /Consulte novamente/,
    )

    // GET 200, mas a lista não atualizou: continua recusada.
    mode = 'list-fails'
    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toMatchObject({
        status: 'unavailable',
      })
    })
    expect(() => result.current.releaseDeleteTracking(1)).toThrow(
      /Consulte novamente/,
    )
    expect(readStoredDeletions()).toHaveLength(2)

    // GET 200 com lista atualizada: pendência mantida, sem repetir
    // DELETE, e a liberação passa a ser possível.
    mode = 'ok'
    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toMatchObject({
        status: 'exists',
      })
    })
    expect(result.current.uncertainDeletions).toHaveLength(2)
    expect(apiDelete).not.toHaveBeenCalled()

    act(() => {
      result.current.releaseDeleteTracking(1)
    })

    // Só o registro selecionado saiu; o outro permanece intacto e
    // nenhuma mutação foi chamada pela liberação.
    expect(result.current.uncertainDeletions).toEqual([
      expect.objectContaining({ topicoId: 3 }),
    ])
    expect(readStoredDeletions()).toEqual([
      expect.objectContaining({ topicoId: 3 }),
    ])
    expect(apiPost).not.toHaveBeenCalled()
    expect(apiPut).not.toHaveBeenCalled()
    expect(apiDelete).not.toHaveBeenCalled()

    // Segunda liberação (concorrente/duplicada) é recusada.
    expect(() => result.current.releaseDeleteTracking(1)).toThrow(
      /Não existe uma exclusão pendente/,
    )
  })

  it('exclusão criada nesta montagem, ainda sem consulta, não pode ser liberada', async () => {
    const apiGet = apiGetArvore()
    const apiDelete = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
        apiDelete,
      }),
    )

    await act(async () => {
      await expect(result.current.deleteTopic(arvore[0])).rejects.toThrow()
    })

    // Verificada para operações independentes, mas sem GET 200 +
    // lista atualizada não há liberação.
    expect(result.current.unverifiedDeletionIds).toEqual([])
    expect(() => result.current.releaseDeleteTracking(1)).toThrow(
      /Consulte novamente/,
    )
    expect(result.current.uncertainDeletions).toHaveLength(1)
  })

  it('após liberar, retoma o gerenciamento do tópico e dos descendentes', async () => {
    seedDeletion(1, 'Direito Constitucional')

    const apiGet = apiGetArvore()
    const apiPost = vi.fn().mockResolvedValue(createdTopic)
    const apiPut = vi.fn(async (path, body) => ({
      ...arvore[0],
      ...body,
    }))
    const apiDelete = vi.fn().mockResolvedValue(undefined)

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
        apiPost,
        apiPut,
        apiDelete,
      }),
    )

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toMatchObject({
        status: 'exists',
      })
    })

    act(() => {
      result.current.releaseDeleteTracking(1)
    })

    expect(result.current.uncertainDeletions).toEqual([])

    // Adicionar subtópico ao tópico liberado e a um descendente.
    await act(async () => {
      await result.current.createTopic({ ...request, topicoPaiId: 1 })
      await result.current.createTopic({ ...request, topicoPaiId: 2 })
    })
    expect(apiPost).toHaveBeenCalledTimes(2)

    // Editar o tópico liberado e um descendente.
    await act(async () => {
      await result.current.updateTopic(1, updateRequest)
      await result.current.updateTopic(2, {
        descricao: 'Controle de Constitucionalidade Atualizado',
        ordem: 0,
        topicoPaiId: 1,
        status: 'Estudando',
      })
    })
    expect(apiPut).toHaveBeenCalledTimes(2)

    // Excluir descendente e o próprio tópico liberado, pela
    // confirmação normal (um DELETE cada, sem cascata manual).
    await act(async () => {
      await result.current.deleteTopic(arvore[3])
      await result.current.deleteTopic(arvore[0])
    })
    expect(apiDelete).toHaveBeenCalledTimes(2)
    expect(apiDelete).toHaveBeenCalledWith(`${listPath}/4`)
    expect(apiDelete).toHaveBeenCalledWith(`${listPath}/1`)
  })

  it('liberar uma região mantém as proteções dos outros registros', async () => {
    seedDeletion(1, 'Direito Constitucional')
    seedDeletion(3, 'Direito Administrativo')

    const apiGet = apiGetArvore()
    const apiPost = vi.fn().mockResolvedValue(createdTopic)
    const apiPut = vi.fn(async (path, body) => ({ ...arvore[0], ...body }))

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
        apiPost,
        apiPut,
      }),
    )

    await act(async () => {
      await result.current.reconcileDelete(1)
      await result.current.reconcileDelete(3)
    })

    act(() => {
      result.current.releaseDeleteTracking(1)
    })

    // Região liberada editável; região do outro registro segue
    // protegida no hook.
    await act(async () => {
      await result.current.updateTopic(1, updateRequest)
    })

    await act(async () => {
      await expect(
        result.current.updateTopic(5, {
          descricao: 'Atos administrativos atualizados',
          ordem: 0,
          topicoPaiId: 3,
          status: 'Pendente',
        }),
      ).rejects.toThrow(/região de uma exclusão/)
      await expect(
        result.current.createTopic({ ...request, topicoPaiId: 3 }),
      ).rejects.toThrow(/região de uma exclusão/)
    })

    expect(result.current.uncertainDeletions).toEqual([
      expect.objectContaining({ topicoId: 3 }),
    ])
  })

  it('falha de gravação no sessionStorage expõe persistência indisponível e mantém a proteção', async () => {
    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('QuotaExceededError')
      })

    try {
      const apiGet = apiGetArvore()
      const apiDelete = vi
        .fn()
        .mockRejectedValue(new TypeError('Failed to fetch'))
      const apiPut = vi
        .fn()
        .mockRejectedValue(new TypeError('Failed to fetch'))

      const { result } = renderHook(() =>
        useContestTopicMutations({
          concursoId: 10,
          disciplinaId: 2,
          topics: arvore,
          apiGet,
          apiDelete,
          apiPut,
        }),
      )

      expect(result.current.isDeletePersistenceUnavailable).toBe(false)
      expect(result.current.isEditPersistenceUnavailable).toBe(false)

      await act(async () => {
        await expect(result.current.deleteTopic(arvore[0])).rejects.toThrow()
      })

      // Acompanhamento só em memória, mas a região segue protegida
      // nesta montagem.
      expect(result.current.isDeletePersistenceUnavailable).toBe(true)
      expect(result.current.uncertainDeletions).toHaveLength(1)
      await act(async () => {
        await expect(
          result.current.updateTopic(2, {
            descricao: 'Controle de Constitucionalidade Atualizado',
            ordem: 0,
            topicoPaiId: 1,
            status: 'Estudando',
          }),
        ).rejects.toThrow(/região de uma exclusão/)
      })

      // Edição incerta independente também expõe a indisponibilidade.
      await act(async () => {
        await expect(
          result.current.updateTopic(3, {
            descricao: 'Direito Administrativo Atualizado',
            ordem: 1,
            topicoPaiId: null,
            status: 'Estudando',
          }),
        ).rejects.toThrow()
      })
      expect(result.current.isEditPersistenceUnavailable).toBe(true)
      expect(result.current.uncertainEdits).toHaveLength(1)
    } finally {
      setItem.mockRestore()
    }
  })

  it('resultado exists de outra instância não libera registro novo do mesmo tópico sem nova consulta', async () => {
    seedDeletion(1, 'Direito Constitucional')

    const apiGet = apiGetArvore()
    const apiDelete = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const options = {
      concursoId: 10,
      disciplinaId: 2,
      topics: arvore,
      apiGet,
      apiDelete,
    }

    const first = renderHook(() => useContestTopicMutations(options))
    const second = renderHook(() => useContestTopicMutations(options))

    // As duas instâncias reconciliam o mesmo registro.
    await act(async () => {
      await expect(
        first.result.current.reconcileDelete(1),
      ).resolves.toMatchObject({ status: 'exists' })
      await expect(
        second.result.current.reconcileDelete(1),
      ).resolves.toMatchObject({ status: 'exists' })
    })

    // Uma libera; a outra vê a coleção sincronizada vazia.
    act(() => {
      first.result.current.releaseDeleteTracking(1)
    })
    expect(second.result.current.uncertainDeletions).toEqual([])

    // Surge uma nova exclusão incerta do mesmo tópico.
    await act(async () => {
      await expect(first.result.current.deleteTopic(arvore[0])).rejects.toThrow()
    })
    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(second.result.current.uncertainDeletions).toHaveLength(1)

    // O 'exists' e a verificação do registro anterior não valem
    // para o registro novo: sem resultado exibido, não verificado
    // e liberação recusada sem consulta nova.
    expect(second.result.current.deleteReconciliationResults).toEqual({})
    expect(second.result.current.unverifiedDeletionIds).toEqual([1])
    expect(() => second.result.current.releaseDeleteTracking(1)).toThrow(
      /Consulte novamente/,
    )
    expect(second.result.current.uncertainDeletions).toHaveLength(1)

    // Após consultar o registro novo, a liberação volta a valer.
    await act(async () => {
      await expect(
        second.result.current.reconcileDelete(1),
      ).resolves.toMatchObject({ status: 'exists' })
    })
    act(() => {
      second.result.current.releaseDeleteTracking(1)
    })
    expect(second.result.current.uncertainDeletions).toEqual([])
    expect(apiDelete).toHaveBeenCalledTimes(1)
  })

  it('recusa liberação com falha de sincronização ou não encontrado, preservando o estado global', async () => {
    seedDeletion(1, 'Direito Constitucional')

    let failListRefresh = false
    const apiGet = vi.fn(async (path) => {
      if (path === listPath) {
        if (failListRefresh) throw new TypeError('Failed to fetch')
        return arvore
      }
      return arvore.find(
        (candidate) => path === `${listPath}/${candidate.id}`,
      )
    })
    const apiPut = vi.fn(async (path, body) => {
      failListRefresh = true
      return { ...arvore[2], ...body }
    })

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
        apiPut,
      }),
    )

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toMatchObject({
        status: 'exists',
      })
    })

    // Mutação independente confirmada, mas a lista não atualizou.
    await act(async () => {
      await expect(
        result.current.updateTopic(3, {
          descricao: 'Direito Administrativo Atualizado',
          ordem: 1,
          topicoPaiId: null,
          status: 'Estudando',
        }),
      ).rejects.toThrow()
    })
    expect(result.current.state.status).toBe('sync-failed')

    expect(() => result.current.releaseDeleteTracking(1)).toThrow(
      /Atualize a lista/,
    )
    // Estado global e pendência preservados; sem beco sem saída:
    // atualizar a lista (reset) permite liberar com o 'exists'
    // já obtido.
    expect(result.current.state.status).toBe('sync-failed')
    expect(result.current.uncertainDeletions).toHaveLength(1)

    act(() => {
      result.current.reset()
    })
    act(() => {
      result.current.releaseDeleteTracking(1)
    })
    expect(result.current.uncertainDeletions).toEqual([])
  })

  it('recusa liberação com não encontrado pendente até atualizar a lista', async () => {
    seedDeletion(1, 'Direito Constitucional')

    const apiGet = apiGetArvore()
    const apiPut = vi
      .fn()
      .mockRejectedValue(new HttpError('Tópico não encontrado.', 404))

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
        apiPut,
      }),
    )

    await act(async () => {
      await expect(result.current.reconcileDelete(1)).resolves.toMatchObject({
        status: 'exists',
      })
    })
    await act(async () => {
      await expect(
        result.current.updateTopic(3, {
          descricao: 'Direito Administrativo Atualizado',
          ordem: 1,
          topicoPaiId: null,
          status: 'Estudando',
        }),
      ).rejects.toThrow()
    })
    expect(result.current.state.status).toBe('not-found')

    expect(() => result.current.releaseDeleteTracking(1)).toThrow(
      /Atualize a lista/,
    )
    expect(result.current.state.status).toBe('not-found')
    expect(result.current.uncertainDeletions).toHaveLength(1)

    act(() => {
      result.current.reset()
    })
    act(() => {
      result.current.releaseDeleteTracking(1)
    })
    expect(result.current.uncertainDeletions).toEqual([])
  })

  it('limpeza por 404 com gravação falhando expõe indisponibilidade e o registro permanece no storage', async () => {
    seedDeletion(1, 'Direito Constitucional')

    const apiGet = vi.fn(async (path) => {
      if (path === listPath) return arvore
      throw new HttpError('Tópico não encontrado.', 404)
    })

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        topics: arvore,
        apiGet,
      }),
    )

    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('QuotaExceededError')
      })

    try {
      await act(async () => {
        await expect(
          result.current.reconcileDelete(1),
        ).resolves.toMatchObject({ status: 'deleted' })
      })

      // Nesta tela o registro saiu, mas a remoção não foi
      // gravada: a indisponibilidade exposta sustenta o aviso
      // global de que a pendência pode reaparecer ao recarregar.
      expect(result.current.uncertainDeletions).toEqual([])
      expect(result.current.isDeletePersistenceUnavailable).toBe(true)
    } finally {
      setItem.mockRestore()
    }

    expect(readStoredDeletions()).toHaveLength(1)
  })
})
