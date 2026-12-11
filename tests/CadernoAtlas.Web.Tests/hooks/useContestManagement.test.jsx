import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useContestManagement } from '../../../src/CadernoAtlas.Web/src/features/contest-management/useContestManagement'

afterEach(() => vi.clearAllMocks())

const concursos = [
  {
    id: 1,
    nome: 'Concurso cadastrado manualmente',
    orgao: 'Prefeitura Municipal',
    banca: null,
    numeroEdital: null,
    dataPublicacao: null,
    dataProva: null,
    criadoEm: '2026-12-11T12:00:00Z',
    origensExternas: [],
  },
  {
    id: 2,
    nome: 'Concurso importado',
    orgao: 'Câmara Municipal',
    banca: 'Banca Exemplo',
    numeroEdital: '01/2027',
    dataPublicacao: '2026-12-01',
    dataProva: '2027-03-15',
    criadoEm: '2026-12-11T12:00:00Z',
    origensExternas: [
      {
        codigoFonte: 'vagalix',
        identificadorExterno: 'camara-2027',
        nomeFonte: 'Vagalix',
        urlFonte: 'https://exemplo.com',
        urlOrigem: null,
        urlEditalOuPaginaOficial: null,
        licenca: 'CC BY 4.0',
        urlLicenca: null,
        atribuicao: 'Dados disponibilizados pela fonte.',
        dataReferenciaCatalogo: '2026-12-10',
        catalogoAtualizadoEm: null,
        importadoEmUtc: '2026-12-11T12:00:00Z',
      },
    ],
  },
]

describe('useContestManagement', () => {
  it('não consulta a API enquanto a seção está inativa', () => {
    const apiGet = vi.fn()

    renderHook(() =>
      useContestManagement({ active: false, apiGet }),
    )

    expect(apiGet).not.toHaveBeenCalled()
  })

  it('consulta os concursos ao ativar a seção', async () => {
    const apiGet = vi.fn().mockResolvedValue(concursos)

    const { result } = renderHook(() =>
      useContestManagement({ active: true, apiGet }),
    )

    expect(result.current.state.status).toBe('loading')

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(apiGet).toHaveBeenCalledWith(
      '/api/concursos',
      expect.any(AbortSignal),
    )

    expect(result.current.state.data).toEqual(concursos)
  })

  it('aborta a consulta quando a seção é desativada', () => {
    let requestSignal

    const apiGet = vi.fn((_path, signal) => {
      requestSignal = signal
      return new Promise(() => {})
    })

    const { rerender } = renderHook(
      ({ active }) => useContestManagement({ active, apiGet }),
      { initialProps: { active: true } },
    )

    expect(requestSignal).toBeInstanceOf(AbortSignal)
    expect(requestSignal.aborted).toBe(false)

    rerender({ active: false })

    expect(requestSignal.aborted).toBe(true)
  })

  it('aborta a consulta quando o hook é desmontado', () => {
    let requestSignal

    const apiGet = vi.fn((_path, signal) => {
      requestSignal = signal
      return new Promise(() => {})
    })

    const { unmount } = renderHook(() =>
      useContestManagement({ active: true, apiGet }),
    )

    expect(requestSignal).toBeInstanceOf(AbortSignal)

    unmount()

    expect(requestSignal.aborted).toBe(true)
  })

  it('apresenta erro quando a consulta falha', async () => {
    const apiGet = vi.fn().mockRejectedValue(
      new Error('Falha de rede'),
    )

    const { result } = renderHook(() =>
      useContestManagement({ active: true, apiGet }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('error')
    })

    expect(result.current.state.error).toBe('Falha de rede')
  })

  it('permite repetir a consulta depois de uma falha', async () => {
    const apiGet = vi.fn()
      .mockRejectedValueOnce(new Error('Falha de rede'))
      .mockResolvedValueOnce(concursos)

    const { result } = renderHook(() =>
      useContestManagement({ active: true, apiGet }),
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
    expect(result.current.state.data).toEqual(concursos)
  })

  it('preserva os dados anteriores durante uma nova consulta', async () => {
    const apiGet = vi.fn()
      .mockResolvedValueOnce(concursos)
      .mockRejectedValueOnce(new Error('Falha ao atualizar'))

    const { result } = renderHook(() =>
      useContestManagement({ active: true, apiGet }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    act(() => result.current.retry())

    expect(result.current.state.status).toBe('loading')
    expect(result.current.state.data).toEqual(concursos)

    await waitFor(() => {
      expect(result.current.state.status).toBe('error')
    })

    expect(result.current.state.data).toEqual(concursos)
  })

  it('rejeita uma resposta que não seja uma lista', async () => {
    const apiGet = vi.fn().mockResolvedValue(null)

    const { result } = renderHook(() =>
      useContestManagement({ active: true, apiGet }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('error')
    })

    expect(result.current.state.error).toBe(
      'A API retornou uma lista inválida de concursos.',
    )
  })

  it('ignora a resposta de uma consulta anterior após uma nova tentativa', async () => {
    let resolveFirstRequest

    const apiGet = vi.fn()
      .mockImplementationOnce(
        () => new Promise((resolve) => {
          resolveFirstRequest = resolve
        }),
      )
      .mockResolvedValueOnce([])

    const { result } = renderHook(() =>
      useContestManagement({ active: true, apiGet }),
    )

    expect(result.current.state.status).toBe('loading')

    act(() => result.current.retry())

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(result.current.state.data).toEqual([])

    await act(async () => {
      resolveFirstRequest(concursos)
    })

    expect(result.current.state.status).toBe('success')
    expect(result.current.state.data).toEqual([])
  })
})