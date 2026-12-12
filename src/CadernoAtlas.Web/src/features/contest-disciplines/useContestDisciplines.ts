import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiGet, isHttpError } from '../../apiClient'
import type { LoadState } from '../shared/loadState'
import type { ConcursoDisciplina } from './contestDisciplineTypes'

interface UseContestDisciplinesOptions {
  concursoId: number | null
  active: boolean
  apiGet?: typeof apiGet
}

interface UseContestDisciplinesReturn {
  state: LoadState<ConcursoDisciplina[]>
  retry: () => void
}

interface ContestDisciplinesRequestResult {
  requestKey: object | null
  concursoId: number | null
  state: LoadState<ConcursoDisciplina[]>
}

const loadingState: LoadState<ConcursoDisciplina[]> = {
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
  if (isHttpError(error) && error.status === 404) {
    return 'O concurso selecionado não foi encontrado. Verifique a lista de concursos e tente novamente.'
  }

  return error instanceof Error && error.message
    ? error.message
    : 'Não foi possível consultar as disciplinas. Tente novamente.'
}

export function useContestDisciplines({
  concursoId,
  active,
  apiGet: request = apiGet,
}: UseContestDisciplinesOptions): UseContestDisciplinesReturn {
  const [reloadToken, setReloadToken] = useState(0)

  const requestKey = useMemo(
    () => ({ concursoId, active, reloadToken, request }),
    [concursoId, active, reloadToken, request],
  )

  const [requestResult, setRequestResult] =
    useState<ContestDisciplinesRequestResult>({
      requestKey: null,
      concursoId: null,
      state: loadingState,
    })

  // Enquanto uma nova consulta está pendente, os dados anteriores só
  // continuam visíveis quando pertencem ao mesmo concurso. Ao trocar de
  // concurso, nenhuma disciplina do concurso anterior pode aparecer
  // como se fosse do concurso atual.
  const state: LoadState<ConcursoDisciplina[]> =
    requestResult.requestKey === requestKey
      ? requestResult.state
      : {
          status: 'loading',
          data:
            requestResult.concursoId === concursoId
              ? requestResult.state.data
              : null,
          error: null,
        }

  useEffect(() => {
    if (!active || concursoId === null) return undefined

    const controller = new AbortController()
    let ignore = false

    request<ConcursoDisciplina[]>(
      `/api/concursos/${concursoId}/disciplinas`,
      controller.signal,
    )
      .then((disciplinas) => {
        if (ignore || controller.signal.aborted) return

        if (!Array.isArray(disciplinas)) {
          throw new Error(
            'A API retornou uma lista inválida de disciplinas.',
          )
        }

        setRequestResult({
          requestKey,
          concursoId,
          state: {
            status: 'success',
            data: disciplinas,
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
          state: {
            status: 'error',
            data:
              previous.concursoId === concursoId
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
  }, [active, concursoId, request, requestKey])

  const retry = useCallback(() => {
    setReloadToken((previous) => previous + 1)
  }, [])

  return {
    state,
    retry,
  }
}
