import { useCallback, useRef, useState } from 'react'
import {
  apiDelete,
  apiGet,
  apiPost,
  apiPut,
  isHttpError,
} from '../../apiClient'
import { MutationSyncError } from '../shared/mutationOutcome'
import type { SecaoCaderno, SecaoCadernoRequest } from './cadernoTypes'

interface UseSecaoCadernoMutationsOptions {
  cadernoId: number
  apiGet?: typeof apiGet
  apiPost?: typeof apiPost
  apiPut?: typeof apiPut
  apiDelete?: typeof apiDelete
}

export type SecaoMutationMode = 'create' | 'edit' | 'delete'

export type SecaoMutationState =
  | { status: 'idle' }
  | { status: 'submitting'; mode: SecaoMutationMode }
  | {
      status: 'error'
      mode: SecaoMutationMode
      message: string
    }
  // Operação incerta acompanhada somente em memória, enquanto a
  // página permanecer montada. `possibleMatch` (cadastro) e
  // `current` (edição/exclusão) só existem após uma consulta de
  // reconciliação e são invalidados por qualquer falha posterior:
  // uma consulta antiga nunca autoriza uma decisão.
  | {
      status: 'uncertain'
      mode: SecaoMutationMode
      message: string
      reconciliationError?: string
      possibleMatch?: SecaoCaderno
      current?: SecaoCaderno
      requested?: SecaoCadernoRequest
      titulo?: string
    }
  | {
      status: 'success'
      mode: 'create' | 'edit'
      secao: SecaoCaderno
      message: string
    }
  | {
      status: 'reconciled'
      secao: SecaoCaderno
      message: string
    }
  | {
      status: 'deleted'
      secaoId: number
      titulo: string
      message: string
    }
  | {
      status: 'sync-failed'
      mode: SecaoMutationMode
      message: string
    }
  | {
      status: 'not-found'
      message: string
    }

interface PendingCreate {
  mode: 'create'
  request: SecaoCadernoRequest
  baselineIds: Set<number>
}

interface PendingEdit {
  mode: 'edit'
  id: number
  request: SecaoCadernoRequest
}

interface PendingDelete {
  mode: 'delete'
  id: number
  titulo: string
}

type PendingMutation = PendingCreate | PendingEdit | PendingDelete

// Resultado explícito das operações que podem encerrar uma
// exclusão: `deletedSecaoId` só é preenchido quando a inexistência
// da seção foi confirmada (exclusão normal, reconciliação,
// excluir novamente ou manter com consulta individual 404), para o
// chamador limpar a seleção somente se ela for a seção excluída,
// sem depender do estado React (que pode estar desatualizado) nem
// do nome da decisão tomada.
export interface SecaoMutationOutcome {
  resolved: boolean
  deletedSecaoId: number | null
}

const unresolvedOutcome: SecaoMutationOutcome = {
  resolved: false,
  deletedSecaoId: null,
}

function resolvedOutcome(
  deletedSecaoId: number | null = null,
): SecaoMutationOutcome {
  return { resolved: true, deletedSecaoId }
}

interface UseSecaoCadernoMutationsReturn {
  state: SecaoMutationState
  isSubmitting: boolean
  isReconciling: boolean
  createSecao: (request: SecaoCadernoRequest) => Promise<SecaoCaderno>
  updateSecao: (
    id: number,
    request: SecaoCadernoRequest,
  ) => Promise<SecaoCaderno>
  deleteSecao: (secao: SecaoCaderno) => Promise<SecaoMutationOutcome>
  reconcile: () => Promise<SecaoMutationOutcome>
  acceptPossibleMatch: () => Promise<SecaoMutationOutcome>
  stopTrackingUncertainMutation: () => SecaoMutationOutcome
  keepCurrentAfterUncertainEdit: () => Promise<SecaoMutationOutcome>
  reapplyAfterUncertainEdit: () => Promise<SecaoMutationOutcome>
  keepAfterUncertainDelete: () => Promise<SecaoMutationOutcome>
  deleteAgainAfterUncertain: () => Promise<SecaoMutationOutcome>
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

function normalizeRequest(
  request: SecaoCadernoRequest,
): SecaoCadernoRequest {
  return { titulo: request.titulo.trim() }
}

function matchesRequest(
  secao: SecaoCaderno,
  request: SecaoCadernoRequest,
): boolean {
  return secao.titulo.trim() === normalizeRequest(request).titulo
}

const reloadWarning =
  'Recarregar a página encerra este acompanhamento local, mas não cancela a requisição original nem desfaz uma eventual alteração já aplicada no servidor.'

export function useSecaoCadernoMutations({
  cadernoId,
  apiGet: requestGet = apiGet,
  apiPost: requestPost = apiPost,
  apiPut: requestPut = apiPut,
  apiDelete: requestDelete = apiDelete,
}: UseSecaoCadernoMutationsOptions): UseSecaoCadernoMutationsReturn {
  const secoesPath = `/api/cadernos/${cadernoId}/secoes`
  const [state, setState] = useState<SecaoMutationState>({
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
        'Já existe uma operação de seção em andamento.',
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
    const secoes = await requestGet<SecaoCaderno[]>(secoesPath)

    if (!Array.isArray(secoes)) {
      throw new Error(
        'A API retornou uma lista inválida de seções do caderno.',
      )
    }
  }, [requestGet, secoesPath])

  const finishConfirmed = useCallback(
    async (
      mode: SecaoMutationMode,
      syncMessage: string,
      confirmedState: SecaoMutationState,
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

  // Como finishConfirmed, mas devolve o resultado explícito em vez
  // de lançar MutationSyncError: mesmo se a lista não atualizar, a
  // operação está confirmada e o chamador precisa saber qual seção
  // foi efetivamente excluída (se alguma) para ajustar a seleção.
  const finishConfirmedOutcome = useCallback(
    async (
      mode: SecaoMutationMode,
      syncMessage: string,
      confirmedState: SecaoMutationState,
      deletedSecaoId: number | null = null,
    ): Promise<SecaoMutationOutcome> => {
      try {
        await finishConfirmed(mode, syncMessage, confirmedState)
      } catch (error: unknown) {
        if (error instanceof MutationSyncError) {
          return resolvedOutcome(deletedSecaoId)
        }

        throw error
      }

      return resolvedOutcome(deletedSecaoId)
    },
    [finishConfirmed],
  )

  const createSecao = useCallback(
    async (request: SecaoCadernoRequest): Promise<SecaoCaderno> => {
      ensureOperationAvailable()

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'create' })

      const normalizedRequest = normalizeRequest(request)

      try {
        // Registra os IDs existentes antes de enviar o cadastro.
        // Se a consulta falhar, o POST não será enviado.
        const existing = await requestGet<SecaoCaderno[]>(secoesPath)

        if (!Array.isArray(existing)) {
          throw new Error(
            'Não foi possível verificar a lista de seções do caderno. O cadastro não foi enviado.',
          )
        }

        pendingMutationRef.current = {
          mode: 'create',
          request: normalizedRequest,
          baselineIds: new Set(existing.map((secao) => secao.id)),
        }

        const secao = await requestPost<SecaoCaderno, SecaoCadernoRequest>(
          secoesPath,
          normalizedRequest,
        )

        await finishConfirmed(
          'create',
          'A seção foi cadastrada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
          {
            status: 'success',
            mode: 'create',
            secao,
            message: 'Seção cadastrada.',
          },
        )

        return secao
      } catch (error: unknown) {
        if (error instanceof MutationSyncError) throw error

        if (isNotFound(error)) {
          pendingMutationRef.current = null
          setState({
            status: 'not-found',
            message:
              'O caderno de estudo não foi encontrado. Volte à lista de cadernos e atualize.',
          })
        } else if (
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
              'Não foi possível cadastrar a seção.',
            ),
          })
        }

        throw error
      } finally {
        submissionInProgressRef.current = false
        setIsSubmitting(false)
      }
    },
    [ensureOperationAvailable, finishConfirmed, requestGet, requestPost, secoesPath],
  )

  const updateSecao = useCallback(
    async (
      id: number,
      request: SecaoCadernoRequest,
    ): Promise<SecaoCaderno> => {
      ensureOperationAvailable()

      if (!Number.isInteger(id) || id <= 0) {
        throw new Error(
          'Informe um identificador válido para a seção.',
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
        const secao = await requestPut<SecaoCaderno, SecaoCadernoRequest>(
          `${secoesPath}/${id}`,
          normalizedRequest,
        )

        await finishConfirmed(
          'edit',
          'A seção foi atualizada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
          {
            status: 'success',
            mode: 'edit',
            secao,
            message: 'Seção atualizada.',
          },
        )

        return secao
      } catch (error: unknown) {
        if (error instanceof MutationSyncError) throw error

        if (isUncertainFailure(error)) {
          setState({
            status: 'uncertain',
            mode: 'edit',
            requested: normalizedRequest,
            message:
              'Não foi possível confirmar o resultado da edição. Consulte a seção antes de decidir o próximo passo.',
          })
        } else if (isNotFound(error)) {
          pendingMutationRef.current = null
          setState({
            status: 'not-found',
            message:
              'A seção ou o caderno não foi encontrado. Atualize a lista de seções.',
          })
        } else {
          pendingMutationRef.current = null
          setState({
            status: 'error',
            mode: 'edit',
            message: getErrorMessage(
              error,
              'Não foi possível atualizar a seção.',
            ),
          })
        }

        throw error
      } finally {
        submissionInProgressRef.current = false
        setIsSubmitting(false)
      }
    },
    [ensureOperationAvailable, finishConfirmed, requestPut, secoesPath],
  )

  const deleteSecao = useCallback(
    async (secao: SecaoCaderno): Promise<SecaoMutationOutcome> => {
      ensureOperationAvailable()

      if (!Number.isInteger(secao.id) || secao.id <= 0) {
        throw new Error(
          'Informe um identificador válido para a seção.',
        )
      }

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'delete' })

      pendingMutationRef.current = {
        mode: 'delete',
        id: secao.id,
        titulo: secao.titulo,
      }

      try {
        await requestDelete(`${secoesPath}/${secao.id}`)

        return await finishConfirmedOutcome(
          'delete',
          'A seção foi excluída, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
          {
            status: 'deleted',
            secaoId: secao.id,
            titulo: secao.titulo,
            message: 'Seção excluída.',
          },
          secao.id,
        )
      } catch (error: unknown) {
        if (isUncertainFailure(error)) {
          setState({
            status: 'uncertain',
            mode: 'delete',
            titulo: secao.titulo,
            message:
              'Não foi possível confirmar o resultado da exclusão. Consulte a seção antes de decidir o próximo passo.',
          })
        } else if (isNotFound(error)) {
          // Já não existe no servidor: a exclusão está aplicada,
          // mesmo sem o DELETE ter confirmado.
          return await finishConfirmedOutcome(
            'delete',
            'A seção já havia sido excluída, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'deleted',
              secaoId: secao.id,
              titulo: secao.titulo,
              message:
                'A seção não foi encontrada: ela já havia sido excluída.',
            },
            secao.id,
          )
        } else {
          pendingMutationRef.current = null
          setState({
            status: 'error',
            mode: 'delete',
            message: getErrorMessage(
              error,
              'Não foi possível excluir a seção.',
            ),
          })
        }

        throw error
      } finally {
        submissionInProgressRef.current = false
        setIsSubmitting(false)
      }
    },
    [ensureOperationAvailable, finishConfirmedOutcome, requestDelete, secoesPath],
  )

  const reconcile = useCallback(async (): Promise<SecaoMutationOutcome> => {
    if (submissionInProgressRef.current) {
      throw new Error(
        'Aguarde a operação de seção em andamento antes de reconciliar.',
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
        const secoes = await requestGet<SecaoCaderno[]>(secoesPath)

        if (!Array.isArray(secoes)) {
          throw new Error(
            'A API retornou uma lista inválida de seções do caderno.',
          )
        }

        const candidates = secoes.filter(
          (secao) =>
            !pending.baselineIds.has(secao.id) &&
            matchesRequest(secao, pending.request),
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

        return unresolvedOutcome
      }

      const current = await requestGet<SecaoCaderno>(
        `${secoesPath}/${pending.id}`,
      )

      if (current.id !== pending.id) {
        throw new Error(
          'A API retornou uma seção diferente da solicitada.',
        )
      }

      if (pending.mode === 'edit') {
        if (matchesRequest(current, pending.request)) {
          return await finishConfirmedOutcome(
            'edit',
            'A edição da seção foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'success',
              mode: 'edit',
              secao: current,
              message:
                'Edição confirmada: os dados atuais já são os enviados.',
            },
          )
        }

        setState({
          status: 'uncertain',
          mode: 'edit',
          requested: pending.request,
          current,
          message:
            'A seção existe, mas os dados atuais diferem dos enviados. Não repita a edição automaticamente; decida explicitamente como resolver.',
        })

        return unresolvedOutcome
      }

      setState({
        status: 'uncertain',
        mode: 'delete',
        titulo: pending.titulo,
        current,
        message:
          'A seção ainda existe. A exclusão original pode ter sido aplicada depois desta consulta; decida explicitamente como resolver.',
      })

      return unresolvedOutcome
    } catch (error: unknown) {

      if (isNotFound(error)) {
        if (pending.mode === 'create') {
          // Na consulta da lista, 404 só significa caderno
          // inexistente: o candidato nunca vai aparecer, então o
          // acompanhamento é encerrado em vez de ficar pendente.
          pendingMutationRef.current = null
          setState({
            status: 'not-found',
            message:
              'O caderno de estudo não foi encontrado. Volte à lista de cadernos e atualize.',
          })

          return resolvedOutcome()
        }

        if (pending.mode === 'edit') {
          pendingMutationRef.current = null
          setState({
            status: 'not-found',
            message:
              'A seção ou o caderno não foi encontrado durante a reconciliação. Atualize a lista de seções.',
          })

          return resolvedOutcome()
        }

        // Consulta individual 404 na exclusão incerta confirma a
        // inexistência: o ID excluído é o da operação pendente.
        return await finishConfirmedOutcome(
          'delete',
          'A exclusão da seção foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
          {
            status: 'deleted',
            secaoId: pending.id,
            titulo: pending.titulo,
            message: 'Exclusão confirmada: a seção não existe mais.',
          },
          pending.id,
        )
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
          'Não foi possível consultar as seções do caderno para reconciliar a operação.',
        ),
      }))

      throw error
    } finally {
      reconciliationInProgressRef.current = false
      setIsReconciling(false)
    }
  }, [finishConfirmedOutcome, requestGet, secoesPath])

  // Aceite explícito da possível correspondência: reconfirma na
  // lista, no momento da decisão, que o candidato continua
  // existindo, compatível e único. Se ele tiver mudado, sumido ou
  // deixado de ser único, a pendência é preservada sem encerrar o
  // acompanhamento com base em consulta antiga.
  const acceptPossibleMatch = useCallback(async (): Promise<SecaoMutationOutcome> => {
    const pending = pendingMutationRef.current

    if (
      pending?.mode !== 'create' ||
      submissionInProgressRef.current ||
      reconciliationInProgressRef.current ||
      state.status !== 'uncertain' ||
      state.mode !== 'create' ||
      !state.possibleMatch
    ) {
      return unresolvedOutcome
    }

    const acceptedId = state.possibleMatch.id

    reconciliationInProgressRef.current = true
    setIsReconciling(true)

    try {
      const secoes = await requestGet<SecaoCaderno[]>(secoesPath)

      if (!Array.isArray(secoes)) {
        throw new Error(
          'A API retornou uma lista inválida de seções do caderno.',
        )
      }

      const candidates = secoes.filter(
        (secao) =>
          !pending.baselineIds.has(secao.id) &&
          matchesRequest(secao, pending.request),
      )

      if (candidates.length === 1 && candidates[0].id === acceptedId) {
        pendingMutationRef.current = null
        setState({
          status: 'reconciled',
          secao: candidates[0],
          message:
            'Você optou por utilizar o registro existente. Não foi possível determinar se ele foi criado pela requisição original.',
        })

        return resolvedOutcome()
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

      return unresolvedOutcome
    } catch (error: unknown) {
      if (isNotFound(error)) {
        // Na consulta da lista, 404 só significa caderno
        // inexistente: encerra o acompanhamento.
        pendingMutationRef.current = null
        setState({
          status: 'not-found',
          message:
            'O caderno de estudo não foi encontrado. Volte à lista de cadernos e atualize.',
        })

        return resolvedOutcome()
      }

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

      return unresolvedOutcome
    } finally {
      reconciliationInProgressRef.current = false
      setIsReconciling(false)
    }
  }, [requestGet, secoesPath, state])

  const stopTrackingUncertainMutation = useCallback((): SecaoMutationOutcome => {
    if (
      submissionInProgressRef.current ||
      reconciliationInProgressRef.current ||
      pendingMutationRef.current?.mode !== 'create' ||
      state.status !== 'uncertain'
    ) {
      return unresolvedOutcome
    }

    pendingMutationRef.current = null
    setState({ status: 'idle' })

    return resolvedOutcome()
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
      ) => Promise<SecaoMutationOutcome>,
    ): Promise<SecaoMutationOutcome> => {
      const pending = pendingMutationRef.current

      if (submissionInProgressRef.current) {
        throw new Error(
          'Aguarde a operação de seção em andamento.',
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
          'Consulte a seção antes de decidir como resolver a operação.',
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
    (pending: PendingEdit | PendingDelete, error: unknown): SecaoMutationOutcome => {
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
        )} Consulte a seção novamente antes de decidir.`,
      }))

      return unresolvedOutcome
    },
    [],
  )

  const fetchCurrent = useCallback(
    async (pending: PendingEdit | PendingDelete): Promise<SecaoCaderno> => {
      const current = await requestGet<SecaoCaderno>(
        `${secoesPath}/${pending.id}`,
      )

      if (current.id !== pending.id) {
        throw new Error(
          'A API retornou uma seção diferente da solicitada.',
        )
      }

      return current
    },
    [requestGet, secoesPath],
  )

  const keepCurrentAfterUncertainEdit =
    useCallback(async (): Promise<SecaoMutationOutcome> => {
      return runDecision('edit', async (pending) => {
        if (pending.mode !== 'edit') return unresolvedOutcome

        try {
          const current = await fetchCurrent(pending)

          return await finishConfirmedOutcome(
            'edit',
            'Você optou por usar os dados atuais do servidor, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'reconciled',
              secao: current,
              message:
                'Você optou por usar os dados atuais do servidor. Nenhuma nova edição foi enviada; a requisição original ainda pode ser concluída depois pelo servidor.',
            },
          )
        } catch (error: unknown) {
          if (isNotFound(error)) {
            pendingMutationRef.current = null
            setState({
              status: 'not-found',
              message:
                'A seção ou o caderno não foi encontrado. Atualize a lista de seções.',
            })

            return resolvedOutcome()
          }

          return preservePendingAfterDecisionFailure(pending, error)
        }
      })
    }, [
      fetchCurrent,
      finishConfirmedOutcome,
      preservePendingAfterDecisionFailure,
      runDecision,
    ])

  const reapplyAfterUncertainEdit =
    useCallback(async (): Promise<SecaoMutationOutcome> => {
      return runDecision('edit', async (pending) => {
        if (pending.mode !== 'edit') return unresolvedOutcome

        try {
          const current = await fetchCurrent(pending)

          if (matchesRequest(current, pending.request)) {
            return await finishConfirmedOutcome(
              'edit',
              'A edição da seção foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
              {
                status: 'success',
                mode: 'edit',
                secao: current,
                message:
                  'Os dados atuais já são os enviados; nenhuma nova edição foi enviada.',
              },
            )
          }

          const secao = await requestPut<SecaoCaderno, SecaoCadernoRequest>(
            `${secoesPath}/${pending.id}`,
            pending.request,
          )

          return await finishConfirmedOutcome(
            'edit',
            'A seção foi atualizada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'success',
              mode: 'edit',
              secao,
              message: 'Alterações reaplicadas à seção.',
            },
          )
        } catch (error: unknown) {
          if (isNotFound(error)) {
            pendingMutationRef.current = null
            setState({
              status: 'not-found',
              message:
                'A seção ou o caderno não foi encontrado. Atualize a lista de seções.',
            })

            return resolvedOutcome()
          }

          return preservePendingAfterDecisionFailure(pending, error)
        }
      })
    }, [
      fetchCurrent,
      finishConfirmedOutcome,
      preservePendingAfterDecisionFailure,
      requestPut,
      runDecision,
      secoesPath,
    ])

  const keepAfterUncertainDelete =
    useCallback(async (): Promise<SecaoMutationOutcome> => {
      return runDecision('delete', async (pending) => {
        if (pending.mode !== 'delete') return unresolvedOutcome

        try {
          const current = await fetchCurrent(pending)

          return await finishConfirmedOutcome(
            'delete',
            'Você optou por manter a seção, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'reconciled',
              secao: current,
              message:
                'Você optou por manter a seção. Nenhuma nova exclusão foi enviada; a requisição original ainda pode ser concluída depois pelo servidor.',
            },
            null,
          )
        } catch (error: unknown) {
          if (isNotFound(error)) {
            return await finishConfirmedOutcome(
              'delete',
              'A exclusão da seção foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
              {
                status: 'deleted',
                secaoId: pending.id,
                titulo: pending.titulo,
                message:
                  'Exclusão confirmada: a seção não existe mais.',
              },
              pending.id,
            )
          }

          return preservePendingAfterDecisionFailure(pending, error)
        }
      })
    }, [
      fetchCurrent,
      finishConfirmedOutcome,
      preservePendingAfterDecisionFailure,
      runDecision,
    ])

  const deleteAgainAfterUncertain =
    useCallback(async (): Promise<SecaoMutationOutcome> => {
      return runDecision('delete', async (pending) => {
        if (pending.mode !== 'delete') return unresolvedOutcome

        try {
          await fetchCurrent(pending)
          await requestDelete(`${secoesPath}/${pending.id}`)

          return await finishConfirmedOutcome(
            'delete',
            'A seção foi excluída, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'deleted',
              secaoId: pending.id,
              titulo: pending.titulo,
              message: 'Seção excluída.',
            },
            pending.id,
          )
        } catch (error: unknown) {
          if (isNotFound(error)) {
            return await finishConfirmedOutcome(
              'delete',
              'A exclusão da seção foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
              {
                status: 'deleted',
                secaoId: pending.id,
                titulo: pending.titulo,
                message:
                  'Exclusão confirmada: a seção não existe mais.',
              },
              pending.id,
            )
          }

          return preservePendingAfterDecisionFailure(pending, error)
        }
      })
    }, [
      fetchCurrent,
      finishConfirmedOutcome,
      preservePendingAfterDecisionFailure,
      requestDelete,
      runDecision,
      secoesPath,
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
    createSecao,
    updateSecao,
    deleteSecao,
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

export { reloadWarning as secaoUncertainReloadWarning }
