import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiGet } from '../../apiClient'
import type { ConcursoResponse } from './contestImportTypes'

interface UseImportedContestOriginsOptions {
  active: boolean
  apiGet?: typeof apiGet
}

export type ImportedContestOriginsState =
  | { status: 'idle' | 'loading'; concursos: null; error: null }
  | { status: 'success'; concursos: ConcursoResponse[]; error: null }
  | { status: 'error'; concursos: null; error: string }

interface UseImportedContestOriginsReturn {
  state: ImportedContestOriginsState
  importedIdentifiers: ReadonlySet<string>
  retry: () => void
  registerImported: (concurso: ConcursoResponse) => void
}

interface ContestOriginsRequestResult {
  requestKey: object | null
  state: ImportedContestOriginsState
}

const codigoFonte = 'vagalix'

const idleState: ImportedContestOriginsState = {
  status: 'idle',
  concursos: null,
  error: null,
}

const loadingState: ImportedContestOriginsState = {
  status: 'loading',
  concursos: null,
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
    : 'Não foi possível verificar os concursos já cadastrados. Tente novamente.'
}

function hasVagalixOrigin(
  concurso: ConcursoResponse,
  identificadorExterno: string,
): boolean {
  return concurso.origensExternas.some(
    (origem) =>
      origem.codigoFonte === codigoFonte &&
      origem.identificadorExterno === identificadorExterno,
  )
}

export function useImportedContestOrigins({
  active,
  apiGet: request = apiGet,
}: UseImportedContestOriginsOptions): UseImportedContestOriginsReturn {
  const [reloadToken, setReloadToken] = useState(0)

  const requestKey = useMemo(
    () => ({ active, reloadToken, request }),
    [active, reloadToken, request],
  )

  const [requestResult, setRequestResult] =
    useState<ContestOriginsRequestResult>({
      requestKey: null,
      state: idleState,
    })

  const state = !active
    ? idleState
    : requestResult.requestKey !== requestKey
      ? loadingState
      : requestResult.state

  useEffect(() => {
    if (!active) return undefined

    const controller = new AbortController()
    let ignore = false

    request<ConcursoResponse[]>('/api/concursos', controller.signal)
      .then((concursos) => {
        if (ignore || controller.signal.aborted) return

        if (!Array.isArray(concursos)) {
          throw new Error('A API retornou uma lista inválida de concursos.')
        }

        setRequestResult({
          requestKey,
          state: {
            status: 'success',
            concursos,
            error: null,
          },
        })
      })
      .catch((error: unknown) => {
        if (ignore || controller.signal.aborted || isAbortError(error)) return

        setRequestResult({
          requestKey,
          state: {
            status: 'error',
            concursos: null,
            error: getErrorMessage(error),
          },
        })
      })

    return () => {
      ignore = true
      controller.abort()
    }
  }, [active, request, requestKey])

  const retry = useCallback(() => {
    setReloadToken((previous) => previous + 1)
  }, [])

  const registerImported = useCallback((concurso: ConcursoResponse) => {
    const identificadoresImportados = concurso.origensExternas
      .filter((origem) => origem.codigoFonte === codigoFonte)
      .map((origem) => origem.identificadorExterno)

    if (identificadoresImportados.length === 0) return

    setRequestResult((previous) => {
      if (
        previous.requestKey !== requestKey ||
        previous.state.status !== 'success'
      ) {
        return previous
      }

      const concursos = previous.state.concursos
      const existingIndex = concursos.findIndex((existente) =>
        existente.id === concurso.id ||
        identificadoresImportados.some((identificador) =>
          hasVagalixOrigin(existente, identificador),
        ),
      )

      const concursosAtualizados = [...concursos]

      if (existingIndex === -1) {
        concursosAtualizados.push(concurso)
      } else {
        concursosAtualizados[existingIndex] = concurso
      }

      return {
        requestKey,
        state: {
          status: 'success',
          concursos: concursosAtualizados,
          error: null,
        },
      }
    })
  }, [requestKey])

  const importedIdentifiers = useMemo(() => {
    if (state.status !== 'success') return new Set<string>()

    return new Set(
      state.concursos.flatMap((concurso) =>
        concurso.origensExternas
          .filter((origem) => origem.codigoFonte === codigoFonte)
          .map((origem) => origem.identificadorExterno),
      ),
    )
  }, [state])

  return {
    state,
    importedIdentifiers,
    retry,
    registerImported,
  }
}