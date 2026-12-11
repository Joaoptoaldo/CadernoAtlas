import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiGet } from '../../apiClient'
import type { LoadState } from '../shared/loadState'
import type { ConcursoGerenciado } from './contestManagementTypes'

interface UseContestManagementOptions {
  active: boolean
  apiGet?: typeof apiGet
}

interface UseContestManagementReturn {
  state: LoadState<ConcursoGerenciado[]>
  retry: () => void
}

interface ContestManagementRequestResult {
  requestKey: object | null
  state: LoadState<ConcursoGerenciado[]>
}

const loadingState: LoadState<ConcursoGerenciado[]> = {
  status: 'loading',
  data: null,
  error: null,
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    error.name === 'AbortError'
  )
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'Não foi possível consultar os concursos. Tente novamente.'
}

export function useContestManagement({
  active,
  apiGet: request = apiGet,
}: UseContestManagementOptions): UseContestManagementReturn {
  const [reloadToken, setReloadToken] = useState(0)

  const requestKey = useMemo(
    () => ({ active, reloadToken, request }),
    [active, reloadToken, request],
  )

  const [requestResult, setRequestResult] =
    useState<ContestManagementRequestResult>({
      requestKey: null,
      state: loadingState,
    })

  const state: LoadState<ConcursoGerenciado[]> =
    requestResult.requestKey === requestKey
      ? requestResult.state
      : {
          status: 'loading',
          data: requestResult.state.data,
          error: null,
        }

  useEffect(() => {
    if (!active) return undefined

    const controller = new AbortController()
    let ignore = false

    request<ConcursoGerenciado[]>('/api/concursos', controller.signal)
      .then((concursos) => {
        if (ignore || controller.signal.aborted) return

        if (!Array.isArray(concursos)) {
          throw new Error(
            'A API retornou uma lista inválida de concursos.',
          )
        }

        setRequestResult({
          requestKey,
          state: {
            status: 'success',
            data: concursos,
            error: null,
          },
        })
      })
      .catch((error: unknown) => {
        if (ignore || controller.signal.aborted || isAbortError(error)) {
          return
        }

        setRequestResult((previous) => ({
          requestKey,
          state: {
            status: 'error',
            data: previous.state.data,
            error: getErrorMessage(error),
          },
        }))
      })

    return () => {
      ignore = true
      controller.abort()
    }
  }, [active, request, requestKey])

  const retry = useCallback(() => {
    setReloadToken((previous) => previous + 1)
  }, [])

  return {
    state,
    retry,
  }
}