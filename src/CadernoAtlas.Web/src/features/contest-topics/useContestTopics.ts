import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiGet, isHttpError } from '../../apiClient'
import type { LoadState } from '../shared/loadState'
import type { ConcursoTopico } from './contestTopicTypes'

interface UseContestTopicsOptions {
  concursoId: number | null
  disciplinaId: number | null
  active: boolean
  apiGet?: typeof apiGet
}

interface UseContestTopicsReturn {
  state: LoadState<ConcursoTopico[]>
  retry: () => void
}

interface ContestTopicsRequestResult {
  requestKey: object | null
  concursoId: number | null
  disciplinaId: number | null
  state: LoadState<ConcursoTopico[]>
}

const loadingState: LoadState<ConcursoTopico[]> = {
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
  // Na lista de tópicos, 404 significa que a disciplina não existe ou
  // não pertence ao concurso informado — nunca é uma lista vazia.
  if (isHttpError(error) && error.status === 404) {
    return 'A disciplina selecionada não foi encontrada. Verifique a lista de disciplinas e tente novamente.'
  }

  return error instanceof Error && error.message
    ? error.message
    : 'Não foi possível consultar os tópicos. Tente novamente.'
}

export function useContestTopics({
  concursoId,
  disciplinaId,
  active,
  apiGet: request = apiGet,
}: UseContestTopicsOptions): UseContestTopicsReturn {
  const [reloadToken, setReloadToken] = useState(0)

  const requestKey = useMemo(
    () => ({ concursoId, disciplinaId, active, reloadToken, request }),
    [concursoId, disciplinaId, active, reloadToken, request],
  )

  const [requestResult, setRequestResult] =
    useState<ContestTopicsRequestResult>({
      requestKey: null,
      concursoId: null,
      disciplinaId: null,
      state: loadingState,
    })

  // Enquanto uma nova consulta está pendente, os dados anteriores só
  // continuam visíveis quando pertencem ao mesmo concurso e à mesma
  // disciplina. Ao trocar de contexto, nenhum tópico da disciplina
  // anterior pode aparecer como se fosse da disciplina atual.
  const isSameContext =
    requestResult.concursoId === concursoId &&
    requestResult.disciplinaId === disciplinaId

  const state: LoadState<ConcursoTopico[]> =
    requestResult.requestKey === requestKey
      ? requestResult.state
      : {
          status: 'loading',
          data: isSameContext ? requestResult.state.data : null,
          error: null,
        }

  useEffect(() => {
    if (!active || concursoId === null || disciplinaId === null) {
      return undefined
    }

    const controller = new AbortController()
    let ignore = false

    request<ConcursoTopico[]>(
      `/api/concursos/${concursoId}/disciplinas/${disciplinaId}/topicos`,
      controller.signal,
    )
      .then((topicos) => {
        if (ignore || controller.signal.aborted) return

        if (!Array.isArray(topicos)) {
          throw new Error('A API retornou uma lista inválida de tópicos.')
        }

        setRequestResult({
          requestKey,
          concursoId,
          disciplinaId,
          state: {
            status: 'success',
            data: topicos,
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
          concursoId,
          disciplinaId,
          state: {
            status: 'error',
            data:
              previous.concursoId === concursoId &&
              previous.disciplinaId === disciplinaId
                ? previous.state.data
                : null,
            error: getErrorMessage(error),
          },
        }))
      })

    return () => {
      ignore = true
      controller.abort()
    }
  }, [active, concursoId, disciplinaId, request, requestKey])

  const retry = useCallback(() => {
    setReloadToken((previous) => previous + 1)
  }, [])

  return {
    state,
    retry,
  }
}
