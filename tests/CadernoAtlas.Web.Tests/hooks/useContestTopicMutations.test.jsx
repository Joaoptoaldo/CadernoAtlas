import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { MutationSyncError as SharedMutationSyncError } from '../../../src/CadernoAtlas.Web/src/features/shared/mutationOutcome'
import { useContestTopicMutations } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicMutations'
import { clearAllUncertainTopicDeletions } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainDeletions'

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
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  clearAllUncertainTopicDeletions()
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
      /reconcilie a operação anterior/i,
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
      /reconcilie a operação anterior/i,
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

    expect(result.current.state.status).toBe('uncertain')

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toEqual(updatedTopic)
    })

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
    const apiGet = vi.fn().mockResolvedValue(topicWithOldData)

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
      ).rejects.toThrow()
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state.status).toBe('uncertain')

    await expect(result.current.updateTopic(1, updateRequest)).rejects.toThrow(
      /reconcilie a operação anterior/i,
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

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiDelete,
      }),
    )

    await act(async () => {
      await expect(result.current.deleteTopic(topicos[0])).rejects.toThrow(
        'Failed to fetch',
      )
    })

    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(result.current.state).toMatchObject({
      status: 'uncertain',
      mode: 'delete',
      topicId: 1,
      topicDescricao: 'Direito Constitucional',
    })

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
      /este tópico possui uma exclusão não reconciliada/i,
    )

    expect(apiDelete).toHaveBeenCalledTimes(1)
  })

  it('reconcilia a exclusão incerta quando o tópico não existe mais', async () => {
    const apiDelete = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const apiGet = vi
      .fn()
      .mockRejectedValue(new HttpError('Tópico não encontrado.', 404))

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

    expect(result.current.state.status).toBe('uncertain')

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toEqual(topicos[0])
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
    const apiGet = vi.fn().mockResolvedValue(topicos[0])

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
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state.status).toBe('uncertain')
    expect(result.current.state.message).toMatch(/ainda existe/i)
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
      await expect(result.current.reconcile()).rejects.toThrow(
        'Falha ao consultar tópico',
      )
    })

    expect(result.current.state.status).toBe('uncertain')
    expect(result.current.state.reconciliationError).toBe(
      'Falha ao consultar tópico',
    )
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

    expect(result.current.state.status).toBe('uncertain')

    unmount()

    const apiGet = vi
      .fn()
      .mockRejectedValue(new HttpError('Tópico não encontrado.', 404))

    const secondRender = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
        apiDelete,
      }),
    )

    await waitFor(() => {
      expect(secondRender.result.current.state.status).toBe('uncertain')
    })

    expect(secondRender.result.current.state).toMatchObject({
      mode: 'delete',
      topicId: 1,
      topicDescricao: 'Direito Constitucional',
    })

    await act(async () => {
      await expect(
        secondRender.result.current.reconcile(),
      ).resolves.toMatchObject({ id: 1, disciplinaEditalId: 2 })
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

    const apiGet = vi
      .fn()
      .mockRejectedValue(new HttpError('Tópico não encontrado.', 404))

    const { result } = renderHook(() =>
      useContestTopicMutations({
        concursoId: 10,
        disciplinaId: 2,
        apiGet,
      }),
    )

    expect(result.current.state).toMatchObject({
      status: 'uncertain',
      mode: 'delete',
      topicId: 1,
      topicDescricao: 'Direito Constitucional',
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toMatchObject({
        id: 1,
        disciplinaEditalId: 2,
        descricao: 'Direito Constitucional',
        ordem: 0,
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

    expect(result.current.state).toMatchObject({
      status: 'uncertain',
      mode: 'delete',
      topicId: 1,
      topicDescricao: 'Direito Constitucional',
    })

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

    expect(result.current.state).toMatchObject({
      status: 'uncertain',
      mode: 'delete',
      topicId: 1,
      topicDescricao: 'Direito Constitucional',
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toMatchObject({
        id: 1,
        disciplinaEditalId: 2,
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

    expect(result.current.state).toMatchObject({
      status: 'uncertain',
      mode: 'delete',
      topicId: 1,
    })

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

    const apiGet = vi
      .fn()
      .mockRejectedValue(new HttpError('Tópico não encontrado.', 404))

    const { result } = renderHook(() =>
      freshHook({ concursoId: 10, disciplinaId: 2, apiGet }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('uncertain')
    })

    expect(result.current.state).toMatchObject({
      mode: 'delete',
      topicId: 1,
      topicDescricao: 'Direito Constitucional',
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toMatchObject({
        id: 1,
        disciplinaEditalId: 2,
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

    expect(result.current.state.status).toBe('uncertain')

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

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

  it('bloqueia uma nova operação enquanto há uma incerta pendente', async () => {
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
      /reconcilie a operação anterior/i,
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
