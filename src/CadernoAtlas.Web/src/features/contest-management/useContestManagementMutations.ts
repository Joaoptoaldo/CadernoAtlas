import { useCallback, useRef, useState } from 'react'
import {
  apiDelete,
  apiGet,
  apiPost,
  apiPut,
  isHttpError,
} from '../../apiClient'
import { MutationSyncError } from '../shared/mutationOutcome'
import type {
  ConcursoGerenciado,
  ConcursoGerenciadoRequest,
} from './contestManagementTypes'

interface UseContestManagementMutationsOptions {
  apiGet?: typeof apiGet
  apiPost?: typeof apiPost
  apiPut?: typeof apiPut
  apiDelete?: typeof apiDelete
}

export type ContestMutationMode = 'create' | 'edit' | 'delete'

export type ContestMutationState =
  | { status: 'idle' }
  | { status: 'submitting'; mode: ContestMutationMode }
  | {
      status: 'error'
      mode: ContestMutationMode
      message: string
    }
  // Operação incerta acompanhada somente em memória, enquanto a
  // página permanecer montada. `possibleMatch` (cadastro) e
  // `current` (exclusão) só existem após uma consulta de
  // reconciliação e são invalidados por qualquer falha posterior:
  // uma consulta antiga nunca autoriza uma decisão.
  | {
      status: 'uncertain'
      mode: ContestMutationMode
      message: string
      reconciliationError?: string
      possibleMatch?: ConcursoGerenciado
      current?: ConcursoGerenciado
      contestId?: number
      contestNome?: string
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
      status: 'deleted'
      contestId: number
      contestNome: string
      message: string
    }
  | {
      status: 'sync-failed'
      mode: ContestMutationMode
      message: string
      contestId?: number
      contestNome?: string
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

interface PendingDelete {
  mode: 'delete'
  id: number
  nome: string
}

type PendingMutation = PendingCreate | PendingEdit | PendingDelete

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
  deleteContest: (contest: ConcursoGerenciado) => Promise<void>
  reconcile: () => Promise<ConcursoGerenciado | null>
  keepAfterUncertainDelete: () => Promise<boolean>
  deleteAgainAfterUncertain: () => Promise<boolean>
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

function isNotFound(error: unknown): boolean {
  return isHttpError(error) && error.status === 404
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

export const contestUncertainReloadWarning =
  'Recarregar a página encerra este acompanhamento local, mas não cancela a requisição original nem desfaz uma eventual alteração já aplicada no servidor.'

export function useContestManagementMutations({
  apiGet: requestGet = apiGet,
  apiPost: requestPost = apiPost,
  apiPut: requestPut = apiPut,
  apiDelete: requestDelete = apiDelete,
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

  // Confere se a lista pode ser atualizada após uma exclusão
  // confirmada. Se a consulta falhar, a exclusão não é repetida: o
  // chamador recebe um MutationSyncError e a interface oferece
  // somente uma nova consulta da lista.
  const finishDeleteConfirmed = useCallback(
    async (
      pending: PendingDelete,
      syncMessage: string,
      message: string,
    ): Promise<void> => {
      pendingMutationRef.current = null

      try {
        const contests = await requestGet<ConcursoGerenciado[]>(
          '/api/concursos',
        )

        if (!Array.isArray(contests)) {
          throw new Error(
            'A API retornou uma lista inválida de concursos.',
          )
        }
      } catch {
        setState({
          status: 'sync-failed',
          mode: 'delete',
          contestId: pending.id,
          contestNome: pending.nome,
          message: syncMessage,
        })

        throw new MutationSyncError(syncMessage)
      }

      setState({
        status: 'deleted',
        contestId: pending.id,
        contestNome: pending.nome,
        message,
      })
    },
    [requestGet],
  )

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

  const deleteContest = useCallback(async (
    contest: ConcursoGerenciado,
  ): Promise<void> => {
    ensureOperationAvailable()

    if (!Number.isInteger(contest.id) || contest.id <= 0) {
      throw new Error('Informe um identificador válido para o concurso.')
    }

    submissionInProgressRef.current = true
    setIsSubmitting(true)
    setState({ status: 'submitting', mode: 'delete' })

    const pending: PendingDelete = {
      mode: 'delete',
      id: contest.id,
      nome: contest.nome,
    }
    pendingMutationRef.current = pending

    try {
      await requestDelete(`/api/concursos/${contest.id}`)

      await finishDeleteConfirmed(
        pending,
        'O concurso foi excluído, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
        `Concurso “${contest.nome}” excluído.`,
      )
    } catch (error: unknown) {
      if (error instanceof MutationSyncError) throw error

      if (isUncertainFailure(error)) {
        setState({
          status: 'uncertain',
          mode: 'delete',
          contestId: contest.id,
          contestNome: contest.nome,
          message:
            'Não foi possível confirmar o resultado da exclusão. Consulte o concurso antes de decidir o próximo passo.',
        })

        throw error
      }

      if (isNotFound(error)) {
        // Já não existe no servidor: o objetivo da exclusão foi
        // alcançado, mesmo sem o DELETE ter confirmado.
        await finishDeleteConfirmed(
          pending,
          'O concurso já havia sido excluído, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
          `O concurso “${contest.nome}” não foi encontrado: ele já havia sido excluído.`,
        )

        return
      }

      pendingMutationRef.current = null
      setState({
        status: 'error',
        mode: 'delete',
        message: getErrorMessage(
          error,
          'Não foi possível excluir o concurso.',
        ),
      })

      throw error
    } finally {
      submissionInProgressRef.current = false
      setIsSubmitting(false)
    }
  }, [ensureOperationAvailable, finishDeleteConfirmed, requestDelete])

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

      if (pending.mode === 'delete') {
        if (contest.id !== pending.id) {
          throw new Error(
            'A API retornou um concurso diferente do solicitado.',
          )
        }

        setState({
          status: 'uncertain',
          mode: 'delete',
          contestId: pending.id,
          contestNome: pending.nome,
          current: contest,
          message:
            'O concurso ainda existe. A requisição original de exclusão ainda pode ser concluída depois pelo servidor; decida explicitamente como resolver.',
        })

        return null
      }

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
      if (error instanceof MutationSyncError) throw error

      if (pending.mode !== 'create' && isNotFound(error)) {
        if (pending.mode === 'edit') {
          pendingMutationRef.current = null
          setState({
            status: 'not-found',
            message:
              'O concurso não foi encontrado durante a reconciliação.',
          })

          return null
        }

        await finishDeleteConfirmed(
          pending,
          'A exclusão do concurso foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
          `Exclusão confirmada: o concurso “${pending.nome}” não existe mais.`,
        )

        return null
      }

      // A consulta falhou: a pendência é preservada e qualquer
      // correspondência ou dado atual anterior é invalidado, para
      // nenhuma decisão ser tomada com base em consulta antiga.
      setState((previous) => ({
        status: 'uncertain',
        mode: pending.mode,
        contestId: pending.mode === 'delete' ? pending.id : undefined,
        contestNome: pending.mode === 'delete' ? pending.nome : undefined,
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
  }, [finishDeleteConfirmed, requestGet])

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
      pendingMutationRef.current.mode === 'delete' ||
      state.status !== 'uncertain'
    ) {
      return false
    }

    pendingMutationRef.current = null
    setState({ status: 'idle' })

    return true
  }, [state.status])

  // Decisões explícitas da exclusão incerta. Ambas exigem uma
  // consulta de reconciliação prévia que tenha encontrado o
  // concurso (`current`) e fazem uma nova consulta individual
  // antes de resolver; qualquer falha preserva a pendência,
  // invalida o resultado anterior e exige nova consulta.
  const uncertainDeleteCurrent =
    state.status === 'uncertain' && state.mode === 'delete'
      ? state.current
      : undefined

  const runDeleteDecision = useCallback(
    async (
      decide: (pending: PendingDelete) => Promise<boolean>,
    ): Promise<boolean> => {
      const pending = pendingMutationRef.current

      if (submissionInProgressRef.current) {
        throw new Error('Aguarde a operação de concurso em andamento.')
      }

      if (reconciliationInProgressRef.current) {
        throw new Error('Já existe uma reconciliação em andamento.')
      }

      if (
        pending?.mode !== 'delete' ||
        !uncertainDeleteCurrent
      ) {
        throw new Error(
          'Consulte o concurso antes de decidir como resolver a exclusão.',
        )
      }

      reconciliationInProgressRef.current = true
      setIsReconciling(true)

      try {
        return await decide(pending)
      } finally {
        reconciliationInProgressRef.current = false
        setIsReconciling(false)
      }
    },
    [uncertainDeleteCurrent],
  )

  const preservePendingAfterDecisionFailure = useCallback(
    (pending: PendingDelete, error: unknown): false => {
      setState((previous) => ({
        status: 'uncertain',
        mode: 'delete',
        contestId: pending.id,
        contestNome: pending.nome,
        message:
          previous.status === 'uncertain'
            ? previous.message
            : 'A exclusão ainda não foi confirmada.',
        reconciliationError: `${getErrorMessage(
          error,
          'Não foi possível concluir a decisão.',
        )} Consulte o concurso novamente antes de decidir.`,
      }))

      return false
    },
    [],
  )

  const fetchCurrentContest = useCallback(
    async (pending: PendingDelete): Promise<ConcursoGerenciado> => {
      const current = await requestGet<ConcursoGerenciado>(
        `/api/concursos/${pending.id}`,
      )

      if (current.id !== pending.id) {
        throw new Error(
          'A API retornou um concurso diferente do solicitado.',
        )
      }

      return current
    },
    [requestGet],
  )

  const keepAfterUncertainDelete = useCallback(
    async (): Promise<boolean> => {
      return runDeleteDecision(async (pending) => {
        try {
          const current = await fetchCurrentContest(pending)

          pendingMutationRef.current = null
          setState({
            status: 'reconciled',
            contest: current,
            message:
              'Você optou por manter o concurso. Nenhuma nova exclusão foi enviada; a requisição original ainda pode ser concluída depois pelo servidor.',
          })

          return true
        } catch (error: unknown) {
          if (isNotFound(error)) {
            await finishDeleteConfirmed(
              pending,
              'A exclusão do concurso foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
              `Exclusão confirmada: o concurso “${pending.nome}” não existe mais.`,
            )

            return true
          }

          if (error instanceof MutationSyncError) throw error

          return preservePendingAfterDecisionFailure(pending, error)
        }
      })
    },
    [
      fetchCurrentContest,
      finishDeleteConfirmed,
      preservePendingAfterDecisionFailure,
      runDeleteDecision,
    ],
  )

  const deleteAgainAfterUncertain = useCallback(
    async (): Promise<boolean> => {
      return runDeleteDecision(async (pending) => {
        try {
          await fetchCurrentContest(pending)
          await requestDelete(`/api/concursos/${pending.id}`)

          await finishDeleteConfirmed(
            pending,
            'O concurso foi excluído, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            `Concurso “${pending.nome}” excluído.`,
          )

          return true
        } catch (error: unknown) {
          if (error instanceof MutationSyncError) throw error

          if (isNotFound(error)) {
            // A reconfirmação (ou a nova tentativa) encontrou o
            // concurso já excluído: resolve sem outro DELETE.
            await finishDeleteConfirmed(
              pending,
              'A exclusão do concurso foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
              `Exclusão confirmada: o concurso “${pending.nome}” não existe mais.`,
            )

            return true
          }

          return preservePendingAfterDecisionFailure(pending, error)
        }
      })
    },
    [
      fetchCurrentContest,
      finishDeleteConfirmed,
      preservePendingAfterDecisionFailure,
      requestDelete,
      runDeleteDecision,
    ],
  )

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
    deleteContest,
    reconcile,
    keepAfterUncertainDelete,
    deleteAgainAfterUncertain,
    acceptPossibleMatch,
    stopTrackingUncertainMutation,
    reset,
  }
}
