import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { apiGet, isHttpError } from '../../apiClient'
import type {
  ContestDiscoveryFilters,
  ContestDiscoveryLoadState,
  ConcursosDescobertosResponse,
} from './contestDiscoveryTypes'
import {
  contestDiscoveryPageSize,
  initialContestDiscoveryFilters,
} from './contestDiscoveryTypes'

interface ContestDiscoveryQuery {
  filters: ContestDiscoveryFilters
  pagina: number
}

interface UseContestDiscoveriesOptions {
  active: boolean
  apiGet?: typeof apiGet
}

interface UseContestDiscoveriesReturn {
  filters: ContestDiscoveryFilters
  state: ContestDiscoveryLoadState
  updateFilter: (field: keyof ContestDiscoveryFilters, value: string) => void
  search: () => void
  clearFilters: () => void
  goToPage: (page: number) => void
  retry: () => void
}

interface ContestDiscoveryRequestResult {
  requestKey: object | null
  state: ContestDiscoveryLoadState
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    error.name === 'AbortError'
  )
}

function buildDiscoveryQuery(query: ContestDiscoveryQuery): string {
  const params = new URLSearchParams()
  const { filters } = query

  if (filters.termo.trim()) params.set('termo', filters.termo.trim())
  if (filters.uf.trim()) params.set('uf', filters.uf.trim().toUpperCase())
  if (filters.banca.trim()) params.set('banca', filters.banca.trim())
  if (filters.escolaridade) params.set('escolaridade', filters.escolaridade)

  params.set('pagina', String(query.pagina))
  params.set('tamanhoPagina', String(contestDiscoveryPageSize))

  return params.toString()
}

export function useContestDiscoveries({
  active,
  apiGet: request = apiGet,
}: UseContestDiscoveriesOptions): UseContestDiscoveriesReturn {
  const [filters, setFilters] = useState<ContestDiscoveryFilters>({
    ...initialContestDiscoveryFilters,
  })
  const [query, setQuery] = useState<ContestDiscoveryQuery>({
    filters: { ...initialContestDiscoveryFilters },
    pagina: 1,
  })
  const [reloadToken, setReloadToken] = useState(0)
  const [requestResult, setRequestResult] = useState<ContestDiscoveryRequestResult>({
    requestKey: null,
    state: { status: 'idle', data: null, error: null },
  })
  const requestIdRef = useRef(0)
  const requestKey = useMemo(
    () => ({ active, query, reloadToken, request }),
    [active, query, reloadToken, request],
  )
  const state = active && requestResult.requestKey !== requestKey
    ? { status: 'loading', data: null, error: null } satisfies ContestDiscoveryLoadState
    : requestResult.state

  const updateFilter = useCallback((field: keyof ContestDiscoveryFilters, value: string) => {
    setFilters((previous) => ({ ...previous, [field]: value }))
  }, [])

  const search = useCallback(() => {
    setQuery({
      filters: { ...filters },
      pagina: 1,
    })
  }, [filters])

  const clearFilters = useCallback(() => {
    const clearedFilters = { ...initialContestDiscoveryFilters }
    setFilters(clearedFilters)
    setQuery({ filters: clearedFilters, pagina: 1 })
  }, [])

  const totalPaginas = state.status === 'success' ? state.data.totalPaginas : null

  const goToPage = useCallback((page: number) => {
    if (!Number.isInteger(page) || page < 1) return
    if (totalPaginas !== null && page > totalPaginas) return
    setQuery((previous) => ({ ...previous, pagina: page }))
  }, [totalPaginas])

  const retry = useCallback(() => {
    setReloadToken((previous) => previous + 1)
  }, [])

  useEffect(() => {
    if (!active) return undefined

    const controller = new AbortController()
    const requestId = ++requestIdRef.current
    const queryString = buildDiscoveryQuery(query)

    request<ConcursosDescobertosResponse>(
      `/api/concursos/descobertas?${queryString}`,
      controller.signal,
    )
      .then((data) => {
        if (controller.signal.aborted || requestId !== requestIdRef.current) return
        setRequestResult({
          requestKey,
          state: { status: 'success', data, error: null },
        })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbortError(error) || requestId !== requestIdRef.current) return

        if (isHttpError(error) && error.status === 503) {
          setRequestResult({
            requestKey,
            state: {
              status: 'unavailable',
              data: null,
              error: 'A fonte externa de concursos está indisponível ou desabilitada no momento. Seus concursos cadastrados continuam disponíveis normalmente.',
            },
          })
          return
        }

        setRequestResult({
          requestKey,
          state: {
            status: 'error',
            data: null,
            error: error instanceof Error && error.message
              ? error.message
              : 'Não foi possível consultar as descobertas de concursos. Tente novamente.',
          },
        })
      })

    return () => controller.abort()
  }, [active, query, reloadToken, request, requestKey])

  return {
    filters,
    state,
    updateFilter,
    search,
    clearFilters,
    goToPage,
    retry,
  }
}
