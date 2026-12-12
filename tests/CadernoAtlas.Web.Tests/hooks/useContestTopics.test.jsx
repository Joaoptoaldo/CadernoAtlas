import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useContestTopics } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopics'

afterEach(() => vi.clearAllMocks())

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
]

describe('useContestTopics', () => {
  it('não consulta a API sem um concurso selecionado', () => {
    const apiGet = vi.fn()

    const { result } = renderHook(() =>
      useContestTopics({
        concursoId: null,
        disciplinaId: 2,
        active: true,
        apiGet,
      }),
    )

    expect(apiGet).not.toHaveBeenCalled()
    expect(result.current.state.status).toBe('loading')
    expect(result.current.state.data).toBeNull()
  })

  it('não consulta a API sem uma disciplina selecionada', () => {
    const apiGet = vi.fn()

    const { result } = renderHook(() =>
      useContestTopics({
        concursoId: 10,
        disciplinaId: null,
        active: true,
        apiGet,
      }),
    )

    expect(apiGet).not.toHaveBeenCalled()
    expect(result.current.state.status).toBe('loading')
    expect(result.current.state.data).toBeNull()
  })

  it('não consulta a API enquanto a visão está inativa', () => {
    const apiGet = vi.fn()

    renderHook(() =>
      useContestTopics({
        concursoId: 10,
        disciplinaId: 2,
        active: false,
        apiGet,
      }),
    )

    expect(apiGet).not.toHaveBeenCalled()
  })

  it('consulta os tópicos da disciplina do concurso selecionado', async () => {
    const apiGet = vi.fn().mockResolvedValue(topicos)

    const { result } = renderHook(() =>
      useContestTopics({
        concursoId: 10,
        disciplinaId: 2,
        active: true,
        apiGet,
      }),
    )

    expect(result.current.state.status).toBe('loading')

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(apiGet).toHaveBeenCalledWith(
      '/api/concursos/10/disciplinas/2/topicos',
      expect.any(AbortSignal),
    )

    expect(result.current.state.data).toEqual(topicos)
  })

  it('apresenta lista vazia quando a disciplina não tem tópicos', async () => {
    const apiGet = vi.fn().mockResolvedValue([])

    const { result } = renderHook(() =>
      useContestTopics({
        concursoId: 10,
        disciplinaId: 2,
        active: true,
        apiGet,
      }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(result.current.state.data).toEqual([])
  })

  it('apresenta erro quando a consulta falha', async () => {
    const apiGet = vi.fn().mockRejectedValue(new Error('Falha de rede'))

    const { result } = renderHook(() =>
      useContestTopics({
        concursoId: 10,
        disciplinaId: 2,
        active: true,
        apiGet,
      }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('error')
    })

    expect(result.current.state.error).toBe('Falha de rede')
  })

  it('trata a disciplina inexistente como erro, não como lista vazia', async () => {
    const apiGet = vi
      .fn()
      .mockRejectedValue(new HttpError('Disciplina não encontrada.', 404))

    const { result } = renderHook(() =>
      useContestTopics({
        concursoId: 10,
        disciplinaId: 99,
        active: true,
        apiGet,
      }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('error')
    })

    expect(result.current.state.error).toBe(
      'A disciplina selecionada não foi encontrada. Verifique a lista de disciplinas e tente novamente.',
    )
    expect(result.current.state.data).toBeNull()
  })

  it('permite repetir a consulta depois de uma falha', async () => {
    const apiGet = vi
      .fn()
      .mockRejectedValueOnce(new Error('Falha de rede'))
      .mockResolvedValueOnce(topicos)

    const { result } = renderHook(() =>
      useContestTopics({
        concursoId: 10,
        disciplinaId: 2,
        active: true,
        apiGet,
      }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('error')
    })

    act(() => result.current.retry())

    expect(result.current.state.status).toBe('loading')

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(apiGet).toHaveBeenCalledTimes(2)
    expect(result.current.state.data).toEqual(topicos)
  })

  it('preserva os dados anteriores durante uma nova consulta da mesma disciplina', async () => {
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(topicos)
      .mockRejectedValueOnce(new Error('Falha ao atualizar'))

    const { result } = renderHook(() =>
      useContestTopics({
        concursoId: 10,
        disciplinaId: 2,
        active: true,
        apiGet,
      }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    act(() => result.current.retry())

    expect(result.current.state.status).toBe('loading')
    expect(result.current.state.data).toEqual(topicos)

    await waitFor(() => {
      expect(result.current.state.status).toBe('error')
    })

    expect(result.current.state.data).toEqual(topicos)
  })

  it('rejeita uma resposta que não seja uma lista', async () => {
    const apiGet = vi.fn().mockResolvedValue(null)

    const { result } = renderHook(() =>
      useContestTopics({
        concursoId: 10,
        disciplinaId: 2,
        active: true,
        apiGet,
      }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('error')
    })

    expect(result.current.state.error).toBe(
      'A API retornou uma lista inválida de tópicos.',
    )
  })

  it('não exibe os tópicos de outra disciplina ao trocar de disciplina', async () => {
    const outrosTopicos = [
      {
        id: 7,
        disciplinaEditalId: 3,
        topicoPaiId: null,
        descricao: 'Atos administrativos',
        ordem: 0,
        status: 'Pendente',
      },
    ]

    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(topicos)
      .mockResolvedValueOnce(outrosTopicos)

    const { result, rerender } = renderHook(
      ({ disciplinaId }) =>
        useContestTopics({
          concursoId: 10,
          disciplinaId,
          active: true,
          apiGet,
        }),
      { initialProps: { disciplinaId: 2 } },
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(result.current.state.data).toEqual(topicos)

    rerender({ disciplinaId: 3 })

    expect(result.current.state.status).toBe('loading')
    expect(result.current.state.data).toBeNull()

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(apiGet).toHaveBeenCalledWith(
      '/api/concursos/10/disciplinas/3/topicos',
      expect.any(AbortSignal),
    )
    expect(result.current.state.data).toEqual(outrosTopicos)
  })

  it('não exibe os tópicos de outro concurso ao trocar de concurso', async () => {
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(topicos)
      .mockResolvedValueOnce([])

    const { result, rerender } = renderHook(
      ({ concursoId }) =>
        useContestTopics({
          concursoId,
          disciplinaId: 2,
          active: true,
          apiGet,
        }),
      { initialProps: { concursoId: 10 } },
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(result.current.state.data).toEqual(topicos)

    rerender({ concursoId: 20 })

    expect(result.current.state.status).toBe('loading')
    expect(result.current.state.data).toBeNull()

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(apiGet).toHaveBeenCalledWith(
      '/api/concursos/20/disciplinas/2/topicos',
      expect.any(AbortSignal),
    )
    expect(result.current.state.data).toEqual([])
  })

  it('aborta a consulta ao trocar de disciplina', () => {
    let firstSignal

    const apiGet = vi.fn((_path, signal) => {
      if (!firstSignal) firstSignal = signal
      return new Promise(() => {})
    })

    const { rerender } = renderHook(
      ({ disciplinaId }) =>
        useContestTopics({
          concursoId: 10,
          disciplinaId,
          active: true,
          apiGet,
        }),
      { initialProps: { disciplinaId: 2 } },
    )

    expect(firstSignal).toBeInstanceOf(AbortSignal)
    expect(firstSignal.aborted).toBe(false)

    rerender({ disciplinaId: 3 })

    expect(firstSignal.aborted).toBe(true)
  })

  it('aborta a consulta quando o hook é desmontado', () => {
    let requestSignal

    const apiGet = vi.fn((_path, signal) => {
      requestSignal = signal
      return new Promise(() => {})
    })

    const { unmount } = renderHook(() =>
      useContestTopics({
        concursoId: 10,
        disciplinaId: 2,
        active: true,
        apiGet,
      }),
    )

    expect(requestSignal).toBeInstanceOf(AbortSignal)

    unmount()

    expect(requestSignal.aborted).toBe(true)
  })

  it('ignora a resposta de uma consulta anterior após uma nova tentativa', async () => {
    let resolveFirstRequest

    const apiGet = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirstRequest = resolve
          }),
      )
      .mockResolvedValueOnce([])

    const { result } = renderHook(() =>
      useContestTopics({
        concursoId: 10,
        disciplinaId: 2,
        active: true,
        apiGet,
      }),
    )

    expect(result.current.state.status).toBe('loading')

    act(() => result.current.retry())

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(result.current.state.data).toEqual([])

    await act(async () => {
      resolveFirstRequest(topicos)
    })

    expect(result.current.state.status).toBe('success')
    expect(result.current.state.data).toEqual([])
  })
})
