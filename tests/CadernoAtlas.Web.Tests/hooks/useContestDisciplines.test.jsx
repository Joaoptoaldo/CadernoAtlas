import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useContestDisciplines } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplines'

afterEach(() => vi.clearAllMocks())

const disciplinas = [
  { id: 1, concursoId: 10, nome: 'Direito Constitucional', ordem: 0 },
  { id: 2, concursoId: 10, nome: 'Língua Portuguesa', ordem: 1 },
  { id: 3, concursoId: 10, nome: 'Raciocínio Lógico', ordem: 2 },
]

describe('useContestDisciplines', () => {
  it('não consulta a API sem um concurso selecionado', () => {
    const apiGet = vi.fn()

    const { result } = renderHook(() =>
      useContestDisciplines({ concursoId: null, active: true, apiGet }),
    )

    expect(apiGet).not.toHaveBeenCalled()
    expect(result.current.state.status).toBe('loading')
    expect(result.current.state.data).toBeNull()
  })

  it('não consulta a API enquanto a visão está inativa', () => {
    const apiGet = vi.fn()

    renderHook(() =>
      useContestDisciplines({ concursoId: 10, active: false, apiGet }),
    )

    expect(apiGet).not.toHaveBeenCalled()
  })

  it('consulta as disciplinas do concurso selecionado', async () => {
    const apiGet = vi.fn().mockResolvedValue(disciplinas)

    const { result } = renderHook(() =>
      useContestDisciplines({ concursoId: 10, active: true, apiGet }),
    )

    expect(result.current.state.status).toBe('loading')

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(apiGet).toHaveBeenCalledWith(
      '/api/concursos/10/disciplinas',
      expect.any(AbortSignal),
    )

    expect(result.current.state.data).toEqual(disciplinas)
  })

  it('apresenta lista vazia quando o concurso não tem disciplinas', async () => {
    const apiGet = vi.fn().mockResolvedValue([])

    const { result } = renderHook(() =>
      useContestDisciplines({ concursoId: 10, active: true, apiGet }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(result.current.state.data).toEqual([])
  })

  it('apresenta erro quando a consulta falha', async () => {
    const apiGet = vi.fn().mockRejectedValue(new Error('Falha de rede'))

    const { result } = renderHook(() =>
      useContestDisciplines({ concursoId: 10, active: true, apiGet }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('error')
    })

    expect(result.current.state.error).toBe('Falha de rede')
  })

  it('trata o concurso inexistente como erro, não como lista vazia', async () => {
    const apiGet = vi
      .fn()
      .mockRejectedValue(new HttpError('Concurso não encontrado.', 404))

    const { result } = renderHook(() =>
      useContestDisciplines({ concursoId: 99, active: true, apiGet }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('error')
    })

    expect(result.current.state.error).toBe(
      'O concurso selecionado não foi encontrado. Verifique a lista de concursos e tente novamente.',
    )
    expect(result.current.state.data).toBeNull()
  })

  it('permite repetir a consulta depois de uma falha', async () => {
    const apiGet = vi
      .fn()
      .mockRejectedValueOnce(new Error('Falha de rede'))
      .mockResolvedValueOnce(disciplinas)

    const { result } = renderHook(() =>
      useContestDisciplines({ concursoId: 10, active: true, apiGet }),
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
    expect(result.current.state.data).toEqual(disciplinas)
  })

  it('preserva os dados anteriores durante uma nova consulta do mesmo concurso', async () => {
    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas)
      .mockRejectedValueOnce(new Error('Falha ao atualizar'))

    const { result } = renderHook(() =>
      useContestDisciplines({ concursoId: 10, active: true, apiGet }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    act(() => result.current.retry())

    expect(result.current.state.status).toBe('loading')
    expect(result.current.state.data).toEqual(disciplinas)

    await waitFor(() => {
      expect(result.current.state.status).toBe('error')
    })

    expect(result.current.state.data).toEqual(disciplinas)
  })

  it('rejeita uma resposta que não seja uma lista', async () => {
    const apiGet = vi.fn().mockResolvedValue(null)

    const { result } = renderHook(() =>
      useContestDisciplines({ concursoId: 10, active: true, apiGet }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('error')
    })

    expect(result.current.state.error).toBe(
      'A API retornou uma lista inválida de disciplinas.',
    )
  })

  it('não exibe as disciplinas de outro concurso ao trocar de concurso', async () => {
    const outrasDisciplinas = [
      { id: 4, concursoId: 20, nome: 'Direito Administrativo', ordem: 0 },
    ]

    const apiGet = vi
      .fn()
      .mockResolvedValueOnce(disciplinas)
      .mockResolvedValueOnce(outrasDisciplinas)

    const { result, rerender } = renderHook(
      ({ concursoId }) =>
        useContestDisciplines({ concursoId, active: true, apiGet }),
      { initialProps: { concursoId: 10 } },
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(result.current.state.data).toEqual(disciplinas)

    rerender({ concursoId: 20 })

    expect(result.current.state.status).toBe('loading')
    expect(result.current.state.data).toBeNull()

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(apiGet).toHaveBeenCalledWith(
      '/api/concursos/20/disciplinas',
      expect.any(AbortSignal),
    )
    expect(result.current.state.data).toEqual(outrasDisciplinas)
  })

  it('aborta a consulta ao trocar de concurso', () => {
    let firstSignal

    const apiGet = vi.fn((_path, signal) => {
      if (!firstSignal) firstSignal = signal
      return new Promise(() => {})
    })

    const { rerender } = renderHook(
      ({ concursoId }) =>
        useContestDisciplines({ concursoId, active: true, apiGet }),
      { initialProps: { concursoId: 10 } },
    )

    expect(firstSignal).toBeInstanceOf(AbortSignal)
    expect(firstSignal.aborted).toBe(false)

    rerender({ concursoId: 20 })

    expect(firstSignal.aborted).toBe(true)
  })

  it('aborta a consulta quando o hook é desmontado', () => {
    let requestSignal

    const apiGet = vi.fn((_path, signal) => {
      requestSignal = signal
      return new Promise(() => {})
    })

    const { unmount } = renderHook(() =>
      useContestDisciplines({ concursoId: 10, active: true, apiGet }),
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
      useContestDisciplines({ concursoId: 10, active: true, apiGet }),
    )

    expect(result.current.state.status).toBe('loading')

    act(() => result.current.retry())

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(result.current.state.data).toEqual([])

    await act(async () => {
      resolveFirstRequest(disciplinas)
    })

    expect(result.current.state.status).toBe('success')
    expect(result.current.state.data).toEqual([])
  })
})
