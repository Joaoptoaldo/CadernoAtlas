import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useContestDiscoveries } from '../../../src/CadernoAtlas.Web/src/features/contest-discovery/useContestDiscoveries'

afterEach(() => vi.clearAllMocks())

const emptyResponse = {
  metadados: {
    fonte: 'Vagalix',
    urlFonte: 'https://www.vagalix.com.br/',
    licenca: 'CC BY 4.0',
    urlLicenca: 'https://creativecommons.org/licenses/by/4.0/',
    atribuicao: 'Dados de concursos disponibilizados pela Vagalix.',
    dataReferencia: '2026-12-10',
    atualizadoEm: '2026-12-10T10:00:00Z',
    totalInformado: 0,
  },
  pagina: 1,
  tamanhoPagina: 20,
  totalFiltrado: 0,
  totalPaginas: 0,
  concursos: [],
}

const responseComDuasPaginas = {
  ...emptyResponse,
  totalFiltrado: 21,
  totalPaginas: 2,
}

const initialFilters = {
  termo: '',
  uf: '',
  banca: '',
  escolaridade: '',
}

describe('useContestDiscoveries', () => {
  it('não consulta a API enquanto a seção não está ativa', async () => {
    const apiGet = vi.fn().mockResolvedValue(emptyResponse)
    const { rerender } = renderHook(
      ({ active }) => useContestDiscoveries({ active, apiGet }),
      { initialProps: { active: false } },
    )

    expect(apiGet).not.toHaveBeenCalled()

    rerender({ active: true })

    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1))
  })

  it('não consulta novamente ao sair da seção', async () => {
    const apiGet = vi.fn().mockResolvedValue(emptyResponse)
    const { rerender } = renderHook(
      ({ active }) => useContestDiscoveries({ active, apiGet }),
      { initialProps: { active: true } },
    )

    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1))

    rerender({ active: false })

    expect(apiGet).toHaveBeenCalledTimes(1)
  })

  it('aborta a consulta pendente ao desativar a seção', () => {
    let requestSignal
    const apiGet = vi.fn((_path, signal) => {
      requestSignal = signal
      return new Promise(() => {})
    })
    const { rerender } = renderHook(
      ({ active }) => useContestDiscoveries({ active, apiGet }),
      { initialProps: { active: true } },
    )

    expect(requestSignal).toBeInstanceOf(AbortSignal)
    rerender({ active: false })
    expect(requestSignal.aborted).toBe(true)
    expect(apiGet).toHaveBeenCalledTimes(1)
  })

  it('ignora AbortError representado por DOMException', async () => {
    const apiGet = vi.fn().mockRejectedValue(
      new DOMException('The operation was aborted.', 'AbortError'),
    )
    const { result } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1))
    await act(async () => {})

    expect(result.current.state.status).toBe('loading')
  })

  it('apresenta estado de carregamento enquanto a consulta está pendente', () => {
    const apiGet = vi.fn(() => new Promise(() => {}))
    const { result } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    expect(apiGet).toHaveBeenCalledTimes(1)
    expect(result.current.state.status).toBe('loading')
  })

  it('consulta a primeira página com o tamanho padrão', async () => {
    const apiGet = vi.fn().mockResolvedValue(emptyResponse)
    const { result } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    await waitFor(() => expect(result.current.state.status).toBe('success'))

    expect(apiGet).toHaveBeenCalledWith(
      '/api/concursos/descobertas?pagina=1&tamanhoPagina=20',
      expect.any(AbortSignal),
    )
  })

  it('aplica filtros combinados e volta para a primeira página', async () => {
    const apiGet = vi.fn().mockResolvedValue(responseComDuasPaginas)
    const { result } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    await waitFor(() => expect(result.current.state.status).toBe('success'))

    act(() => result.current.goToPage(2))

    await waitFor(() => expect(apiGet).toHaveBeenLastCalledWith(
      '/api/concursos/descobertas?pagina=2&tamanhoPagina=20',
      expect.any(AbortSignal),
    ))

    act(() => {
      result.current.updateFilter('termo', 'IBGE')
      result.current.updateFilter('uf', 'rs')
      result.current.updateFilter('banca', 'Cesgranrio')
      result.current.updateFilter('escolaridade', 'superior')
    })
    act(() => result.current.search())

    await waitFor(() => expect(apiGet).toHaveBeenLastCalledWith(
      '/api/concursos/descobertas?termo=IBGE&uf=RS&banca=Cesgranrio&escolaridade=superior&pagina=1&tamanhoPagina=20',
      expect.any(AbortSignal),
    ))
  })

  it('não envia filtros vazios ou só com espaços', async () => {
    const apiGet = vi.fn().mockResolvedValue(emptyResponse)
    const { result } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    await waitFor(() => expect(result.current.state.status).toBe('success'))

    act(() => {
      result.current.updateFilter('termo', '  IBGE  ')
      result.current.updateFilter('banca', '   ')
      result.current.updateFilter('uf', ' rs ')
    })
    act(() => result.current.search())

    await waitFor(() => expect(apiGet).toHaveBeenLastCalledWith(
      '/api/concursos/descobertas?termo=IBGE&uf=RS&pagina=1&tamanhoPagina=20',
      expect.any(AbortSignal),
    ))
  })

  it('navega para a página solicitada', async () => {
    const apiGet = vi.fn().mockResolvedValue(responseComDuasPaginas)
    const { result } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    await waitFor(() => expect(result.current.state.status).toBe('success'))

    act(() => result.current.goToPage(2))

    await waitFor(() => expect(apiGet).toHaveBeenLastCalledWith(
      '/api/concursos/descobertas?pagina=2&tamanhoPagina=20',
      expect.any(AbortSignal),
    ))
  })

  it('ignora páginas inválidas', async () => {
    const apiGet = vi.fn().mockResolvedValue(emptyResponse)
    const { result } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    await waitFor(() => expect(result.current.state.status).toBe('success'))

    act(() => {
      result.current.goToPage(0)
      result.current.goToPage(-1)
      result.current.goToPage(1.5)
      result.current.goToPage(2)
    })

    expect(apiGet).toHaveBeenCalledTimes(1)
  })

  it('ignora página acima do total de páginas', async () => {
    const responseComDuasPaginas = {
      ...emptyResponse,
      totalFiltrado: 21,
      totalPaginas: 2,
    }
    const apiGet = vi.fn().mockResolvedValue(responseComDuasPaginas)
    const { result } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    await waitFor(() => expect(result.current.state.status).toBe('success'))

    act(() => result.current.goToPage(3))
    expect(apiGet).toHaveBeenCalledTimes(1)

    act(() => result.current.goToPage(2))

    await waitFor(() => expect(apiGet).toHaveBeenLastCalledWith(
      '/api/concursos/descobertas?pagina=2&tamanhoPagina=20',
      expect.any(AbortSignal),
    ))
  })

  it('limpa os filtros e volta para a primeira página', async () => {
    const apiGet = vi.fn().mockResolvedValue(responseComDuasPaginas)
    const { result } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    await waitFor(() => expect(result.current.state.status).toBe('success'))

    act(() => {
      result.current.updateFilter('termo', 'IBGE')
      result.current.updateFilter('uf', 'rs')
    })
    act(() => result.current.search())

    await waitFor(() => expect(apiGet).toHaveBeenLastCalledWith(
      '/api/concursos/descobertas?termo=IBGE&uf=RS&pagina=1&tamanhoPagina=20',
      expect.any(AbortSignal),
    ))

    act(() => result.current.goToPage(2))

    await waitFor(() => expect(apiGet).toHaveBeenLastCalledWith(
      '/api/concursos/descobertas?termo=IBGE&uf=RS&pagina=2&tamanhoPagina=20',
      expect.any(AbortSignal),
    ))

    act(() => result.current.clearFilters())

    await waitFor(() => expect(apiGet).toHaveBeenLastCalledWith(
      '/api/concursos/descobertas?pagina=1&tamanhoPagina=20',
      expect.any(AbortSignal),
    ))
    expect(result.current.filters).toEqual(initialFilters)
  })

  it('identifica a indisponibilidade HTTP 503 separadamente', async () => {
    const apiGet = vi.fn().mockRejectedValue(new HttpError('Fonte indisponível', 503))
    const { result } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    await waitFor(() => expect(result.current.state.status).toBe('unavailable'))
    expect(result.current.state.error).toContain('indisponível')
  })

  it('trata erro HTTP diferente de 503 como erro genérico', async () => {
    const apiGet = vi.fn().mockRejectedValue(new HttpError('Erro interno', 500))
    const { result } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    await waitFor(() => expect(result.current.state.status).toBe('error'))
    expect(result.current.state.error).toBe('Erro interno')
  })

  it('trata falha de rede sem status HTTP como erro genérico', async () => {
    const apiGet = vi.fn().mockRejectedValue(new Error('Falha de rede'))
    const { result } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    await waitFor(() => expect(result.current.state.status).toBe('error'))
    expect(result.current.state.error).toBe('Falha de rede')
  })

  it('ignora a resposta de uma consulta anterior quando uma nova já foi iniciada', async () => {
    let resolveFirst
    const firstResponse = { ...emptyResponse, totalFiltrado: 99, totalPaginas: 5 }
    const apiGet = vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
      .mockResolvedValue(emptyResponse)
    const { result } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    expect(result.current.state.status).toBe('loading')

    act(() => result.current.updateFilter('termo', 'IBGE'))
    act(() => result.current.search())

    await waitFor(() => expect(result.current.state.status).toBe('success'))
    expect(result.current.state.data.totalFiltrado).toBe(0)

    act(() => resolveFirst(firstResponse))
    await act(async () => {})

    expect(result.current.state.status).toBe('success')
    expect(result.current.state.data.totalFiltrado).toBe(0)
  })

  it('aborta a consulta em andamento quando a seção é desmontada', () => {
    let requestSignal
    const apiGet = vi.fn((_path, signal) => {
      requestSignal = signal
      return new Promise(() => {})
    })
    const { unmount } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    expect(requestSignal).toBeInstanceOf(AbortSignal)
    unmount()
    expect(requestSignal.aborted).toBe(true)
  })

  it('permite tentar novamente após uma falha', async () => {
    const apiGet = vi.fn()
      .mockRejectedValueOnce(new HttpError('Fonte indisponível', 503))
      .mockResolvedValueOnce(emptyResponse)
    const { result } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    await waitFor(() => expect(result.current.state.status).toBe('unavailable'))
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.state.status).toBe('success'))
    expect(apiGet).toHaveBeenCalledTimes(2)
  })

  it('permite tentar novamente após um erro genérico', async () => {
    const apiGet = vi.fn()
      .mockRejectedValueOnce(new HttpError('Erro interno', 500))
      .mockResolvedValueOnce(emptyResponse)
    const { result } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    await waitFor(() => expect(result.current.state.status).toBe('error'))
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.state.status).toBe('success'))
    expect(apiGet).toHaveBeenCalledTimes(2)
  })

  it('mantém o estado de carregamento ao navegar e repetir uma consulta', async () => {
    const resolveRequests = []
    const apiGet = vi.fn(() => new Promise((resolve) => resolveRequests.push(resolve)))
    const { result } = renderHook(() => useContestDiscoveries({ active: true, apiGet }))

    expect(result.current.state.status).toBe('loading')
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1))

    await act(async () => resolveRequests[0](responseComDuasPaginas))
    await waitFor(() => expect(result.current.state.status).toBe('success'))

    act(() => result.current.goToPage(2))
    expect(result.current.state.status).toBe('loading')
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2))

    await act(async () => resolveRequests[1](emptyResponse))
    await waitFor(() => expect(result.current.state.status).toBe('success'))

    act(() => result.current.retry())
    expect(result.current.state.status).toBe('loading')
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(3))

    await act(async () => resolveRequests[2](emptyResponse))
    await waitFor(() => expect(result.current.state.status).toBe('success'))
  })
})
