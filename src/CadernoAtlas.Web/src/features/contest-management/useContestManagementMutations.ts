import { useCallback, useRef, useState } from 'react'
import {
  apiGet,
  apiPost,
  apiPut,
  isHttpError,
} from '../../apiClient'
import type {
  ConcursoGerenciado,
  ConcursoGerenciadoRequest,
} from './contestManagementTypes'

interface UseContestManagementMutationsOptions {
  apiGet?: typeof apiGet
  apiPost?: typeof apiPost
  apiPut?: typeof apiPut
}

type ContestMutationMode = 'create' | 'edit'

export type ContestMutationState =
  | { status: 'idle' }
  | { status: 'submitting'; mode: ContestMutationMode }
  | {
      status: 'error'
      mode: ContestMutationMode
      message: string
    }
  | {
      status: 'uncertain'
      mode: ContestMutationMode
      message: string
      reconciliationError?: string
      possibleMatch?: ConcursoGerenciado
    }
  | {
      status: 'success'
      mode: ContestMutationMode
      contest: ConcursoGerenciado
    }
  | {
      status: 'reconciled'
      contest: ConcursoGerenciado
      message: string
    }
  | {
      status: 'not-found'
      message: string
    }

interface PendingCreate {
  mode: 'create'
  request: ConcursoGerenciadoRequest
  baselineIds: Set<number>
}

interface PendingEdit {
  mode: 'edit'
  id: number
  request: ConcursoGerenciadoRequest
}

type PendingMutation = PendingCreate | PendingEdit

interface UseContestManagementMutationsReturn {
  state: ContestMutationState
  isSubmitting: boolean
  isReconciling: boolean
  createContest: (
    request: ConcursoGerenciadoRequest,
  ) => Promise<ConcursoGerenciado>
  updateContest: (
    id: number,
    request: ConcursoGerenciadoRequest,
  ) => Promise<ConcursoGerenciado>
  reconcile: () => Promise<ConcursoGerenciado | null>
  acceptPossibleMatch: () => ConcursoGerenciado | null
  stopTrackingUncertainMutation: () => boolean
  reset: () => void
}

function getErrorMessage(
  error: unknown,
  fallback: string,
): string {
  return error instanceof Error && error.message
    ? error.message
    : fallback
}

function isUncertainFailure(error: unknown): boolean {
  if (!isHttpError(error)) return true

  return (
    error.status === 408 ||
    error.status === 429 ||
    error.status >= 500
  )
}

function normalizeRequest(
  request: ConcursoGerenciadoRequest,
): ConcursoGerenciadoRequest {
  return {
    nome: request.nome.trim(),
    orgao: request.orgao.trim(),
    banca: request.banca?.trim() || null,
    numeroEdital: request.numeroEdital?.trim() || null,
    dataPublicacao: request.dataPublicacao || null,
    dataProva: request.dataProva || null,
  }
}

function matchesRequest(
  contest: ConcursoGerenciado,
  request: ConcursoGerenciadoRequest,
): boolean {
  const expected = normalizeRequest(request)

  return (
    contest.nome.trim() === expected.nome &&
    contest.orgao.trim() === expected.orgao &&
    (contest.banca?.trim() || null) === expected.banca &&
    (contest.numeroEdital?.trim() || null) === expected.numeroEdital &&
    (contest.dataPublicacao?.slice(0, 10) || null) === expected.dataPublicacao &&
    (contest.dataProva?.slice(0, 10) || null) === expected.dataProva
  )
}

export function useContestManagementMutations({
  apiGet: requestGet = apiGet,
  apiPost: requestPost = apiPost,
  apiPut: requestPut = apiPut,
}: UseContestManagementMutationsOptions = {}): UseContestManagementMutationsReturn {
  const [state, setState] = useState<ContestMutationState>({
    status: 'idle',
  })
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isReconciling, setIsReconciling] = useState(false)

  const submissionInProgressRef = useRef(false)
  const reconciliationInProgressRef = useRef(false)
  const pendingMutationRef = useRef<PendingMutation | null>(null)

  const ensureOperationAvailable = useCallback(() => {
    if (submissionInProgressRef.current) {
      throw new Error('Já existe uma operação de concurso em andamento.')
    }

    if (reconciliationInProgressRef.current) {
      throw new Error('Aguarde a reconciliação em andamento.')
    }

    if (pendingMutationRef.current !== null) {
      throw new Error(
        'Reconcilie a operação anterior antes de iniciar outra alteração.',
      )
    }
  }, [])

  const createContest = useCallback(async (
    request: ConcursoGerenciadoRequest,
  ): Promise<ConcursoGerenciado> => {
    ensureOperationAvailable()

    submissionInProgressRef.current = true
    setIsSubmitting(true)
    setState({ status: 'submitting', mode: 'create' })

    const normalizedRequest = normalizeRequest(request)

    try {
      // Registra os IDs existentes antes de enviar o cadastro.
      // Se a consulta falhar, o POST não será enviado.
      const existingContests = await requestGet<ConcursoGerenciado[]>(
        '/api/concursos',
      )

      if (!Array.isArray(existingContests)) {
        throw new Error(
          'Não foi possível verificar a lista de concursos. O cadastro não foi enviado.',
        )
      }

      pendingMutationRef.current = {
        mode: 'create',
        request: normalizedRequest,
        baselineIds: new Set(existingContests.map((contest) => contest.id)),
      }

      const contest = await requestPost<
        ConcursoGerenciado,
        ConcursoGerenciadoRequest
      >('/api/concursos', normalizedRequest)

      pendingMutationRef.current = null
      setState({
        status: 'success',
        mode: 'create',
        contest,
      })

      return contest
    } catch (error: unknown) {
      if (pendingMutationRef.current !== null && isUncertainFailure(error)) {
        setState({
          status: 'uncertain',
          mode: 'create',
          message:
            'Não foi possível confirmar o resultado do cadastro. Consulte a lista antes de decidir o próximo passo.',
        })
      } else {
        pendingMutationRef.current = null
        setState({
          status: 'error',
          mode: 'create',
          message: getErrorMessage(
            error,
            'Não foi possível cadastrar o concurso.',
          ),
        })
      }

      throw error
    } finally {
      submissionInProgressRef.current = false
      setIsSubmitting(false)
    }
  }, [ensureOperationAvailable, requestGet, requestPost])

  const updateContest = useCallback(async (
    id: number,
    request: ConcursoGerenciadoRequest,
  ): Promise<ConcursoGerenciado> => {
    ensureOperationAvailable()

    if (!Number.isInteger(id) || id <= 0) {
      throw new Error('Informe um identificador válido para o concurso.')
    }

    submissionInProgressRef.current = true
    setIsSubmitting(true)
    setState({ status: 'submitting', mode: 'edit' })

    const normalizedRequest = normalizeRequest(request)

    pendingMutationRef.current = {
      mode: 'edit',
      id,
      request: normalizedRequest,
    }

    try {
      const contest = await requestPut<
        ConcursoGerenciado,
        ConcursoGerenciadoRequest
      >(`/api/concursos/${id}`, normalizedRequest)

      pendingMutationRef.current = null
      setState({
        status: 'success',
        mode: 'edit',
        contest,
      })

      return contest
    } catch (error: unknown) {
      if (isUncertainFailure(error)) {
        setState({
          status: 'uncertain',
          mode: 'edit',
          message:
            'Não foi possível confirmar o resultado da edição. Consulte o concurso antes de decidir o próximo passo.',
        })
      } else if (isHttpError(error) && error.status === 404) {
        pendingMutationRef.current = null
        setState({
          status: 'not-found',
          message: 'O concurso não foi encontrado. Atualize a lista.',
        })
      } else {
        pendingMutationRef.current = null
        setState({
          status: 'error',
          mode: 'edit',
          message: getErrorMessage(
            error,
            'Não foi possível atualizar o concurso.',
          ),
        })
      }

      throw error
    } finally {
      submissionInProgressRef.current = false
      setIsSubmitting(false)
    }
  }, [ensureOperationAvailable, requestPut])

  const reconcile = useCallback(async (): Promise<ConcursoGerenciado | null> => {
    if (submissionInProgressRef.current) {
      throw new Error(
        'Aguarde a operação de concurso em andamento antes de reconciliar.',
      )
    }

    const pending = pendingMutationRef.current

    if (!pending) {
      throw new Error('Não existe uma operação pendente de reconciliação.')
    }

    if (reconciliationInProgressRef.current) {
      throw new Error('Já existe uma reconciliação em andamento.')
    }

    reconciliationInProgressRef.current = true
    setIsReconciling(true)

    try {
      if (pending.mode === 'create') {
        const contests = await requestGet<ConcursoGerenciado[]>(
          '/api/concursos',
        )

        if (!Array.isArray(contests)) {
          throw new Error('A API retornou uma lista inválida de concursos.')
        }

        const candidates = contests.filter((contest) =>
          !pending.baselineIds.has(contest.id) &&
          matchesRequest(contest, pending.request),
        )

        if (candidates.length === 1) {
          const contest = candidates[0]

          setState({
            status: 'uncertain',
            mode: 'create',
            possibleMatch: contest,
            message:
              'Foi encontrado um registro compatível. Não é possível confirmar que ele foi criado por esta requisição. Você pode optar por utilizar o registro existente.',
          })

          return null
        }

        setState({
          status: 'uncertain',
          mode: 'create',
          message: candidates.length === 0
            ? 'A lista ainda não confirmou o cadastro. A ausência do registro não comprova que a operação falhou.'
            : 'Foram encontrados vários cadastros novos com os mesmos dados. Não é possível identificar com segurança qual corresponde à operação.',
        })

        return null
      }

      const contest = await requestGet<ConcursoGerenciado>(
        `/api/concursos/${pending.id}`,
      )

      if (contest.id !== pending.id) {
        throw new Error(
          'A API retornou um concurso diferente do solicitado.',
        )
      }

      if (matchesRequest(contest, pending.request)) {
        pendingMutationRef.current = null
        setState({
          status: 'success',
          mode: 'edit',
          contest,
        })

        return contest
      }

      setState({
        status: 'uncertain',
        mode: 'edit',
        message:
          'O concurso existe, mas os dados atuais diferem dos enviados. Não repita a edição automaticamente.',
      })

      return null
    } catch (error: unknown) {
      if (
        pending.mode === 'edit' &&
        isHttpError(error) &&
        error.status === 404
      ) {
        pendingMutationRef.current = null
        setState({
          status: 'not-found',
          message:
            'O concurso não foi encontrado durante a reconciliação.',
        })

        return null
      }

      setState((previous) => ({
        status: 'uncertain',
        mode: pending.mode,
        message:
          previous.status === 'uncertain'
            ? previous.message
            : 'A operação ainda não foi confirmada.',
        reconciliationError: getErrorMessage(
          error,
          'Não foi possível consultar os concursos para reconciliar a operação.',
        ),
      }))

      throw error
    } finally {
      reconciliationInProgressRef.current = false
      setIsReconciling(false)
    }
  }, [requestGet])

  const acceptPossibleMatch = useCallback((): ConcursoGerenciado | null => {
    const pending = pendingMutationRef.current

    if (
      pending?.mode !== 'create' ||
      submissionInProgressRef.current ||
      reconciliationInProgressRef.current ||
      state.status !== 'uncertain' ||
      !state.possibleMatch
    ) {
      return null
    }

    const contest = state.possibleMatch
    pendingMutationRef.current = null

    setState({
      status: 'reconciled',
      contest,
      message:
        'Você optou por utilizar o registro existente. Não foi possível determinar se ele foi criado pela requisição original.',
    })

    return contest
  }, [state])

  const stopTrackingUncertainMutation = useCallback((): boolean => {
    if (
      submissionInProgressRef.current ||
      reconciliationInProgressRef.current ||
      pendingMutationRef.current === null ||
      state.status !== 'uncertain'
    ) {
      return false
    }

    pendingMutationRef.current = null
    setState({ status: 'idle' })

    return true
  }, [state.status])

  const reset = useCallback(() => {
    if (
      submissionInProgressRef.current ||
      reconciliationInProgressRef.current ||
      pendingMutationRef.current !== null
    ) {
      return
    }

    setState({ status: 'idle' })
  }, [])

  return {
    state,
    isSubmitting,
    isReconciling,
    createContest,
    updateContest,
    reconcile,
    acceptPossibleMatch,
    stopTrackingUncertainMutation,
    reset,
  }
}
