import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiGet } from '../../apiClient'
import type { LoadState } from '../shared/loadState'
import type { AnotacaoCaderno } from './cadernoTypes'

interface Options {
  active: boolean
  cadernoId: number
  secaoId: number | null
  anotacaoId: number | null
  apiGet?: typeof apiGet
}

interface Result {
  requestKey: object | null
  cadernoId: number | null
  secaoId: number | null
  anotacaoId: number | null
  state: LoadState<AnotacaoCaderno>
}

const loadingState: LoadState<AnotacaoCaderno> = {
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

export function useAnotacaoDetalhe({
  active,
  cadernoId,
  secaoId,
  anotacaoId,
  apiGet: request = apiGet,
}: Options): { state: LoadState<AnotacaoCaderno>; retry: () => void } {
  const [reloadToken, setReloadToken] = useState(0)
  const enabled = active && cadernoId > 0 && secaoId !== null && secaoId > 0 && anotacaoId !== null && anotacaoId > 0

  const requestKey = useMemo(
    () => ({ enabled, reloadToken, request, cadernoId, secaoId, anotacaoId }),
    [enabled, reloadToken, request, cadernoId, secaoId, anotacaoId],
  )

  const [requestResult, setRequestResult] = useState<Result>({
    requestKey: null,
    cadernoId: null,
    secaoId: null,
    anotacaoId: null,
    state: loadingState,
  })

  // Enquanto uma nova consulta está pendente, os dados anteriores só
  // continuam visíveis quando pertencem ao mesmo contexto (mesmos
  // identificadores): retry, refresh e voltar/reabrir atualizam sobre
  // a lista visível. Ao trocar de contexto, nenhum dado anterior pode
  // aparecer como se fosse do contexto atual.
  const isSameContext =
    requestResult.cadernoId === cadernoId &&
    requestResult.secaoId === secaoId &&
    requestResult.anotacaoId === anotacaoId

  const state: LoadState<AnotacaoCaderno> =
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

    request<AnotacaoCaderno>(`/api/cadernos/${cadernoId}/secoes/${secaoId}/anotacoes/${anotacaoId}`, controller.signal)
      .then((data) => {
        if (ignore || controller.signal.aborted) return
        if (
          data.id !== anotacaoId ||
          data.cadernoId !== cadernoId ||
          data.secaoCadernoId !== secaoId
        ) {
          throw new Error(
            'A API retornou uma anotação diferente da solicitada.',
          )
        }

        setRequestResult({
          requestKey,
          cadernoId,
          secaoId,
          anotacaoId,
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
          secaoId,
          anotacaoId,
          state: {
            status: 'error',
            data:
              previous.cadernoId === cadernoId &&
              previous.secaoId === secaoId &&
              previous.anotacaoId === anotacaoId
                ? previous.state.data
                : null,
            error:
              error instanceof Error && error.message
                ? error.message
                : 'Não foi possível consultar a anotação. Tente novamente.',
          },
        }))
      })

    return () => {
      ignore = true
      controller.abort()
    }
  }, [enabled, request, requestKey, cadernoId, secaoId, anotacaoId])

  const retry = useCallback(() => {
    setReloadToken((previous) => previous + 1)
  }, [])

  return { state, retry }
}
