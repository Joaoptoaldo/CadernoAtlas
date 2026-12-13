import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiGet } from '../../apiClient'
import type { LoadState } from '../shared/loadState'
import type { Caderno } from './cadernoTypes'

interface UseCadernosOptions {
  active: boolean
  apiGet?: typeof apiGet
}

interface UseCadernosReturn {
  state: LoadState<Caderno[]>
  retry: () => void
}

interface CadernosRequestResult {
  requestKey: object | null
  state: LoadState<Caderno[]>
}

const loadingState: LoadState<Caderno[]> = {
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
    : 'Não foi possível consultar os cadernos de estudo. Tente novamente.'
}

export function useCadernos({
  active,
  apiGet: request = apiGet,
}: UseCadernosOptions): UseCadernosReturn {
  const [reloadToken, setReloadToken] = useState(0)

  const requestKey = useMemo(
    () => ({ active, reloadToken, request }),
    [active, reloadToken, request],
  )

  const [requestResult, setRequestResult] =
    useState<CadernosRequestResult>({
      requestKey: null,
      state: loadingState,
    })

  const state: LoadState<Caderno[]> =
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

    request<Caderno[]>('/api/cadernos', controller.signal)
      .then((cadernos) => {
        if (ignore || controller.signal.aborted) return

        if (!Array.isArray(cadernos)) {
          throw new Error(
            'A API retornou uma lista inválida de cadernos de estudo.',
          )
        }

        setRequestResult({
          requestKey,
          state: {
            status: 'success',
            data: cadernos,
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
