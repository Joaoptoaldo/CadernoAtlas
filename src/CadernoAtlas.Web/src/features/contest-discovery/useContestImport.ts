import { useCallback, useRef, useState } from 'react'
import { apiGet, apiPost, isHttpError } from '../../apiClient'
import type {
  ConcursoResponse,
  ContestImportState,
  ImportarConcursoDescobertoRequest,
} from './contestImportTypes'

interface UseContestImportOptions {
  apiGet?: typeof apiGet
  apiPost?: typeof apiPost
}

interface UseContestImportReturn {
  state: ContestImportState
  isSubmitting: boolean
  isReconciling: boolean
  importContest: (
    identificadorExterno: string,
    request: ImportarConcursoDescobertoRequest,
  ) => Promise<ConcursoResponse>
  reconcile: () => Promise<ConcursoResponse | null>
  dismissRecoverableState: (identificadorExterno: string) => void
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

function isUncertainFailure(error: unknown): boolean {
  if (!isHttpError(error)) return true
  // O endpoint retorna 503 antes de persistir o concurso; a tentativa pode ser refeita manualmente
  return error.status === 408 ||
    error.status === 429 ||
    (error.status >= 500 && error.status !== 503)
}

export function useContestImport({
  apiGet: requestGet = apiGet,
  apiPost: requestPost = apiPost,
}: UseContestImportOptions = {}): UseContestImportReturn {
  const [state, setState] = useState<ContestImportState>({ status: 'idle' })
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isReconciling, setIsReconciling] = useState(false)
  const submissionInProgressRef = useRef(false)
  const reconciliationInProgressRef = useRef(false)

  const dismissRecoverableState = useCallback((
    identificadorExterno: string,
  ): void => {
    const identificador = identificadorExterno.trim()

    if (!identificador) return

    setState((previous) => {
      const isRecoverable =
        previous.status === 'validation-error' ||
        previous.status === 'not-found' ||
        previous.status === 'error'

      if (
        isRecoverable &&
        previous.identificadorExterno === identificador
      ) {
        return { status: 'idle' }
      }

      return previous
    })
  }, [])

  const reconcileIdentifier = useCallback(async (
    identificadorExterno: string,
    duplicateConfirmed = false,
  ): Promise<ConcursoResponse | null> => {
    if (reconciliationInProgressRef.current) {
      throw new Error('Já existe uma reconciliação de importação em andamento.')
    }

    reconciliationInProgressRef.current = true
    setIsReconciling(true)

    try {
      const concursos = await requestGet<ConcursoResponse[]>('/api/concursos')
      const concursoImportado = concursos.find((concurso) =>
        concurso.origensExternas.some((origem) =>
          origem.codigoFonte === 'vagalix' &&
          origem.identificadorExterno === identificadorExterno,
        ),
      )

      if (concursoImportado) {
        setState(duplicateConfirmed
          ? { status: 'already-imported', concurso: concursoImportado }
          : { status: 'reconciled', concurso: concursoImportado })
        return concursoImportado
      }

      setState((previous) => {
        const reconciliationMessage =
          'A listagem não confirmou a importação. A ausência da origem não comprova que o cadastro falhou; reconcilie novamente antes de tentar importar.'
        const duplicateWasConfirmed =
          duplicateConfirmed ||
          previous.status === 'conflict' ||
          (previous.status === 'uncertain' && previous.reconciliationSource === 'conflict')
        const previousMessage =
          previous.status === 'uncertain' || previous.status === 'conflict'
            ? previous.message
            : ''

        return {
          status: 'uncertain',
          identificadorExterno,
          message: previousMessage.includes(reconciliationMessage)
            ? previousMessage
            : [previousMessage, reconciliationMessage].filter(Boolean).join(' '),
          reconciliationSource: duplicateWasConfirmed ? 'conflict' : 'unknown',
        }
      })
      return null
    } catch (error: unknown) {
      setState((previous) => {
        if (
          (previous.status === 'uncertain' || previous.status === 'conflict') &&
          previous.identificadorExterno === identificadorExterno
        ) {
          return {
            ...previous,
            reconciliationError: getErrorMessage(
              error,
              'Não foi possível consultar os concursos para reconciliar a importação.',
            ),
          }
        }
        return previous
      })
      throw error
    } finally {
      reconciliationInProgressRef.current = false
      setIsReconciling(false)
    }
  }, [requestGet])

  const importContest = useCallback(async (
    identificadorExterno: string,
    request: ImportarConcursoDescobertoRequest,
  ): Promise<ConcursoResponse> => {
    const identificador = identificadorExterno.trim()
    if (!identificador) {
      throw new Error('Informe um identificador externo válido.')
    }
    if (submissionInProgressRef.current) {
      throw new Error('Já existe uma importação de concurso em andamento.')
    }
    if (reconciliationInProgressRef.current) {
      throw new Error('Aguarde a reconciliação da importação em andamento.')
    }
    if (state.status === 'uncertain' || state.status === 'conflict') {
      throw new Error('Reconcilie a importação pendente antes de enviar outro cadastro.')
    }

    submissionInProgressRef.current = true
    setIsSubmitting(true)
    setState({ status: 'submitting', identificadorExterno: identificador })

    try {
      const concurso = await requestPost<ConcursoResponse, ImportarConcursoDescobertoRequest>(
        `/api/concursos/descobertas/${encodeURIComponent(identificador)}/importar`,
        request,
      )
      setState({ status: 'success', concurso })
      return concurso
    } catch (error: unknown) {
      const message = getErrorMessage(error, 'Não foi possível importar o concurso.')

      if (isHttpError(error) && error.status === 400) {
        setState({ status: 'validation-error', identificadorExterno: identificador, message })
      } else if (isHttpError(error) && error.status === 404) {
        setState({ status: 'not-found', identificadorExterno: identificador, message })
      } else if (isHttpError(error) && error.status === 409) {
        setState({ status: 'conflict', identificadorExterno: identificador, message })
      } else if (isUncertainFailure(error)) {
        setState({
          status: 'uncertain',
          identificadorExterno: identificador,
          message,
          reconciliationSource: 'unknown',
        })
      } else {
        setState({ status: 'error', identificadorExterno: identificador, message })
      }

      if (
        (isHttpError(error) && error.status === 409) ||
        isUncertainFailure(error)
      ) {
        try {
          const concursoReconciliado = await reconcileIdentifier(
            identificador,
            isHttpError(error) && error.status === 409,
          )
          if (concursoReconciliado) return concursoReconciliado
        } catch {
          // permitindo que o erro de reconciliação seja tratado pelo estado de importação, sem sobrescrever a mensagem de erro original
        }
      }

      throw error
    } finally {
      submissionInProgressRef.current = false
      setIsSubmitting(false)
    }
  }, [reconcileIdentifier, requestPost, state.status])

  const reconcile = useCallback((): Promise<ConcursoResponse | null> => {
    if (state.status !== 'uncertain' && state.status !== 'conflict') {
      throw new Error('Não há uma importação pendente de reconciliação.')
    }
    return reconcileIdentifier(
      state.identificadorExterno,
      state.status === 'conflict' ||
        (state.status === 'uncertain' && state.reconciliationSource === 'conflict'),
    )
  }, [reconcileIdentifier, state])

  return {
    state,
    isSubmitting,
    isReconciling,
    importContest,
    reconcile,
    dismissRecoverableState,
  }
}
