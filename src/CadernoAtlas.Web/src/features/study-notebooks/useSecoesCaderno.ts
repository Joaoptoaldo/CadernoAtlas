import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiGet } from '../../apiClient'
import type { LoadState } from '../shared/loadState'
import type { SecaoCaderno } from './cadernoTypes'

interface Options {
  active: boolean
  cadernoId: number
  apiGet?: typeof apiGet
}

interface Result {
  requestKey: object | null
  cadernoId: number | null
  state: LoadState<SecaoCaderno[]>
}

const loadingState: LoadState<SecaoCaderno[]> = {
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

export function useSecoesCaderno({
  active,
  cadernoId,
  apiGet: request = apiGet,
}: Options): { state: LoadState<SecaoCaderno[]>; retry: () => void } {
  const [reloadToken, setReloadToken] = useState(0)
  const enabled = active && cadernoId > 0

  const requestKey = useMemo(
    () => ({ enabled, reloadToken, request, cadernoId }),
    [enabled, reloadToken, request, cadernoId],
  )

  const [requestResult, setRequestResult] = useState<Result>({
    requestKey: null,
    cadernoId: null,
    state: loadingState,
  })

  // Enquanto uma nova consulta está pendente, os dados anteriores só
  // continuam visíveis quando pertencem ao mesmo contexto (mesmos
  // identificadores): retry, refresh e voltar/reabrir atualizam sobre
  // a lista visível. Ao trocar de contexto, nenhum dado anterior pode
  // aparecer como se fosse do contexto atual.
  const isSameContext =
    requestResult.cadernoId === cadernoId

  const state: LoadState<SecaoCaderno[]> =
    requestResult.requestKey === requestKey
      ? requestResult.state
      : {
          status: 'loading',
          data: isSameContext ? requestResult.state.data : null,
          error: null,
        }

  useEffect(() => {
    if (!enabled) return undefined

    const controller = new AbortController()
    let ignore = false

    request<SecaoCaderno[]>(`/api/cadernos/${cadernoId}/secoes`, controller.signal)
      .then((data) => {
        if (ignore || controller.signal.aborted) return
        if (!Array.isArray(data)) {
          throw new Error('A API retornou uma lista inválida de seções do caderno.')
        }

        setRequestResult({
          requestKey,
          cadernoId,
          state: { status: 'success', data, error: null },
        })
      })
      .catch((error: unknown) => {
        if (ignore || controller.signal.aborted || isAbortError(error)) {
          return
        }

        setRequestResult((previous) => ({
          requestKey,
          cadernoId,
          state: {
            status: 'error',
            data:
              previous.cadernoId === cadernoId
                ? previous.state.data
                : null,
            error:
              error instanceof Error && error.message
                ? error.message
                : 'Não foi possível consultar as seções do caderno. Tente novamente.',
          },
        }))
      })

    return () => {
      ignore = true
      controller.abort()
    }
  }, [enabled, request, requestKey, cadernoId])

  const retry = useCallback(() => {
    setReloadToken((previous) => previous + 1)
  }, [])

  return { state, retry }
}
