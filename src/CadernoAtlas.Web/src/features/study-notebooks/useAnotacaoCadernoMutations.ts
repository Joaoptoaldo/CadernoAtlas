import { useCallback, useRef, useState } from 'react'
import {
  apiDelete,
  apiGet,
  apiPost,
  apiPut,
  isHttpError,
} from '../../apiClient'
import type {
  AnotacaoCaderno,
  AnotacaoCadernoRequest,
  AnotacaoCadernoResumo,
} from './cadernoTypes'

interface UseAnotacaoCadernoMutationsOptions {
  cadernoId: number
  apiGet?: typeof apiGet
  apiPost?: typeof apiPost
  apiPut?: typeof apiPut
  apiDelete?: typeof apiDelete
}

export type AnotacaoMutationMode = 'create' | 'edit' | 'delete'

export type AnotacaoMutationState =
  | { status: 'idle' }
  | { status: 'submitting'; mode: AnotacaoMutationMode }
  | { status: 'error'; mode: AnotacaoMutationMode; message: string }
  // Operação incerta acompanhada somente em memória. `possibleMatch`
  // (cadastro, resumo da lista) e `current` (edição/exclusão, anotação
  // completa) só existem após consulta de reconciliação e são
  // invalidados por qualquer falha posterior.
  | {
      status: 'uncertain'
      mode: AnotacaoMutationMode
      message: string
      reconciliationError?: string
      possibleMatch?: AnotacaoCadernoResumo
      current?: AnotacaoCaderno
      requested?: AnotacaoCadernoRequest
      titulo?: string
    }
  | {
      status: 'success'
      mode: 'create' | 'edit'
      anotacao: AnotacaoCaderno
      message: string
    }
  | {
      status: 'reconciled'
      anotacao: AnotacaoCadernoResumo
      message: string
    }
  | {
      status: 'deleted'
      anotacaoId: number
      titulo: string
      message: string
    }
  | {
      status: 'sync-failed'
      mode: AnotacaoMutationMode
      message: string
    }
  | { status: 'not-found'; message: string }

interface PendingCreate {
  mode: 'create'
  secaoId: number
  request: AnotacaoCadernoRequest
  baselineIds: Set<number>
}

interface PendingEdit {
  mode: 'edit'
  secaoId: number
  id: number
  request: AnotacaoCadernoRequest
}

interface PendingDelete {
  mode: 'delete'
  secaoId: number
  id: number
  titulo: string
}

type PendingMutation = PendingCreate | PendingEdit | PendingDelete

// Resultado explícito: `anotacaoId` identifica a anotação criada,
// aceita ou editada para o chamador selecioná-la; `deletedAnotacaoId`
// só é preenchido com a inexistência confirmada na exclusão, para
// limpar a seleção somente se ela for a anotação excluída;
// `unavailableAnotacaoId` identifica a anotação de uma edição que
// retornou 404 (a rota também responde 404 se a seção ou o
// caderno não existe, então não é confirmação de exclusão física):
// o contexto de consulta não está mais disponível e a seleção
// correspondente deve ser invalidada sem depender do refresh da
// lista. Falha apenas ao atualizar a lista após confirmação
// (MutationSyncError interno) também resolve com o resultado, sem
// repetir a mutação.
export interface AnotacaoMutationOutcome {
  resolved: boolean
  anotacaoId: number | null
  deletedAnotacaoId: number | null
  unavailableAnotacaoId: number | null
}

const unresolvedOutcome: AnotacaoMutationOutcome = {
  resolved: false,
  anotacaoId: null,
  deletedAnotacaoId: null,
  unavailableAnotacaoId: null,
}

function resolvedOutcome(
  anotacaoId: number | null = null,
  deletedAnotacaoId: number | null = null,
  unavailableAnotacaoId: number | null = null,
): AnotacaoMutationOutcome {
  return { resolved: true, anotacaoId, deletedAnotacaoId, unavailableAnotacaoId }
}

interface UseAnotacaoCadernoMutationsReturn {
  state: AnotacaoMutationState
  isSubmitting: boolean
  isReconciling: boolean
  createAnotacao: (
    secaoId: number,
    request: AnotacaoCadernoRequest,
  ) => Promise<AnotacaoMutationOutcome>
  updateAnotacao: (
    secaoId: number,
    id: number,
    request: AnotacaoCadernoRequest,
  ) => Promise<AnotacaoMutationOutcome>
  deleteAnotacao: (
    secaoId: number,
    anotacao: AnotacaoCadernoResumo,
  ) => Promise<AnotacaoMutationOutcome>
  reconcile: () => Promise<AnotacaoMutationOutcome>
  acceptPossibleMatch: () => Promise<AnotacaoMutationOutcome>
  stopTrackingUncertainMutation: () => AnotacaoMutationOutcome
  keepCurrentAfterUncertainEdit: () => Promise<AnotacaoMutationOutcome>
  reapplyAfterUncertainEdit: () => Promise<AnotacaoMutationOutcome>
  keepAfterUncertainDelete: () => Promise<AnotacaoMutationOutcome>
  deleteAgainAfterUncertain: () => Promise<AnotacaoMutationOutcome>
  reset: () => void
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

function isUncertainFailure(error: unknown): boolean {
  if (!isHttpError(error)) return true
  return error.status === 408 || error.status === 429 || error.status >= 500
}

function isNotFound(error: unknown): boolean {
  return isHttpError(error) && error.status === 404
}

// Espaços segundo o .NET (char.IsWhiteSpace, usado por
// string.Trim e string.IsNullOrWhiteSpace na API): U+0009–U+000D,
// U+0020, U+0085, U+00A0, U+1680, U+2000–U+200A, U+2028, U+2029,
// U+202F, U+205F e U+3000. Difere do trim() do JavaScript: o
// .NET considera U+0085 (NEL) espaço e o JavaScript não; o
// JavaScript remove U+FEFF e o .NET não o considera espaço.
// Funções compartilhadas com o formulário para a validação local
// e a comparação de payloads seguirem a mesma semântica da API.
const dotNetWhitespace =
  '[\\u0009-\\u000D\\u0020\\u0085\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000]'
const leadingDotNetWhitespace = new RegExp(`^${dotNetWhitespace}+`)
const trailingDotNetWhitespace = new RegExp(`${dotNetWhitespace}+$`)
const onlyDotNetWhitespace = new RegExp(`^${dotNetWhitespace}*$`)

// Equivalente a string.Trim() do .NET para o título.
export function trimDotNetWhitespace(value: string): string {
  return value
    .replace(leadingDotNetWhitespace, '')
    .replace(trailingDotNetWhitespace, '')
}

// Equivalente a string.IsNullOrWhiteSpace() do .NET (sem o null,
// que o tipo string já exclui): vazio ou só espaços do .NET.
export function isDotNetWhitespaceOnly(value: string): boolean {
  return onlyDotNetWhitespace.test(value)
}

// Título aparado como no contrato; o Markdown é preservado
// exatamente como digitado, sem trim.
function normalizeRequest(
  request: AnotacaoCadernoRequest,
): AnotacaoCadernoRequest {
  return {
    titulo: trimDotNetWhitespace(request.titulo),
    conteudoMarkdown: request.conteudoMarkdown,
  }
}

function matchesRequest(
  anotacao: AnotacaoCaderno,
  request: AnotacaoCadernoRequest,
): boolean {
  const normalized = normalizeRequest(request)
  return (
    trimDotNetWhitespace(anotacao.titulo) === normalized.titulo &&
    anotacao.conteudoMarkdown === normalized.conteudoMarkdown
  )
}

const reloadWarning =
  'Recarregar a página encerra este acompanhamento local, mas não cancela a requisição original nem desfaz uma eventual alteração já aplicada no servidor.'

export function useAnotacaoCadernoMutations({
  cadernoId,
  apiGet: requestGet = apiGet,
  apiPost: requestPost = apiPost,
  apiPut: requestPut = apiPut,
  apiDelete: requestDelete = apiDelete,
}: UseAnotacaoCadernoMutationsOptions): UseAnotacaoCadernoMutationsReturn {
  const [state, setState] = useState<AnotacaoMutationState>({
    status: 'idle',
  })
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isReconciling, setIsReconciling] = useState(false)

  const submissionInProgressRef = useRef(false)
  const reconciliationInProgressRef = useRef(false)
  const pendingMutationRef = useRef<PendingMutation | null>(null)

  const anotacoesPath = useCallback(
    (secaoId: number) =>
      `/api/cadernos/${cadernoId}/secoes/${secaoId}/anotacoes`,
    [cadernoId],
  )

  const ensureOperationAvailable = useCallback(() => {
    if (submissionInProgressRef.current) {
      throw new Error('Já existe uma operação de anotação em andamento.')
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

  const assertContext = useCallback(
    (
      anotacao: AnotacaoCadernoResumo,
      secaoId: number,
      id?: number,
    ): void => {
      if (
        anotacao.cadernoId !== cadernoId ||
        anotacao.secaoCadernoId !== secaoId ||
        (id !== undefined && anotacao.id !== id)
      ) {
        throw new Error('A API retornou uma anotação diferente da solicitada.')
      }
    },
    [cadernoId],
  )

  const fetchList = useCallback(
    async (secaoId: number): Promise<AnotacaoCadernoResumo[]> => {
      const anotacoes = await requestGet<AnotacaoCadernoResumo[]>(
        anotacoesPath(secaoId),
      )
      if (!Array.isArray(anotacoes)) {
        throw new Error(
          'A API retornou uma lista inválida de anotações da seção.',
        )
      }
      return anotacoes.filter(
        (anotacao) =>
          anotacao.cadernoId === cadernoId &&
          anotacao.secaoCadernoId === secaoId,
      )
    },
    [anotacoesPath, cadernoId, requestGet],
  )

  // Mutação confirmada: confere se a lista pode ser atualizada. Se
  // a consulta falhar, nada é repetido; o estado vira sync-failed e
  // o resultado explícito continua resolvido para o chamador
  // ajustar seleção/formulário sem reenviar a operação.
  const finishConfirmed = useCallback(
    async (
      mode: AnotacaoMutationMode,
      secaoId: number,
      syncMessage: string,
      confirmedState: AnotacaoMutationState,
      outcome: AnotacaoMutationOutcome,
    ): Promise<AnotacaoMutationOutcome> => {
      pendingMutationRef.current = null
      try {
        await fetchList(secaoId)
      } catch {
        setState({ status: 'sync-failed', mode, message: syncMessage })
        return outcome
      }
      setState(confirmedState)
      return outcome
    },
    [fetchList],
  )

  const createAnotacao = useCallback(
    async (
      secaoId: number,
      request: AnotacaoCadernoRequest,
    ): Promise<AnotacaoMutationOutcome> => {
      ensureOperationAvailable()
      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'create' })
      const normalizedRequest = normalizeRequest(request)

      try {
        // IDs existentes antes do cadastro; se a consulta falhar,
        // o POST não é enviado.
        const existing = await fetchList(secaoId)
        pendingMutationRef.current = {
          mode: 'create',
          secaoId,
          request: normalizedRequest,
          baselineIds: new Set(existing.map((anotacao) => anotacao.id)),
        }

        const anotacao = await requestPost<
          AnotacaoCaderno,
          AnotacaoCadernoRequest
        >(anotacoesPath(secaoId), normalizedRequest)
        assertContext(anotacao, secaoId)

        return await finishConfirmed(
          'create',
          secaoId,
          'A anotação foi cadastrada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
          {
            status: 'success',
            mode: 'create',
            anotacao,
            message: 'Anotação cadastrada.',
          },
          resolvedOutcome(anotacao.id),
        )
      } catch (error: unknown) {
        if (isNotFound(error)) {
          pendingMutationRef.current = null
          setState({
            status: 'not-found',
            message:
              'A seção ou o caderno não foi encontrado. Atualize a lista de seções.',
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
              'Não foi possível cadastrar a anotação.',
            ),
          })
        }
        throw error
      } finally {
        submissionInProgressRef.current = false
        setIsSubmitting(false)
      }
    },
    [
      anotacoesPath,
      assertContext,
      ensureOperationAvailable,
      fetchList,
      finishConfirmed,
      requestPost,
    ],
  )

  const updateAnotacao = useCallback(
    async (
      secaoId: number,
      id: number,
      request: AnotacaoCadernoRequest,
    ): Promise<AnotacaoMutationOutcome> => {
      ensureOperationAvailable()
      if (!Number.isInteger(id) || id <= 0) {
        throw new Error('Informe um identificador válido para a anotação.')
      }
      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'edit' })
      const normalizedRequest = normalizeRequest(request)
      pendingMutationRef.current = {
        mode: 'edit',
        secaoId,
        id,
        request: normalizedRequest,
      }

      try {
        const anotacao = await requestPut<
          AnotacaoCaderno,
          AnotacaoCadernoRequest
        >(`${anotacoesPath(secaoId)}/${id}`, normalizedRequest)
        assertContext(anotacao, secaoId, id)

        return await finishConfirmed(
          'edit',
          secaoId,
          'A anotação foi atualizada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
          {
            status: 'success',
            mode: 'edit',
            anotacao,
            message: 'Anotação atualizada.',
          },
          resolvedOutcome(anotacao.id),
        )
      } catch (error: unknown) {
        if (isUncertainFailure(error)) {
          setState({
            status: 'uncertain',
            mode: 'edit',
            requested: normalizedRequest,
            message:
              'Não foi possível confirmar o resultado da edição. Consulte a anotação antes de decidir o próximo passo.',
          })
        } else if (isNotFound(error)) {
          // 404 na edição encerra o formulário e invalida a
          // seleção pelo outcome explícito, sem depender do
          // refresh da lista; não afirma exclusão física, pois a
          // seção ou o caderno também podem não existir.
          pendingMutationRef.current = null
          setState({
            status: 'not-found',
            message:
              'A anotação, a seção ou o caderno não foi encontrado. Atualize a lista de anotações.',
          })
          return resolvedOutcome(null, null, id)
        } else {
          pendingMutationRef.current = null
          setState({
            status: 'error',
            mode: 'edit',
            message: getErrorMessage(
              error,
              'Não foi possível atualizar a anotação.',
            ),
          })
        }
        throw error
      } finally {
        submissionInProgressRef.current = false
        setIsSubmitting(false)
      }
    },
    [
      anotacoesPath,
      assertContext,
      ensureOperationAvailable,
      finishConfirmed,
      requestPut,
    ],
  )

  const deleteAnotacao = useCallback(
    async (
      secaoId: number,
      anotacao: AnotacaoCadernoResumo,
    ): Promise<AnotacaoMutationOutcome> => {
      ensureOperationAvailable()
      if (!Number.isInteger(anotacao.id) || anotacao.id <= 0) {
        throw new Error('Informe um identificador válido para a anotação.')
      }
      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'delete' })
      pendingMutationRef.current = {
        mode: 'delete',
        secaoId,
        id: anotacao.id,
        titulo: anotacao.titulo,
      }

      try {
        await requestDelete(`${anotacoesPath(secaoId)}/${anotacao.id}`)
        return await finishConfirmed(
          'delete',
          secaoId,
          'A anotação foi excluída, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
          {
            status: 'deleted',
            anotacaoId: anotacao.id,
            titulo: anotacao.titulo,
            message: 'Anotação excluída.',
          },
          resolvedOutcome(null, anotacao.id),
        )
      } catch (error: unknown) {
        if (isUncertainFailure(error)) {
          setState({
            status: 'uncertain',
            mode: 'delete',
            titulo: anotacao.titulo,
            message:
              'Não foi possível confirmar o resultado da exclusão. Consulte a anotação antes de decidir o próximo passo.',
          })
        } else if (isNotFound(error)) {
          return await finishConfirmed(
            'delete',
            secaoId,
            'A anotação já havia sido excluída, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'deleted',
              anotacaoId: anotacao.id,
              titulo: anotacao.titulo,
              message:
                'A anotação não foi encontrada: ela já havia sido excluída.',
            },
            resolvedOutcome(null, anotacao.id),
          )
        } else {
          pendingMutationRef.current = null
          setState({
            status: 'error',
            mode: 'delete',
            message: getErrorMessage(
              error,
              'Não foi possível excluir a anotação.',
            ),
          })
        }
        throw error
      } finally {
        submissionInProgressRef.current = false
        setIsSubmitting(false)
      }
    },
    [anotacoesPath, ensureOperationAvailable, finishConfirmed, requestDelete],
  )

  const fetchCurrent = useCallback(
    async (pending: PendingEdit | PendingDelete): Promise<AnotacaoCaderno> => {
      const current = await requestGet<AnotacaoCaderno>(
        `${anotacoesPath(pending.secaoId)}/${pending.id}`,
      )
      assertContext(current, pending.secaoId, pending.id)
      return current
    },
    [anotacoesPath, assertContext, requestGet],
  )

  const notFoundOutcome = useCallback(
    (pending: PendingMutation): AnotacaoMutationOutcome => {
      pendingMutationRef.current = null
      setState({
        status: 'not-found',
        message:
          pending.mode === 'create'
            ? 'A seção ou o caderno não foi encontrado. Atualize a lista de seções.'
            : 'A anotação, a seção ou o caderno não foi encontrado. Atualize a lista de anotações.',
      })
      // Edição reconciliada/decidida com consulta 404: mesmo
      // tratamento da edição normal, com o ID indisponível no
      // outcome para invalidar só a seleção correspondente.
      return resolvedOutcome(
        null,
        null,
        pending.mode === 'edit' ? pending.id : null,
      )
    },
    [],
  )

  const reconcile = useCallback(async (): Promise<AnotacaoMutationOutcome> => {
    if (submissionInProgressRef.current) {
      throw new Error(
        'Aguarde a operação de anotação em andamento antes de reconciliar.',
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
        const anotacoes = await fetchList(pending.secaoId)
        // A lista traz só resumos: a correspondência possível é por
        // ID novo e título; o conteúdo não é comparável aqui e o
        // registro nunca é confirmado automaticamente.
        const candidates = anotacoes.filter(
          (anotacao) =>
            !pending.baselineIds.has(anotacao.id) &&
            trimDotNetWhitespace(anotacao.titulo) === pending.request.titulo,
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
                : 'Foram encontrados vários cadastros novos com o mesmo título. Não é possível identificar com segurança qual corresponde à operação.',
          })
        }
        return unresolvedOutcome
      }

      const current = await fetchCurrent(pending)

      if (pending.mode === 'edit') {
        if (matchesRequest(current, pending.request)) {
          return await finishConfirmed(
            'edit',
            pending.secaoId,
            'A edição da anotação foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'success',
              mode: 'edit',
              anotacao: current,
              message:
                'Edição confirmada: os dados atuais já são os enviados.',
            },
            resolvedOutcome(current.id),
          )
        }
        setState({
          status: 'uncertain',
          mode: 'edit',
          requested: pending.request,
          current,
          message:
            'A anotação existe, mas os dados atuais diferem dos enviados. Não repita a edição automaticamente; decida explicitamente como resolver.',
        })
        return unresolvedOutcome
      }

      setState({
        status: 'uncertain',
        mode: 'delete',
        titulo: pending.titulo,
        current,
        message:
          'A anotação ainda existe. A exclusão original pode ter sido aplicada depois desta consulta; decida explicitamente como resolver.',
      })
      return unresolvedOutcome
    } catch (error: unknown) {
      if (isNotFound(error)) {
        if (pending.mode === 'delete') {
          return await finishConfirmed(
            'delete',
            pending.secaoId,
            'A exclusão da anotação foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'deleted',
              anotacaoId: pending.id,
              titulo: pending.titulo,
              message: 'Exclusão confirmada: a anotação não existe mais.',
            },
            resolvedOutcome(null, pending.id),
          )
        }
        return notFoundOutcome(pending)
      }

      setState((previous) => ({
        status: 'uncertain',
        mode: pending.mode,
        requested: pending.mode === 'delete' ? undefined : pending.request,
        titulo: pending.mode === 'delete' ? pending.titulo : undefined,
        message:
          previous.status === 'uncertain'
            ? previous.message
            : 'A operação ainda não foi confirmada.',
        reconciliationError: getErrorMessage(
          error,
          'Não foi possível consultar as anotações da seção para reconciliar a operação.',
        ),
      }))
      throw error
    } finally {
      reconciliationInProgressRef.current = false
      setIsReconciling(false)
    }
  }, [fetchCurrent, fetchList, finishConfirmed, notFoundOutcome])

  const acceptPossibleMatch =
    useCallback(async (): Promise<AnotacaoMutationOutcome> => {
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
        const anotacoes = await fetchList(pending.secaoId)
        const candidates = anotacoes.filter(
          (anotacao) =>
            !pending.baselineIds.has(anotacao.id) &&
            trimDotNetWhitespace(anotacao.titulo) === pending.request.titulo,
        )

        if (candidates.length === 1 && candidates[0].id === acceptedId) {
          pendingMutationRef.current = null
          setState({
            status: 'reconciled',
            anotacao: candidates[0],
            message:
              'Você optou por utilizar o registro existente. Não foi possível determinar se ele foi criado pela requisição original.',
          })
          return resolvedOutcome(candidates[0].id)
        }

        setState({
          status: 'uncertain',
          mode: 'create',
          requested: pending.request,
          possibleMatch: candidates.length === 1 ? candidates[0] : undefined,
          message:
            candidates.length === 1
              ? 'O registro encontrado mudou desde a consulta anterior. Confira a nova correspondência antes de decidir.'
              : candidates.length === 0
                ? 'O registro encontrado não está mais na lista. A ausência não comprova que a operação original falhou.'
                : 'Foram encontrados vários cadastros novos com o mesmo título. Não é possível identificar com segurança qual corresponde à operação.',
        })
        return unresolvedOutcome
      } catch (error: unknown) {
        if (isNotFound(error)) return notFoundOutcome(pending)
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
    }, [fetchList, notFoundOutcome, state])

  const stopTrackingUncertainMutation =
    useCallback((): AnotacaoMutationOutcome => {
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

  const uncertainMode = state.status === 'uncertain' ? state.mode : null
  const uncertainCurrent =
    state.status === 'uncertain' ? state.current : undefined

  const runDecision = useCallback(
    async (
      mode: 'edit' | 'delete',
      decide: (
        pending: PendingEdit | PendingDelete,
      ) => Promise<AnotacaoMutationOutcome>,
    ): Promise<AnotacaoMutationOutcome> => {
      const pending = pendingMutationRef.current
      if (submissionInProgressRef.current) {
        throw new Error('Aguarde a operação de anotação em andamento.')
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
          'Consulte a anotação antes de decidir como resolver a operação.',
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
    (
      pending: PendingEdit | PendingDelete,
      error: unknown,
    ): AnotacaoMutationOutcome => {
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
        )} Consulte a anotação novamente antes de decidir.`,
      }))
      return unresolvedOutcome
    },
    [],
  )

  const keepCurrentAfterUncertainEdit =
    useCallback(async (): Promise<AnotacaoMutationOutcome> => {
      return runDecision('edit', async (pending) => {
        if (pending.mode !== 'edit') return unresolvedOutcome
        try {
          const current = await fetchCurrent(pending)
          return await finishConfirmed(
            'edit',
            pending.secaoId,
            'Você optou por usar os dados atuais do servidor, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'reconciled',
              anotacao: current,
              message:
                'Você optou por usar os dados atuais do servidor. Nenhuma nova edição foi enviada; a requisição original ainda pode ser concluída depois pelo servidor.',
            },
            resolvedOutcome(current.id),
          )
        } catch (error: unknown) {
          if (isNotFound(error)) return notFoundOutcome(pending)
          return preservePendingAfterDecisionFailure(pending, error)
        }
      })
    }, [
      fetchCurrent,
      finishConfirmed,
      notFoundOutcome,
      preservePendingAfterDecisionFailure,
      runDecision,
    ])

  const reapplyAfterUncertainEdit =
    useCallback(async (): Promise<AnotacaoMutationOutcome> => {
      return runDecision('edit', async (pending) => {
        if (pending.mode !== 'edit') return unresolvedOutcome
        try {
          const current = await fetchCurrent(pending)
          if (matchesRequest(current, pending.request)) {
            return await finishConfirmed(
              'edit',
              pending.secaoId,
              'A edição da anotação foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
              {
                status: 'success',
                mode: 'edit',
                anotacao: current,
                message:
                  'Os dados atuais já são os enviados; nenhuma nova edição foi enviada.',
              },
              resolvedOutcome(current.id),
            )
          }
          const anotacao = await requestPut<
            AnotacaoCaderno,
            AnotacaoCadernoRequest
          >(`${anotacoesPath(pending.secaoId)}/${pending.id}`, pending.request)
          assertContext(anotacao, pending.secaoId, pending.id)
          return await finishConfirmed(
            'edit',
            pending.secaoId,
            'A anotação foi atualizada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'success',
              mode: 'edit',
              anotacao,
              message: 'Alterações reaplicadas à anotação.',
            },
            resolvedOutcome(anotacao.id),
          )
        } catch (error: unknown) {
          if (isNotFound(error)) return notFoundOutcome(pending)
          return preservePendingAfterDecisionFailure(pending, error)
        }
      })
    }, [
      anotacoesPath,
      assertContext,
      fetchCurrent,
      finishConfirmed,
      notFoundOutcome,
      preservePendingAfterDecisionFailure,
      requestPut,
      runDecision,
    ])

  const keepAfterUncertainDelete =
    useCallback(async (): Promise<AnotacaoMutationOutcome> => {
      return runDecision('delete', async (pending) => {
        if (pending.mode !== 'delete') return unresolvedOutcome
        try {
          const current = await fetchCurrent(pending)
          return await finishConfirmed(
            'delete',
            pending.secaoId,
            'Você optou por manter a anotação, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'reconciled',
              anotacao: current,
              message:
                'Você optou por manter a anotação. Nenhuma nova exclusão foi enviada; a requisição original ainda pode ser concluída depois pelo servidor.',
            },
            resolvedOutcome(current.id),
          )
        } catch (error: unknown) {
          if (isNotFound(error)) {
            return await finishConfirmed(
              'delete',
              pending.secaoId,
              'A exclusão da anotação foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
              {
                status: 'deleted',
                anotacaoId: pending.id,
                titulo: pending.titulo,
                message: 'Exclusão confirmada: a anotação não existe mais.',
              },
              resolvedOutcome(null, pending.id),
            )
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
    useCallback(async (): Promise<AnotacaoMutationOutcome> => {
      return runDecision('delete', async (pending) => {
        if (pending.mode !== 'delete') return unresolvedOutcome
        try {
          await fetchCurrent(pending)
          await requestDelete(
            `${anotacoesPath(pending.secaoId)}/${pending.id}`,
          )
          return await finishConfirmed(
            'delete',
            pending.secaoId,
            'A anotação foi excluída, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
            {
              status: 'deleted',
              anotacaoId: pending.id,
              titulo: pending.titulo,
              message: 'Anotação excluída.',
            },
            resolvedOutcome(null, pending.id),
          )
        } catch (error: unknown) {
          if (isNotFound(error)) {
            return await finishConfirmed(
              'delete',
              pending.secaoId,
              'A exclusão da anotação foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
              {
                status: 'deleted',
                anotacaoId: pending.id,
                titulo: pending.titulo,
                message: 'Exclusão confirmada: a anotação não existe mais.',
              },
              resolvedOutcome(null, pending.id),
            )
          }
          return preservePendingAfterDecisionFailure(pending, error)
        }
      })
    }, [
      anotacoesPath,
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
    createAnotacao,
    updateAnotacao,
    deleteAnotacao,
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

export { reloadWarning as anotacaoUncertainReloadWarning }
