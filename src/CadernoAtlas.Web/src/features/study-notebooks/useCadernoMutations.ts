import { useCallback, useRef, useState } from 'react'
import {
  apiDelete,
  apiGet,
  apiPost,
  apiPut,
  isHttpError,
} from '../../apiClient'
import { MutationSyncError } from '../shared/mutationOutcome'
import type { Caderno, CadernoRequest } from './cadernoTypes'

interface UseCadernoMutationsOptions {
  apiGet?: typeof apiGet
  apiPost?: typeof apiPost
  apiPut?: typeof apiPut
  apiDelete?: typeof apiDelete
}

export type CadernoMutationMode = 'create' | 'edit' | 'delete'

export type CadernoMutationState =
  | { status: 'idle' }
  | { status: 'submitting'; mode: CadernoMutationMode }
  | {
      status: 'error'
      mode: CadernoMutationMode
      message: string
    }
  // Operação incerta acompanhada somente em memória, enquanto a
  // página permanecer montada. `possibleMatch` (cadastro) e
  // `current` (edição/exclusão) só existem após uma consulta de
  // reconciliação e são invalidados por qualquer falha posterior:
  // uma consulta antiga nunca autoriza uma decisão.
  | {
      status: 'uncertain'
      mode: CadernoMutationMode
      message: string
      reconciliationError?: string
      possibleMatch?: Caderno
      current?: Caderno
      requested?: CadernoRequest
      titulo?: string
    }
  | {
      status: 'success'
      mode: 'create' | 'edit'
      caderno: Caderno
      message: string
    }
  | {
      status: 'reconciled'
      caderno: Caderno
      message: string
    }
  | {
      status: 'deleted'
      cadernoId: number
      titulo: string
      message: string
    }
  | {
      status: 'sync-failed'
      mode: CadernoMutationMode
      message: string
    }
  | {
      status: 'not-found'
      message: string
    }

interface PendingCreate {
  mode: 'create'
  request: CadernoRequest
  baselineIds: Set<number>
}

interface PendingEdit {
  mode: 'edit'
  id: number
  request: CadernoRequest
}

interface PendingDelete {
  mode: 'delete'
  id: number
  titulo: string
}

type PendingMutation = PendingCreate | PendingEdit | PendingDelete

interface UseCadernoMutationsReturn {
  state: CadernoMutationState
  isSubmitting: boolean
  isReconciling: boolean
  createCaderno: (request: CadernoRequest) => Promise<Caderno>
  updateCaderno: (
    id: number,
    request: CadernoRequest,
  ) => Promise<Caderno>
  deleteCaderno: (caderno: Caderno) => Promise<void>
  reconcile: () => Promise<boolean>
  acceptPossibleMatch: () => Promise<boolean>
  stopTrackingUncertainMutation: () => boolean
  keepCurrentAfterUncertainEdit: () => Promise<boolean>
  reapplyAfterUncertainEdit: () => Promise<boolean>
  keepAfterUncertainDelete: () => Promise<boolean>
  deleteAgainAfterUncertain: () => Promise<boolean>
  reset: () => void
}

function getErrorMessage(error: unknown, fallback: string): string {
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

function isNotFound(error: unknown): boolean {
  return isHttpError(error) && error.status === 404
}

function normalizeRequest(request: CadernoRequest): CadernoRequest {
  return {
    titulo: request.titulo.trim(),
    descricao: request.descricao?.trim() || null,
  }
}

function matchesRequest(
  caderno: Caderno,
  request: CadernoRequest,
): boolean {
  const expected = normalizeRequest(request)

  return (
    caderno.titulo.trim() === expected.titulo &&
    (caderno.descricao?.trim() || null) === expected.descricao
  )
}

const reloadWarning =
  'Recarregar a página encerra este acompanhamento local, mas não cancela a requisição original nem desfaz uma eventual alteração já aplicada no servidor.'

export function useCadernoMutations({
  apiGet: requestGet = apiGet,
  apiPost: requestPost = apiPost,
  apiPut: requestPut = apiPut,
  apiDelete: requestDelete = apiDelete,
}: UseCadernoMutationsOptions = {}): UseCadernoMutationsReturn {
  const [state, setState] = useState<CadernoMutationState>({
    status: 'idle',
  })
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isReconciling, setIsReconciling] = useState(false)

  const submissionInProgressRef = useRef(false)
  const reconciliationInProgressRef = useRef(false)
  const pendingMutationRef = useRef<PendingMutation | null>(null)

  const ensureOperationAvailable = useCallback(() => {
    if (submissionInProgressRef.current) {
      throw new Error(
        'Já existe uma operação de caderno de estudo em andamento.',
      )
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

  // Confere se a lista pode ser atualizada após uma mutação
  // confirmada. Se a consulta falhar, a mutação não é repetida: o
  // chamador recebe um MutationSyncError e a interface oferece
  // somente uma nova consulta da lista.
  const verifyListRefresh = useCallback(async (): Promise<void> => {
    const cadernos = await requestGet<Caderno[]>('/api/cadernos')

    if (!Array.isArray(cadernos)) {
      throw new Error(
        'A API retornou uma lista inválida de cadernos de estudo.',
      )
    }
  }, [requestGet])

  const finishConfirmed = useCallback(
    async (
      mode: CadernoMutationMode,
      syncMessage: string,
      confirmedState: CadernoMutationState,
    ): Promise<void> => {
      pendingMutationRef.current = null

      try {
        await verifyListRefresh()
      } catch {
        setState({ status: 'sync-failed', mode, message: syncMessage })

        throw new MutationSyncError(syncMessage)
      }

      setState(confirmedState)
    },
    [verifyListRefresh],
  )

  const createCaderno = useCallback(
    async (request: CadernoRequest): Promise<Caderno> => {
      ensureOperationAvailable()

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'create' })

      const normalizedRequest = normalizeRequest(request)

      try {
        // Registra os IDs existentes antes de enviar o cadastro.
        // Se a consulta falhar, o POST não será enviado.
        const existing = await requestGet<Caderno[]>('/api/cadernos')

        if (!Array.isArray(existing)) {
          throw new Error(
            'Não foi possível verificar a lista de cadernos de estudo. O cadastro não foi enviado.',
          )
        }

        pendingMutationRef.current = {
          mode: 'create',
          request: normalizedRequest,
          baselineIds: new Set(existing.map((caderno) => caderno.id)),
        }

        const caderno = await requestPost<Caderno, CadernoRequest>(
          '/api/cadernos',
          normalizedRequest,
        )

        await finishConfirmed(
          'create',
          'O caderno de estudo foi cadastrado, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
          {
            status: 'success',
            mode: 'create',
            caderno,
            message: 'Caderno de estudo cadastrado.',
          },
        )

        return caderno
      } catch (error: unknown) {
        if (error instanceof MutationSyncError) throw error

        if (
          pendingMutationRef.current !== null &&
          isUncertainFailure(error)
        ) {
          setState({
            status: 'uncertain',
            mode: 'create',
            requested: normalizedRequest,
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
              'Não foi possível cadastrar o caderno de estudo.',
            ),
          })
        }

        throw error
      } finally {
        submissionInProgressRef.current = false
        setIsSubmitting(false)
      }
    },
    [ensureOperationAvailable, finishConfirmed, requestGet, requestPost],
  )

  const updateCaderno = useCallback(
    async (
      id: number,
      request: CadernoRequest,
    ): Promise<Caderno> => {
      ensureOperationAvailable()

      if (!Number.isInteger(id) || id <= 0) {
        throw new Error(
          'Informe um identificador válido para o caderno de estudo.',
        )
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
        const caderno = await requestPut<Caderno, CadernoRequest>(
          `/api/cadernos/${id}`,
          normalizedRequest,
        )

        await finishConfirmed(
          'edit',
          'O caderno de estudo foi atualizado, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
          {
            status: 'success',
            mode: 'edit',
            caderno,
            message: 'Caderno de estudo atualizado.',
          },
        )

        return caderno
      } catch (error: unknown) {
        if (error instanceof MutationSyncError) throw error

        if (isUncertainFailure(error)) {
          setState({
            status: 'uncertain',
            mode: 'edit',
            requested: normalizedRequest,
            message:
              'Não foi possível confirmar o resultado da edição. Consulte o caderno de estudo antes de decidir o próximo passo.',
          })
        } else if (isNotFound(error)) {
          pendingMutationRef.current = null
          setState({
            status: 'not-found',
            message:
              'O caderno de estudo não foi encontrado. Atualize a lista.',
          })
        } else {
          pendingMutationRef.current = null
          setState({
            status: 'error',
            mode: 'edit',
            message: getErrorMessage(
              error,
              'Não foi possível atualizar o caderno de estudo.',
            ),
          })
        }

        throw error
      } finally {
        submissionInProgressRef.current = false
        setIsSubmitting(false)
      }
    },
    [ensureOperationAvailable, finishConfirmed, requestPut],
  )

  const deleteCaderno = useCallback(
    async (caderno: Caderno): Promise<void> => {
      ensureOperationAvailable()

      if (!Number.isInteger(caderno.id) || caderno.id <= 0) {
        throw new Error(
          'Informe um identificador válido para o caderno de estudo.',
        )
      }

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'delete' })

      pendingMutationRef.current = {
        mode: 'delete',
        id: caderno.id,
        titulo: caderno.titulo,
      }

      try {
        await requestDelete(`/api/cadernos/${caderno.id}`)

        await finishConfirmed(
          'delete',
          'O caderno de estudo foi excluído, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
          {
            status: 'deleted',
            cadernoId: caderno.id,
            titulo: caderno.titulo,
            message: 'Caderno de estudo excluído.',
          },
        )
      } catch (error: unknown) {
        if (error instanceof MutationSyncError) throw error

        if (isUncertainFailure(error)) {
          setState({
            status: 'uncertain',
            mode: 'delete',
            titulo: caderno.titulo,
            message:
              'Não foi possível confirmar o resultado da exclusão. Consulte o caderno de estudo antes de decidir o próximo passo.',
          })
        } else if (isNotFound(error)) {
          // Já não existe no servidor: a exclusão está aplicada,
          // mesmo sem o DELETE ter confirmado.
          await finishConfirmed(
            'delete',
            'O caderno de estudo já havia sido excluído, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'deleted',
              cadernoId: caderno.id,
              titulo: caderno.titulo,
              message:
                'O caderno de estudo não foi encontrado: ele já havia sido excluído.',
            },
          )
        } else {
          pendingMutationRef.current = null
          setState({
            status: 'error',
            mode: 'delete',
            message: getErrorMessage(
              error,
              'Não foi possível excluir o caderno de estudo.',
            ),
          })
        }

        if (!isNotFound(error)) throw error
      } finally {
        submissionInProgressRef.current = false
        setIsSubmitting(false)
      }
    },
    [ensureOperationAvailable, finishConfirmed, requestDelete],
  )

  const reconcile = useCallback(async (): Promise<boolean> => {
    if (submissionInProgressRef.current) {
      throw new Error(
        'Aguarde a operação de caderno de estudo em andamento antes de reconciliar.',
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
        const cadernos = await requestGet<Caderno[]>('/api/cadernos')

        if (!Array.isArray(cadernos)) {
          throw new Error(
            'A API retornou uma lista inválida de cadernos de estudo.',
          )
        }

        const candidates = cadernos.filter(
          (caderno) =>
            !pending.baselineIds.has(caderno.id) &&
            matchesRequest(caderno, pending.request),
        )

        if (candidates.length === 1) {
          setState({
            status: 'uncertain',
            mode: 'create',
            requested: pending.request,
            possibleMatch: candidates[0],
            message:
              'Foi encontrado um registro compatível. Não é possível confirmar que ele foi criado por esta requisição. Você pode optar por utilizar o registro existente.',
          })
        } else {
          setState({
            status: 'uncertain',
            mode: 'create',
            requested: pending.request,
            message:
              candidates.length === 0
                ? 'A lista ainda não confirmou o cadastro. A ausência do registro não comprova que a operação falhou.'
                : 'Foram encontrados vários cadastros novos com os mesmos dados. Não é possível identificar com segurança qual corresponde à operação.',
          })
        }

        return false
      }

      const current = await requestGet<Caderno>(
        `/api/cadernos/${pending.id}`,
      )

      if (current.id !== pending.id) {
        throw new Error(
          'A API retornou um caderno de estudo diferente do solicitado.',
        )
      }

      if (pending.mode === 'edit') {
        if (matchesRequest(current, pending.request)) {
          await finishConfirmed(
            'edit',
            'A edição do caderno de estudo foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'success',
              mode: 'edit',
              caderno: current,
              message:
                'Edição confirmada: os dados atuais já são os enviados.',
            },
          )

          return true
        }

        setState({
          status: 'uncertain',
          mode: 'edit',
          requested: pending.request,
          current,
          message:
            'O caderno de estudo existe, mas os dados atuais diferem dos enviados. Não repita a edição automaticamente; decida explicitamente como resolver.',
        })

        return false
      }

      setState({
        status: 'uncertain',
        mode: 'delete',
        titulo: pending.titulo,
        current,
        message:
          'O caderno de estudo ainda existe. A exclusão original pode ter sido aplicada depois desta consulta; decida explicitamente como resolver.',
      })

      return false
    } catch (error: unknown) {
      if (error instanceof MutationSyncError) throw error

      if (pending.mode !== 'create' && isNotFound(error)) {
        if (pending.mode === 'edit') {
          pendingMutationRef.current = null
          setState({
            status: 'not-found',
            message:
              'O caderno de estudo não foi encontrado durante a reconciliação. Atualize a lista.',
          })

          return true
        }

        await finishConfirmed(
          'delete',
          'A exclusão do caderno de estudo foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
          {
            status: 'deleted',
            cadernoId: pending.id,
            titulo: pending.titulo,
            message: 'Exclusão confirmada: o caderno de estudo não existe mais.',
          },
        )

        return true
      }

      // A consulta falhou: a pendência é preservada e qualquer
      // correspondência ou dado atual anterior é invalidado, para
      // nenhuma decisão ser tomada com base em consulta antiga.
      setState((previous) => ({
        status: 'uncertain',
        mode: pending.mode,
        requested:
          pending.mode === 'delete' ? undefined : pending.request,
        titulo: pending.mode === 'delete' ? pending.titulo : undefined,
        message:
          previous.status === 'uncertain'
            ? previous.message
            : 'A operação ainda não foi confirmada.',
        reconciliationError: getErrorMessage(
          error,
          'Não foi possível consultar os cadernos de estudo para reconciliar a operação.',
        ),
      }))

      throw error
    } finally {
      reconciliationInProgressRef.current = false
      setIsReconciling(false)
    }
  }, [finishConfirmed, requestGet])

  // Aceite explícito da possível correspondência: reconfirma na
  // lista, no momento da decisão, que o candidato continua
  // existindo, compatível e único. Se ele tiver mudado, sumido ou
  // deixado de ser único, a pendência é preservada sem encerrar o
  // acompanhamento com base em consulta antiga.
  const acceptPossibleMatch = useCallback(async (): Promise<boolean> => {
    const pending = pendingMutationRef.current

    if (
      pending?.mode !== 'create' ||
      submissionInProgressRef.current ||
      reconciliationInProgressRef.current ||
      state.status !== 'uncertain' ||
      state.mode !== 'create' ||
      !state.possibleMatch
    ) {
      return false
    }

    const acceptedId = state.possibleMatch.id

    reconciliationInProgressRef.current = true
    setIsReconciling(true)

    try {
      const cadernos = await requestGet<Caderno[]>('/api/cadernos')

      if (!Array.isArray(cadernos)) {
        throw new Error(
          'A API retornou uma lista inválida de cadernos de estudo.',
        )
      }

      const candidates = cadernos.filter(
        (caderno) =>
          !pending.baselineIds.has(caderno.id) &&
          matchesRequest(caderno, pending.request),
      )

      if (candidates.length === 1 && candidates[0].id === acceptedId) {
        pendingMutationRef.current = null
        setState({
          status: 'reconciled',
          caderno: candidates[0],
          message:
            'Você optou por utilizar o registro existente. Não foi possível determinar se ele foi criado pela requisição original.',
        })

        return true
      }

      setState({
        status: 'uncertain',
        mode: 'create',
        requested: pending.request,
        possibleMatch:
          candidates.length === 1 ? candidates[0] : undefined,
        message:
          candidates.length === 1
            ? 'O registro encontrado mudou desde a consulta anterior. Confira a nova correspondência antes de decidir.'
            : candidates.length === 0
              ? 'O registro encontrado não está mais na lista. A ausência não comprova que a operação original falhou.'
              : 'Foram encontrados vários cadastros novos com os mesmos dados. Não é possível identificar com segurança qual corresponde à operação.',
      })

      return false
    } catch (error: unknown) {
      setState((previous) => ({
        status: 'uncertain',
        mode: 'create',
        requested: pending.request,
        message:
          previous.status === 'uncertain'
            ? previous.message
            : 'A operação ainda não foi confirmada.',
        reconciliationError: `${getErrorMessage(
          error,
          'Não foi possível reconfirmar o registro encontrado.',
        )} Consulte a lista novamente antes de decidir.`,
      }))

      return false
    } finally {
      reconciliationInProgressRef.current = false
      setIsReconciling(false)
    }
  }, [requestGet, state])

  const stopTrackingUncertainMutation = useCallback((): boolean => {
    if (
      submissionInProgressRef.current ||
      reconciliationInProgressRef.current ||
      pendingMutationRef.current?.mode !== 'create' ||
      state.status !== 'uncertain'
    ) {
      return false
    }

    pendingMutationRef.current = null
    setState({ status: 'idle' })

    return true
  }, [state.status])

  // Decisões explícitas de edição/exclusão incertas. Todas exigem
  // uma consulta de reconciliação prévia que tenha encontrado o
  // registro (`current`) e fazem uma nova consulta individual
  // antes de resolver; qualquer falha preserva a pendência,
  // invalida o resultado anterior e exige nova consulta.
  const uncertainMode =
    state.status === 'uncertain' ? state.mode : null
  const uncertainCurrent =
    state.status === 'uncertain' ? state.current : undefined

  const runDecision = useCallback(
    async (
      mode: 'edit' | 'delete',
      decide: (
        pending: PendingEdit | PendingDelete,
      ) => Promise<boolean>,
    ): Promise<boolean> => {
      const pending = pendingMutationRef.current

      if (submissionInProgressRef.current) {
        throw new Error(
          'Aguarde a operação de caderno de estudo em andamento.',
        )
      }

      if (reconciliationInProgressRef.current) {
        throw new Error('Já existe uma reconciliação em andamento.')
      }

      if (
        !pending ||
        pending.mode !== mode ||
        uncertainMode !== mode ||
        !uncertainCurrent
      ) {
        throw new Error(
          'Consulte o caderno de estudo antes de decidir como resolver a operação.',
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
    [uncertainCurrent, uncertainMode],
  )

  const preservePendingAfterDecisionFailure = useCallback(
    (pending: PendingEdit | PendingDelete, error: unknown): false => {
      setState((previous) => ({
        status: 'uncertain',
        mode: pending.mode,
        requested: pending.mode === 'edit' ? pending.request : undefined,
        titulo: pending.mode === 'delete' ? pending.titulo : undefined,
        message:
          previous.status === 'uncertain'
            ? previous.message
            : 'A operação ainda não foi confirmada.',
        reconciliationError: `${getErrorMessage(
          error,
          'Não foi possível concluir a decisão.',
        )} Consulte o caderno de estudo novamente antes de decidir.`,
      }))

      return false
    },
    [],
  )

  const fetchCurrent = useCallback(
    async (pending: PendingEdit | PendingDelete): Promise<Caderno> => {
      const current = await requestGet<Caderno>(
        `/api/cadernos/${pending.id}`,
      )

      if (current.id !== pending.id) {
        throw new Error(
          'A API retornou um caderno de estudo diferente do solicitado.',
        )
      }

      return current
    },
    [requestGet],
  )

  const keepCurrentAfterUncertainEdit =
    useCallback(async (): Promise<boolean> => {
      return runDecision('edit', async (pending) => {
        if (pending.mode !== 'edit') return false

        try {
          const current = await fetchCurrent(pending)

          await finishConfirmed(
            'edit',
            'Você optou por usar os dados atuais do servidor, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'reconciled',
              caderno: current,
              message:
                'Você optou por usar os dados atuais do servidor. Nenhuma nova edição foi enviada; a requisição original ainda pode ser concluída depois pelo servidor.',
            },
          )

          return true
        } catch (error: unknown) {
          if (error instanceof MutationSyncError) throw error

          if (isNotFound(error)) {
            pendingMutationRef.current = null
            setState({
              status: 'not-found',
              message:
                'O caderno de estudo não foi encontrado. Atualize a lista.',
            })

            return true
          }

          return preservePendingAfterDecisionFailure(pending, error)
        }
      })
    }, [
      fetchCurrent,
      finishConfirmed,
      preservePendingAfterDecisionFailure,
      runDecision,
    ])

  const reapplyAfterUncertainEdit =
    useCallback(async (): Promise<boolean> => {
      return runDecision('edit', async (pending) => {
        if (pending.mode !== 'edit') return false

        try {
          const current = await fetchCurrent(pending)

          if (matchesRequest(current, pending.request)) {
            await finishConfirmed(
              'edit',
              'A edição do caderno de estudo foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
              {
                status: 'success',
                mode: 'edit',
                caderno: current,
                message:
                  'Os dados atuais já são os enviados; nenhuma nova edição foi enviada.',
              },
            )

            return true
          }

          const caderno = await requestPut<Caderno, CadernoRequest>(
            `/api/cadernos/${pending.id}`,
            pending.request,
          )

          await finishConfirmed(
            'edit',
            'O caderno de estudo foi atualizado, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'success',
              mode: 'edit',
              caderno,
              message: 'Alterações reaplicadas ao caderno de estudo.',
            },
          )

          return true
        } catch (error: unknown) {
          if (error instanceof MutationSyncError) throw error

          if (isNotFound(error)) {
            pendingMutationRef.current = null
            setState({
              status: 'not-found',
              message:
                'O caderno de estudo não foi encontrado. Atualize a lista.',
            })

            return true
          }

          return preservePendingAfterDecisionFailure(pending, error)
        }
      })
    }, [
      fetchCurrent,
      finishConfirmed,
      preservePendingAfterDecisionFailure,
      requestPut,
      runDecision,
    ])

  const keepAfterUncertainDelete =
    useCallback(async (): Promise<boolean> => {
      return runDecision('delete', async (pending) => {
        if (pending.mode !== 'delete') return false

        try {
          const current = await fetchCurrent(pending)

          await finishConfirmed(
            'delete',
            'Você optou por manter o caderno de estudo, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'reconciled',
              caderno: current,
              message:
                'Você optou por manter o caderno de estudo. Nenhuma nova exclusão foi enviada; a requisição original ainda pode ser concluída depois pelo servidor.',
            },
          )

          return true
        } catch (error: unknown) {
          if (error instanceof MutationSyncError) throw error

          if (isNotFound(error)) {
            await finishConfirmed(
              'delete',
              'A exclusão do caderno de estudo foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
              {
                status: 'deleted',
                cadernoId: pending.id,
                titulo: pending.titulo,
                message:
                  'Exclusão confirmada: o caderno de estudo não existe mais.',
              },
            )

            return true
          }

          return preservePendingAfterDecisionFailure(pending, error)
        }
      })
    }, [
      fetchCurrent,
      finishConfirmed,
      preservePendingAfterDecisionFailure,
      runDecision,
    ])

  const deleteAgainAfterUncertain =
    useCallback(async (): Promise<boolean> => {
      return runDecision('delete', async (pending) => {
        if (pending.mode !== 'delete') return false

        try {
          await fetchCurrent(pending)
          await requestDelete(`/api/cadernos/${pending.id}`)

          await finishConfirmed(
            'delete',
            'O caderno de estudo foi excluído, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'deleted',
              cadernoId: pending.id,
              titulo: pending.titulo,
              message: 'Caderno de estudo excluído.',
            },
          )

          return true
        } catch (error: unknown) {
          if (error instanceof MutationSyncError) throw error

          if (isNotFound(error)) {
            await finishConfirmed(
              'delete',
              'A exclusão do caderno de estudo foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
              {
                status: 'deleted',
                cadernoId: pending.id,
                titulo: pending.titulo,
                message:
                  'Exclusão confirmada: o caderno de estudo não existe mais.',
              },
            )

            return true
          }

          return preservePendingAfterDecisionFailure(pending, error)
        }
      })
    }, [
      fetchCurrent,
      finishConfirmed,
      preservePendingAfterDecisionFailure,
      requestDelete,
      runDecision,
    ])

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
    createCaderno,
    updateCaderno,
    deleteCaderno,
    reconcile,
    acceptPossibleMatch,
    stopTrackingUncertainMutation,
    keepCurrentAfterUncertainEdit,
    reapplyAfterUncertainEdit,
    keepAfterUncertainDelete,
    deleteAgainAfterUncertain,
    reset,
  }
}

export { reloadWarning as cadernoUncertainReloadWarning }
