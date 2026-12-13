import { useCallback, useMemo, useRef, useState } from 'react'
import {
  apiDelete,
  apiGet,
  apiPost,
  apiPut,
  isHttpError,
} from '../../apiClient'
import { MutationSyncError } from '../shared/mutationOutcome'
import {
  collectDescendantIds,
  collectProtectedTopicIds,
} from './contestTopicTree'
import type {
  ConcursoTopico,
  ConcursoTopicoRequest,
} from './contestTopicTypes'
import {
  useContestTopicUncertainDeletions,
  type UncertainTopicDeletion,
} from './useContestTopicUncertainDeletions'
import {
  useContestTopicUncertainEdits,
  type UncertainTopicEdit,
} from './useContestTopicUncertainEdits'

interface UseContestTopicMutationsOptions {
  concursoId: number
  disciplinaId: number
  // Aceito por compatibilidade com o painel, mas não usado para
  // delimitar a região protegida: com pendências, o hook consulta
  // a lista atual antes de mutar.
  topics?: ConcursoTopico[]
  apiGet?: typeof apiGet
  apiPost?: typeof apiPost
  apiPut?: typeof apiPut
  apiDelete?: typeof apiDelete
}

export type TopicMutationMode = 'create' | 'edit' | 'delete'

// Estado global da mutação atual. Exclusões e edições incertas NÃO
// vivem aqui: são coleções persistidas próprias (uncertainDeletions
// e uncertainEdits), acompanhadas individualmente, para uma
// pendência não bloquear operações seguras em outro ramo da árvore
// nem ser escondida pelo sucesso de uma operação independente.
// Somente o cadastro incerto ocupa o estado global, como antes.
export type TopicMutationState =
  | { status: 'idle' }
  | { status: 'submitting'; mode: TopicMutationMode }
  | {
      status: 'error'
      mode: TopicMutationMode
      message: string
    }
  | {
      status: 'uncertain'
      mode: 'create'
      message: string
      reconciliationError?: string
      possibleMatch?: ConcursoTopico
    }
  | {
      status: 'success'
      mode: 'create' | 'edit'
      topic: ConcursoTopico
    }
  | {
      status: 'reconciled'
      topic: ConcursoTopico
      message: string
    }
  | {
      status: 'deleted'
      topicId: number
      topicDescricao: string
      message: string
    }
  | {
      status: 'sync-failed'
      mode: TopicMutationMode
      message: string
    }
  | { status: 'not-found'; message: string }

export type DeleteReconciliationState =
  | { status: 'exists'; topic: ConcursoTopico; message?: string }
  | { status: 'unavailable'; message: string }

export type EditReconciliationState =
  | { status: 'different'; topic: ConcursoTopico; message?: string }
  | { status: 'unavailable'; message: string }

export type DeleteReconciliationResult =
  | { status: 'deleted' }
  | { status: 'exists'; topic: ConcursoTopico }
  | { status: 'unavailable'; message: string }

export type EditReconciliationResult =
  | { status: 'updated'; topic: ConcursoTopico }
  | { status: 'different'; topic: ConcursoTopico }
  | { status: 'missing' }
  | { status: 'unavailable'; message: string }

export type KeepCurrentTopicResult =
  | { status: 'kept'; topic: ConcursoTopico }
  | { status: 'missing' }
  | { status: 'unavailable'; message: string }

export type RetryTopicEditResult =
  | { status: 'updated'; topic: ConcursoTopico }
  | { status: 'missing' }
  | { status: 'unavailable'; message: string }

// Resultado de reconciliação amarrado à instância do registro
// (timestamp): se o registro for liberado/limpo e surgir uma
// nova exclusão incerta do mesmo tópico, o resultado anterior
// não vale para o registro novo — inclusive em outra instância
// do hook que reconciliou o registro antigo.
interface DeleteResultEntry {
  recordTimestamp: number
  result: DeleteReconciliationState
}

// Idem para edições: um 'different' de um registro anterior do
// mesmo tópico não autoriza decidir sobre um registro novo.
interface EditResultEntry {
  recordTimestamp: number
  result: EditReconciliationState
}

interface PendingCreate {
  mode: 'create'
  concursoId: number
  disciplinaId: number
  request: ConcursoTopicoRequest
  baselineIds: Set<number>
}

interface UseContestTopicMutationsReturn {
  state: TopicMutationState
  isSubmitting: boolean
  isReconciling: boolean
  // Exclusões incertas persistidas deste concurso e disciplina,
  // cada uma com identidade própria. A região protegida é a união
  // de cada tópico pendente com seus descendentes atuais.
  uncertainDeletions: UncertainTopicDeletion[]
  deleteReconciliationResults: Record<number, DeleteReconciliationState>
  deleteResolutionInProgress: {
    topicoId: number
    action: 'reconcile'
  } | null
  // Registros restaurados (reload, retorno à sub-visão ou outra
  // instância) ainda não consultados nesta montagem: enquanto
  // existirem, nenhuma mutação é liberada, porque a árvore atual
  // não foi verificada. Navegar continua permitido.
  unverifiedDeletionIds: number[]
  uncertainEdits: UncertainTopicEdit[]
  // Persistência indisponível (sessionStorage falhou): o
  // acompanhamento pode existir só em memória nesta montagem,
  // sem garantia de recuperação após recarregar a página — e
  // pendências gravadas antes da falha podem não ter sido
  // recuperadas. O painel comunica isso globalmente, mesmo sem
  // nenhum banner de pendência conhecido.
  isDeletePersistenceUnavailable: boolean
  isEditPersistenceUnavailable: boolean
  // Liberação explícita de uma exclusão incerta em andamento:
  // mutações e reconciliações ficam impedidas até ela terminar.
  isReleasingDeleteTracking: boolean
  editReconciliationResults: Record<number, EditReconciliationState>
  editResolutionInProgress: {
    topicoId: number
    action: 'reconcile' | 'keep' | 'retry'
  } | null
  createTopic: (request: ConcursoTopicoRequest) => Promise<ConcursoTopico>
  updateTopic: (
    id: number,
    request: ConcursoTopicoRequest,
    topicDescricao?: string,
  ) => Promise<ConcursoTopico>
  deleteTopic: (topic: ConcursoTopico) => Promise<void>
  // Reconcilia somente o cadastro incerto (estado global).
  reconcile: () => Promise<ConcursoTopico | null>
  reconcileDelete: (
    topicoId: number,
  ) => Promise<DeleteReconciliationResult>
  reconcileEdit: (topicoId: number) => Promise<EditReconciliationResult>
  // Decisões explícitas após reconciliação 'different', sempre com
  // nova consulta individual antes de resolver: usar os dados
  // atuais (sem PUT) ou reaplicar os valores originais (no máximo
  // um PUT, após revalidar a hierarquia atual). Nenhuma das duas
  // cancela retroativamente o PUT original incerto.
  keepCurrentTopicAfterUncertainEdit: (
    topicoId: number,
  ) => Promise<KeepCurrentTopicResult>
  retryEditAfterUncertainOutcome: (
    topicoId: number,
  ) => Promise<RetryTopicEditResult>
  // Encerra explicitamente o acompanhamento de uma exclusão
  // incerta já reconciliada com GET individual 200 e lista
  // atualizada, liberando a região protegida. Não chama nenhum
  // endpoint de mutação e não cancela nem desfaz o DELETE
  // original. Lança erro se as pré-condições não forem válidas.
  releaseDeleteTracking: (topicoId: number) => void
  acceptPossibleMatch: () => ConcursoTopico | null
  reset: () => void
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

function isUncertainFailure(error: unknown): boolean {
  if (!isHttpError(error)) return true

  return error.status === 408 || error.status === 429 || error.status >= 500
}

function normalizeRequest(
  request: ConcursoTopicoRequest,
): ConcursoTopicoRequest {
  return {
    descricao: request.descricao.trim(),
    ordem: request.ordem,
    topicoPaiId: request.topicoPaiId,
    status: request.status,
  }
}

function matchesRequest(
  topic: ConcursoTopico,
  request: ConcursoTopicoRequest,
): boolean {
  const expected = normalizeRequest(request)

  return (
    topic.descricao.trim() === expected.descricao &&
    topic.ordem === expected.ordem &&
    topic.topicoPaiId === expected.topicoPaiId &&
    topic.status === expected.status
  )
}

function recordKey(
  concursoId: number,
  disciplinaId: number,
  topicoId: number,
): string {
  return `${concursoId}:${disciplinaId}:${topicoId}`
}

export function useContestTopicMutations({
  concursoId,
  disciplinaId,
  apiGet: requestGet = apiGet,
  apiPost: requestPost = apiPost,
  apiPut: requestPut = apiPut,
  apiDelete: requestDelete = apiDelete,
}: UseContestTopicMutationsOptions): UseContestTopicMutationsReturn {
  const listPath =
    `/api/concursos/${concursoId}/disciplinas/${disciplinaId}/topicos`

  const {
    uncertainDeletions: allUncertainDeletions,
    registerDeleteUncertain,
    clearDeleteUncertain,
    isPersistenceUnavailable: isDeletePersistenceUnavailable,
  } = useContestTopicUncertainDeletions()
  const {
    uncertainEdits: allUncertainEdits,
    registerEditUncertain,
    clearEditUncertain,
    isPersistenceUnavailable: isEditPersistenceUnavailable,
  } = useContestTopicUncertainEdits()

  const uncertainDeletions = useMemo(
    () =>
      allUncertainDeletions.filter(
        (deletion) =>
          deletion.concursoId === concursoId &&
          deletion.disciplinaId === disciplinaId,
      ),
    [allUncertainDeletions, concursoId, disciplinaId],
  )
  const uncertainEdits = useMemo(
    () =>
      allUncertainEdits.filter(
        (edit) =>
          edit.concursoId === concursoId &&
          edit.disciplinaId === disciplinaId,
      ),
    [allUncertainEdits, concursoId, disciplinaId],
  )

  const [state, setState] = useState<TopicMutationState>({
    status: 'idle',
  })

  // Reconciliações individuais (exclusão/edição) nunca sobrescrevem
  // um estado global que ainda exige ação do usuário: cadastro
  // incerto (banner + reconciliação), falha de sincronização
  // (formulário confirmado aguardando atualização da lista — sem
  // isso ele reabilitaria e um novo salvar duplicaria o POST) ou
  // não encontrado. O registro reconciliado é limpo e a lista é
  // atualizada normalmente; só o aviso global é preservado.
  const setStatePreservingGlobal = useCallback(
    (next: TopicMutationState): void => {
      setState((previous) =>
        previous.status === 'uncertain' ||
        previous.status === 'sync-failed' ||
        previous.status === 'not-found'
          ? previous
          : next,
      )
    },
    [],
  )
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isReconciling, setIsReconciling] = useState(false)
  const [deleteResults, setDeleteResults] = useState<
    Record<string, DeleteResultEntry>
  >({})
  const [editResults, setEditResults] = useState<
    Record<string, EditResultEntry>
  >({})
  const [deleteResolutionInProgress, setDeleteResolutionInProgress] =
    useState<{ topicoId: number; action: 'reconcile' } | null>(null)
  const [editResolutionInProgress, setEditResolutionInProgress] =
    useState<{
      topicoId: number
      action: 'reconcile' | 'keep' | 'retry'
    } | null>(null)

  const submissionInProgressRef = useRef(false)
  const reconciliationInProgressRef = useRef(false)
  const releaseInProgressRef = useRef(false)
  const [isReleasingDeleteTracking, setIsReleasingDeleteTracking] =
    useState(false)
  const pendingCreateRef = useRef<PendingCreate | null>(null)

  // Exclusões cuja situação já foi verificada nesta montagem: as
  // criadas aqui (a árvore conhecida no momento da tentativa é um
  // superconjunto conservador da região) e as reconciliadas com
  // consulta individual + lista atualizada. Registros restaurados
  // começam não verificados e só liberam mutações depois da
  // consulta de cada um. A verificação é amarrada ao timestamp
  // do registro: um registro novo do mesmo tópico (após o
  // anterior ser liberado/limpo, inclusive por outra instância)
  // nasce não verificado e sem resultado de reconciliação.
  const [verifiedDeletionTimestamps, setVerifiedDeletionTimestamps] =
    useState<Map<string, number>>(() => new Map())

  const markDeletionVerified = useCallback(
    (topicoId: number, recordTimestamp: number): void => {
      setVerifiedDeletionTimestamps((previous) => {
        const key = recordKey(concursoId, disciplinaId, topicoId)
        if (previous.get(key) === recordTimestamp) return previous
        const next = new Map(previous)
        next.set(key, recordTimestamp)
        return next
      })
    },
    [concursoId, disciplinaId],
  )

  const markDeletionUnverified = useCallback(
    (topicoId: number): void => {
      setVerifiedDeletionTimestamps((previous) => {
        const key = recordKey(concursoId, disciplinaId, topicoId)
        if (!previous.has(key)) return previous
        const next = new Map(previous)
        next.delete(key)
        return next
      })
    },
    [concursoId, disciplinaId],
  )

  const unverifiedDeletionIds = useMemo(
    () =>
      uncertainDeletions
        .filter(
          (deletion) =>
            verifiedDeletionTimestamps.get(
              recordKey(concursoId, disciplinaId, deletion.topicoId),
            ) !== deletion.timestamp,
        )
        .map((deletion) => deletion.topicoId),
    [
      uncertainDeletions,
      verifiedDeletionTimestamps,
      concursoId,
      disciplinaId,
    ],
  )

  const deleteReconciliationResults = useMemo(() => {
    const results: Record<number, DeleteReconciliationState> = {}
    for (const deletion of uncertainDeletions) {
      const entry =
        deleteResults[
          recordKey(concursoId, disciplinaId, deletion.topicoId)
        ]
      // Resultado de um registro anterior do mesmo tópico não é
      // exibido nem habilita liberação do registro atual.
      if (entry && entry.recordTimestamp === deletion.timestamp) {
        results[deletion.topicoId] = entry.result
      }
    }
    return results
  }, [uncertainDeletions, deleteResults, concursoId, disciplinaId])

  const editReconciliationResults = useMemo(() => {
    const results: Record<number, EditReconciliationState> = {}
    for (const edit of uncertainEdits) {
      const entry =
        editResults[recordKey(concursoId, disciplinaId, edit.topicoId)]
      if (entry && entry.recordTimestamp === edit.timestamp) {
        results[edit.topicoId] = entry.result
      }
    }
    return results
  }, [uncertainEdits, editResults, concursoId, disciplinaId])

  // O estado global pertence ao contexto exibido: ao trocar de
  // concurso/disciplina sem remontar, ele volta a ocioso (ajuste
  // durante a renderização, padrão do React). As coleções
  // persistidas são filtradas pelo contexto e não se perdem.
  const [previousContext, setPreviousContext] = useState({
    concursoId,
    disciplinaId,
  })

  if (
    previousContext.concursoId !== concursoId ||
    previousContext.disciplinaId !== disciplinaId
  ) {
    setPreviousContext({ concursoId, disciplinaId })

    if (!isSubmitting && !isReconciling) {
      setState({ status: 'idle' })
    }
  }

  const ensureGlobalAvailable = useCallback(() => {
    if (submissionInProgressRef.current) {
      throw new Error('Já existe uma operação de tópico em andamento.')
    }

    if (reconciliationInProgressRef.current) {
      throw new Error('Aguarde a reconciliação em andamento.')
    }

    if (releaseInProgressRef.current) {
      throw new Error(
        'Aguarde o encerramento do acompanhamento da exclusão.',
      )
    }

    // Cadastro incerto de outro contexto não bloqueia o atual.
    if (
      pendingCreateRef.current !== null &&
      (pendingCreateRef.current.concursoId !== concursoId ||
        pendingCreateRef.current.disciplinaId !== disciplinaId)
    ) {
      pendingCreateRef.current = null
    }

    if (pendingCreateRef.current !== null) {
      throw new Error(
        'Reconcilie o cadastro anterior antes de iniciar outra alteração.',
      )
    }
  }, [concursoId, disciplinaId])

  const ensureTreeVerified = useCallback(() => {
    if (unverifiedDeletionIds.length > 0) {
      throw new Error(
        'Consulte novamente cada exclusão pendente antes de alterar os tópicos.',
      )
    }
  }, [unverifiedDeletionIds])

  // Lista para calcular a região protegida: consulta nova sempre
  // que há pendências (editar/excluir não usam a lista conhecida do
  // painel, que pode estar obsoleta por mudança externa; o
  // cadastro já passa a lista recém-consultada). Falha de consulta
  // bloqueia a mutação — sem árvore verificada não dá para afirmar
  // independência.
  const topicsForProtection = useCallback(async (): Promise<
    ConcursoTopico[]
  > => {
    const topicos = await requestGet<ConcursoTopico[]>(listPath)

    if (!Array.isArray(topicos)) {
      throw new Error('A API retornou uma lista inválida de tópicos.')
    }

    return topicos
  }, [requestGet, listPath])

  // Proteção da região sujeita à cascata e dos tópicos com edição
  // incerta, validada no hook (não só desabilitando botões).
  const ensureOperationSafe = useCallback(
    async (operation: {
      kind: 'create' | 'edit' | 'delete'
      topicId?: number
      parentId?: number | null
      topics?: ConcursoTopico[]
    }): Promise<void> => {
      if (uncertainDeletions.length === 0 && uncertainEdits.length === 0) {
        return
      }

      const topics = operation.topics ?? (await topicsForProtection())
      const protectedIds = collectProtectedTopicIds(
        topics,
        uncertainDeletions.map((deletion) => deletion.topicoId),
      )
      const editUncertainIds = new Set(
        uncertainEdits.map((edit) => edit.topicoId),
      )

      if (
        operation.parentId !== null &&
        operation.parentId !== undefined &&
        protectedIds.has(operation.parentId)
      ) {
        throw new Error(
          'Este tópico está na região de uma exclusão ainda não confirmada e não pode receber subtópicos ou tópicos movidos.',
        )
      }

      if (operation.topicId === undefined) return

      if (protectedIds.has(operation.topicId)) {
        throw new Error(
          'Este tópico está na região de uma exclusão ainda não confirmada. Consulte a exclusão antes de alterá-lo.',
        )
      }

      if (
        operation.kind !== 'create' &&
        editUncertainIds.has(operation.topicId)
      ) {
        throw new Error(
          'Este tópico possui uma edição não reconciliada. Consulte a edição antes de alterá-lo novamente.',
        )
      }

      if (operation.kind === 'delete') {
        // Excluir um ancestral cuja cascata alcançaria um tópico
        // pendente (exclusão ou edição incerta) também é bloqueado.
        const descendants = collectDescendantIds(topics, operation.topicId)
        const pendingIds = new Set([
          ...uncertainDeletions.map((deletion) => deletion.topicoId),
          ...editUncertainIds,
        ])

        for (const descendantId of descendants) {
          if (pendingIds.has(descendantId)) {
            throw new Error(
              'A exclusão deste tópico alcançaria um subtópico com operação ainda não confirmada. Consulte a pendência antes de excluir.',
            )
          }
        }
      }
    },
    [uncertainDeletions, uncertainEdits, topicsForProtection],
  )

  // Confere se a lista pode ser atualizada após uma mutação
  // confirmada. Se a consulta falhar, a mutação não é repetida: o
  // chamador recebe um MutationSyncError e a interface oferece
  // somente uma nova consulta.
  const verifyListRefresh = useCallback(async (): Promise<
    ConcursoTopico[]
  > => {
    const topicos = await requestGet<ConcursoTopico[]>(listPath)

    if (!Array.isArray(topicos)) {
      throw new Error('A API retornou uma lista inválida de tópicos.')
    }

    return topicos
  }, [requestGet, listPath])

  const createTopic = useCallback(
    async (request: ConcursoTopicoRequest): Promise<ConcursoTopico> => {
      ensureGlobalAvailable()
      ensureTreeVerified()

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'create' })

      const normalizedRequest = normalizeRequest(request)

      try {
        // Registra os IDs existentes antes de enviar o cadastro.
        // Se a consulta falhar, o POST não será enviado. A mesma
        // lista, recém-consultada, delimita a região protegida.
        const existingTopics =
          await requestGet<ConcursoTopico[]>(listPath)

        if (!Array.isArray(existingTopics)) {
          throw new Error(
            'Não foi possível verificar a lista de tópicos. O cadastro não foi enviado.',
          )
        }

        await ensureOperationSafe({
          kind: 'create',
          parentId: normalizedRequest.topicoPaiId,
          topics: existingTopics,
        })

        pendingCreateRef.current = {
          mode: 'create',
          concursoId,
          disciplinaId,
          request: normalizedRequest,
          baselineIds: new Set(existingTopics.map((topic) => topic.id)),
        }

        const topic = await requestPost<
          ConcursoTopico,
          ConcursoTopicoRequest
        >(listPath, normalizedRequest)

        pendingCreateRef.current = null

        try {
          await verifyListRefresh()
        } catch {
          const message =
            'O tópico foi cadastrado, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.'

          setState({ status: 'sync-failed', mode: 'create', message })

          throw new MutationSyncError(message)
        }

        setState({ status: 'success', mode: 'create', topic })

        return topic
      } catch (error: unknown) {
        if (error instanceof MutationSyncError) throw error

        if (
          pendingCreateRef.current !== null &&
          isUncertainFailure(error)
        ) {
          setState({
            status: 'uncertain',
            mode: 'create',
            message:
              'Não foi possível confirmar o resultado do cadastro. Consulte a lista antes de decidir o próximo passo.',
          })
        } else if (isHttpError(error) && error.status === 404) {
          pendingCreateRef.current = null
          setState({
            status: 'not-found',
            message:
              'A disciplina selecionada não foi encontrada. Atualize a lista de disciplinas.',
          })
        } else {
          // Inclui o bloqueio da região protegida: nenhum POST foi
          // enviado e o erro é apresentado no formulário.
          pendingCreateRef.current = null
          setState({
            status: 'error',
            mode: 'create',
            message: getErrorMessage(
              error,
              'Não foi possível cadastrar o tópico.',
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
      ensureGlobalAvailable,
      ensureTreeVerified,
      ensureOperationSafe,
      requestGet,
      requestPost,
      listPath,
      verifyListRefresh,
      concursoId,
      disciplinaId,
    ],
  )

  const updateTopic = useCallback(
    async (
      id: number,
      request: ConcursoTopicoRequest,
      topicDescricao?: string,
    ): Promise<ConcursoTopico> => {
      ensureGlobalAvailable()
      ensureTreeVerified()

      if (!Number.isInteger(id) || id <= 0) {
        throw new Error('Informe um identificador válido para o tópico.')
      }

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'edit' })

      const normalizedRequest = normalizeRequest(request)

      // Só um PUT de fato despachado pode gerar edição incerta:
      // bloqueio da região protegida ou falha da consulta prévia
      // são erro comum, sem registro persistido.
      let dispatched = false

      try {
        await ensureOperationSafe({
          kind: 'edit',
          topicId: id,
          parentId: normalizedRequest.topicoPaiId,
        })

        dispatched = true
        const topic = await requestPut<
          ConcursoTopico,
          ConcursoTopicoRequest
        >(`${listPath}/${id}`, normalizedRequest)

        try {
          await verifyListRefresh()
        } catch {
          const message =
            'O tópico foi atualizado, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.'

          setState({ status: 'sync-failed', mode: 'edit', message })

          throw new MutationSyncError(message)
        }

        setState({ status: 'success', mode: 'edit', topic })

        return topic
      } catch (error: unknown) {
        if (error instanceof MutationSyncError) throw error

        if (dispatched && isUncertainFailure(error)) {
          // A edição incerta é persistida e acompanhada por
          // tópico, sem ocupar o estado global: tópicos
          // independentes continuam gerenciáveis e o aviso
          // permanece até a reconciliação.
          registerEditUncertain({
            concursoId,
            disciplinaId,
            topicoId: id,
            topicDescricao: topicDescricao ?? normalizedRequest.descricao,
            requested: normalizedRequest,
          })
          setState({ status: 'idle' })
        } else if (isHttpError(error) && error.status === 404) {
          setState({
            status: 'not-found',
            message: 'O tópico não foi encontrado. Atualize a lista.',
          })
        } else {
          setState({
            status: 'error',
            mode: 'edit',
            message: getErrorMessage(
              error,
              'Não foi possível atualizar o tópico.',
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
      ensureGlobalAvailable,
      ensureTreeVerified,
      ensureOperationSafe,
      registerEditUncertain,
      requestPut,
      listPath,
      verifyListRefresh,
      concursoId,
      disciplinaId,
    ],
  )

  const deleteTopic = useCallback(
    async (topic: ConcursoTopico): Promise<void> => {
      ensureGlobalAvailable()
      ensureTreeVerified()

      if (!Number.isInteger(topic.id) || topic.id <= 0) {
        throw new Error('Informe um identificador válido para o tópico.')
      }

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'delete' })

      // Idem edição: bloqueio/falha prévia não registra exclusão
      // incerta de um DELETE nunca enviado.
      let dispatched = false

      try {
        await ensureOperationSafe({ kind: 'delete', topicId: topic.id })

        // Um único DELETE no tópico pai: o backend remove os
        // descendentes em cascata. Nunca excluir filhos um a um.
        dispatched = true
        await requestDelete(`${listPath}/${topic.id}`)

        clearDeleteUncertain(concursoId, disciplinaId, topic.id)

        try {
          await verifyListRefresh()
        } catch {
          const message =
            'O tópico foi excluído, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.'

          setState({ status: 'sync-failed', mode: 'delete', message })

          throw new MutationSyncError(message)
        }

        setState({
          status: 'deleted',
          topicId: topic.id,
          topicDescricao: topic.descricao,
          message:
            'Tópico excluído. Os subtópicos descendentes também foram removidos.',
        })
      } catch (error: unknown) {
        if (error instanceof MutationSyncError) throw error

        if (dispatched && isUncertainFailure(error)) {
          // Registra a exclusão incerta em sessionStorage para
          // recuperação nesta aba; ela só sai por reconciliação
          // (404) ou pela liberação explícita do usuário após
          // consulta com o tópico ainda existente. A
          // árvore conhecida neste momento delimita a região
          // protegida, então operações independentes já podem
          // seguir sem repetir o DELETE.
          const { record: registered, isNew } = registerDeleteUncertain({
            concursoId,
            disciplinaId,
            topicoId: topic.id,
            descricao: topic.descricao,
            ordem: topic.ordem,
          })
          // Só o registro criado nesta tentativa nasce verificado;
          // um já existente continua exigindo consulta individual.
          if (isNew) {
            markDeletionVerified(topic.id, registered.timestamp)
          }
          setState({ status: 'idle' })
        } else if (isHttpError(error) && error.status === 404) {
          // O tópico já não existe no servidor: a exclusão está
          // aplicada (inclusive a cascata). Trata como exclusão
          // reconciliada, sem relançar, para o painel atualizar a
          // lista em vez de deixar um tópico fantasma.
          clearDeleteUncertain(concursoId, disciplinaId, topic.id)
          setState({
            status: 'deleted',
            topicId: topic.id,
            topicDescricao: topic.descricao,
            message:
              'O tópico não foi encontrado: ele já havia sido excluído.',
          })

          return
        } else {
          setState({
            status: 'error',
            mode: 'delete',
            message: getErrorMessage(
              error,
              'Não foi possível excluir o tópico.',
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
      ensureGlobalAvailable,
      ensureTreeVerified,
      ensureOperationSafe,
      registerDeleteUncertain,
      clearDeleteUncertain,
      markDeletionVerified,
      requestDelete,
      listPath,
      verifyListRefresh,
      concursoId,
      disciplinaId,
    ],
  )

  // Reconciliação do cadastro incerto (estado global), como antes.
  const reconcile = useCallback(async (): Promise<ConcursoTopico | null> => {
    if (submissionInProgressRef.current) {
      throw new Error(
        'Aguarde a operação de tópico em andamento antes de reconciliar.',
      )
    }

    if (
      pendingCreateRef.current !== null &&
      (pendingCreateRef.current.concursoId !== concursoId ||
        pendingCreateRef.current.disciplinaId !== disciplinaId)
    ) {
      pendingCreateRef.current = null
    }

    const pending = pendingCreateRef.current

    if (!pending) {
      throw new Error('Não existe uma operação pendente de reconciliação.')
    }

    if (reconciliationInProgressRef.current) {
      throw new Error('Já existe uma reconciliação em andamento.')
    }

    reconciliationInProgressRef.current = true
    setIsReconciling(true)

    try {
      const topicos = await requestGet<ConcursoTopico[]>(listPath)

      if (!Array.isArray(topicos)) {
        throw new Error('A API retornou uma lista inválida de tópicos.')
      }

      const candidates = topicos.filter(
        (topic) =>
          !pending.baselineIds.has(topic.id) &&
          matchesRequest(topic, pending.request),
      )

      if (candidates.length === 1) {
        const topic = candidates[0]

        setState({
          status: 'uncertain',
          mode: 'create',
          possibleMatch: topic,
          message:
            'Foi encontrado um registro compatível. Não é possível confirmar que ele foi criado por esta requisição. Você pode optar por utilizar o registro existente.',
        })

        return null
      }

      setState({
        status: 'uncertain',
        mode: 'create',
        message:
          candidates.length === 0
            ? 'A lista ainda não confirmou o cadastro. A ausência do registro não comprova que a operação falhou.'
            : 'Foram encontrados vários cadastros novos com os mesmos dados. Não é possível identificar com segurança qual corresponde à operação.',
      })

      return null
    } catch (error: unknown) {
      setState((previous) => ({
        status: 'uncertain',
        mode: 'create',
        message:
          previous.status === 'uncertain'
            ? previous.message
            : 'A operação ainda não foi confirmada.',
        reconciliationError: getErrorMessage(
          error,
          'Não foi possível consultar os tópicos para reconciliar a operação.',
        ),
        ...(previous.status === 'uncertain' && previous.possibleMatch
          ? { possibleMatch: previous.possibleMatch }
          : {}),
      }))

      throw error
    } finally {
      reconciliationInProgressRef.current = false
      setIsReconciling(false)
    }
  }, [requestGet, listPath, concursoId, disciplinaId])

  // Reconcilia uma exclusão incerta específica, sem tocar nos
  // demais registros. 404 confirma a exclusão (cascata incluída) e
  // limpa só este registro. 200 mantém o registro, sem repetir o
  // DELETE, e só libera operações dependentes depois de atualizar
  // a lista completa com sucesso. Falha de consulta preserva o
  // registro e volta a exigir verificação antes de mutar.
  const reconcileDelete = useCallback(
    async (topicoId: number): Promise<DeleteReconciliationResult> => {
      if (submissionInProgressRef.current) {
        throw new Error(
          'Aguarde a operação de tópico em andamento antes de reconciliar.',
        )
      }

      if (reconciliationInProgressRef.current) {
        throw new Error('Já existe uma reconciliação em andamento.')
      }

      if (releaseInProgressRef.current) {
        throw new Error(
          'Aguarde o encerramento do acompanhamento da exclusão.',
        )
      }

      const record = uncertainDeletions.find(
        (deletion) => deletion.topicoId === topicoId,
      )

      if (!record) {
        throw new Error(
          'Não existe uma exclusão pendente para este tópico.',
        )
      }

      const key = recordKey(concursoId, disciplinaId, topicoId)

      reconciliationInProgressRef.current = true
      setIsReconciling(true)
      setDeleteResolutionInProgress({ topicoId, action: 'reconcile' })

      try {
        const topic = await requestGet<ConcursoTopico>(
          `${listPath}/${topicoId}`,
        )

        if (topic.id !== topicoId) {
          throw new Error(
            'A API retornou um tópico diferente do solicitado.',
          )
        }

        // O tópico ainda existe: a exclusão continua incerta e o
        // DELETE não é reenviado. A lista completa é atualizada
        // antes de liberar operações que dependem da árvore.
        try {
          await verifyListRefresh()
        } catch {
          const message =
            'O tópico ainda existe, mas a lista não pôde ser atualizada. Consulte novamente antes de alterar os tópicos.'

          markDeletionUnverified(topicoId)
          setDeleteResults((previous) => ({
            ...previous,
            [key]: {
              recordTimestamp: record.timestamp,
              result: { status: 'unavailable', message },
            },
          }))

          return { status: 'unavailable', message }
        }

        markDeletionVerified(topicoId, record.timestamp)
        setDeleteResults((previous) => ({
          ...previous,
          [key]: {
            recordTimestamp: record.timestamp,
            result: {
              status: 'exists',
              topic,
              message:
                'O tópico ainda existe. A exclusão não foi confirmada e não será repetida automaticamente; somente a região dele permanece protegida.',
            },
          },
        }))

        return { status: 'exists', topic }
      } catch (error: unknown) {
        if (isHttpError(error) && error.status === 404) {
          clearDeleteUncertain(concursoId, disciplinaId, topicoId)
          markDeletionUnverified(topicoId)
          setDeleteResults((previous) => {
            const next = { ...previous }
            delete next[key]
            return next
          })

          try {
            await verifyListRefresh()
          } catch {
            const message =
              'A exclusão foi confirmada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.'

            setStatePreservingGlobal({
              status: 'sync-failed',
              mode: 'delete',
              message,
            })

            return { status: 'deleted' }
          }

          setStatePreservingGlobal({
            status: 'deleted',
            topicId: topicoId,
            topicDescricao: record.descricao,
            message:
              'A exclusão foi confirmada: o tópico não existe mais.',
          })

          return { status: 'deleted' }
        }

        const message = getErrorMessage(
          error,
          'Não foi possível consultar o tópico para reconciliar a exclusão.',
        )

        markDeletionUnverified(topicoId)
        setDeleteResults((previous) => ({
          ...previous,
          [key]: {
            recordTimestamp: record.timestamp,
            result: { status: 'unavailable', message },
          },
        }))

        return { status: 'unavailable', message }
      } finally {
        reconciliationInProgressRef.current = false
        setIsReconciling(false)
        setDeleteResolutionInProgress(null)
      }
    },
    [
      uncertainDeletions,
      requestGet,
      listPath,
      verifyListRefresh,
      clearDeleteUncertain,
      markDeletionVerified,
      markDeletionUnverified,
      setStatePreservingGlobal,
      concursoId,
      disciplinaId,
    ],
  )

  // Reconcilia uma edição incerta específica pela consulta
  // individual, sem repetir o PUT e sem tocar nos demais
  // registros. Valores correspondentes reconciliam e limpam o
  // registro; valores diferentes mantêm a pendência; 404 é fato
  // terminal; falha de consulta mantém a pendência.
  const reconcileEdit = useCallback(
    async (topicoId: number): Promise<EditReconciliationResult> => {
      if (submissionInProgressRef.current) {
        throw new Error(
          'Aguarde a operação de tópico em andamento antes de reconciliar.',
        )
      }

      if (reconciliationInProgressRef.current) {
        throw new Error('Já existe uma reconciliação em andamento.')
      }

      if (releaseInProgressRef.current) {
        throw new Error(
          'Aguarde o encerramento do acompanhamento da exclusão.',
        )
      }

      const record = uncertainEdits.find(
        (edit) => edit.topicoId === topicoId,
      )

      if (!record) {
        throw new Error(
          'Não existe uma edição pendente para este tópico.',
        )
      }

      const key = recordKey(concursoId, disciplinaId, topicoId)

      reconciliationInProgressRef.current = true
      setIsReconciling(true)
      setEditResolutionInProgress({ topicoId, action: 'reconcile' })

      try {
        const topic = await requestGet<ConcursoTopico>(
          `${listPath}/${topicoId}`,
        )

        if (topic.id !== topicoId) {
          throw new Error(
            'A API retornou um tópico diferente do solicitado.',
          )
        }

        if (matchesRequest(topic, record.requested)) {
          clearEditUncertain(concursoId, disciplinaId, topicoId)
          setEditResults((previous) => {
            const next = { ...previous }
            delete next[key]
            return next
          })
          setStatePreservingGlobal({ status: 'success', mode: 'edit', topic })

          return { status: 'updated', topic }
        }

        setEditResults((previous) => ({
          ...previous,
          [key]: {
            recordTimestamp: record.timestamp,
            result: {
              status: 'different',
              topic,
              message:
                'O tópico existe, mas os dados atuais diferem dos enviados. A edição não será repetida automaticamente. Decida explicitamente como resolver.',
            },
          },
        }))

        return { status: 'different', topic }
      } catch (error: unknown) {
        if (isHttpError(error) && error.status === 404) {
          clearEditUncertain(concursoId, disciplinaId, topicoId)
          setEditResults((previous) => {
            const next = { ...previous }
            delete next[key]
            return next
          })
          setStatePreservingGlobal({
            status: 'not-found',
            message: 'O tópico não foi encontrado durante a reconciliação.',
          })

          return { status: 'missing' }
        }

        const message = getErrorMessage(
          error,
          'Não foi possível consultar o tópico para reconciliar a edição.',
        )

        setEditResults((previous) => ({
          ...previous,
          [key]: {
            recordTimestamp: record.timestamp,
            result: { status: 'unavailable', message },
          },
        }))

        return { status: 'unavailable', message }
      } finally {
        reconciliationInProgressRef.current = false
        setIsReconciling(false)
        setEditResolutionInProgress(null)
      }
    },
    [
      uncertainEdits,
      requestGet,
      listPath,
      clearEditUncertain,
      setStatePreservingGlobal,
      concursoId,
      disciplinaId,
    ],
  )


  // Helpers da resolução de edições incertas: resultado amarrado
  // ao registro e remoção da pendência sempre acompanhada do
  // resultado associado, sem tocar nas demais pendências.
  const setEditResult = useCallback(
    (
      topicoId: number,
      recordTimestamp: number,
      result: EditReconciliationState | null,
    ): void => {
      const key = recordKey(concursoId, disciplinaId, topicoId)

      setEditResults((previous) => {
        if (result === null) {
          if (!(key in previous)) return previous
          const next = { ...previous }
          delete next[key]
          return next
        }
        return {
          ...previous,
          [key]: { recordTimestamp, result },
        }
      })
    },
    [concursoId, disciplinaId],
  )

  const clearUncertainEditRecord = useCallback(
    (topicoId: number): void => {
      clearEditUncertain(concursoId, disciplinaId, topicoId)
      setEditResults((previous) => {
        const key = recordKey(concursoId, disciplinaId, topicoId)
        if (!(key in previous)) return previous
        const next = { ...previous }
        delete next[key]
        return next
      })
    },
    [clearEditUncertain, concursoId, disciplinaId],
  )

  // Pré-condições compartilhadas das decisões (usar dados atuais
  // ou reaplicar): registro pendente, última reconciliação deste
  // registro 'different' e nenhuma operação incompatível. Uma
  // consulta antiga não autoriza a decisão: cada uma reconfirma
  // com GET individual antes de resolver. A incompatibilidade com
  // exclusão incerta de um ancestral só é conhecida com a lista
  // atual, conferida dentro de cada decisão antes de remover a
  // pendência ou enviar o PUT.
  const ensureEditResolutionAvailable = useCallback(
    (topicoId: number): UncertainTopicEdit => {
      if (submissionInProgressRef.current) {
        throw new Error(
          'Aguarde a operação de tópico em andamento antes de resolver a edição.',
        )
      }

      if (reconciliationInProgressRef.current) {
        throw new Error('Já existe uma reconciliação em andamento.')
      }

      if (releaseInProgressRef.current) {
        throw new Error(
          'Aguarde o encerramento do acompanhamento da exclusão.',
        )
      }

      if (
        pendingCreateRef.current !== null &&
        (pendingCreateRef.current.concursoId !== concursoId ||
          pendingCreateRef.current.disciplinaId !== disciplinaId)
      ) {
        pendingCreateRef.current = null
      }

      if (pendingCreateRef.current !== null) {
        throw new Error(
          'Reconcilie o cadastro anterior antes de resolver a edição.',
        )
      }

      if (state.status === 'sync-failed' || state.status === 'not-found') {
        throw new Error(
          'Atualize a lista antes de resolver a edição incerta.',
        )
      }

      if (unverifiedDeletionIds.length > 0) {
        throw new Error(
          'Consulte novamente cada exclusão pendente antes de resolver a edição.',
        )
      }

      const record = uncertainEdits.find(
        (edit) => edit.topicoId === topicoId,
      )

      if (!record) {
        throw new Error(
          'Não existe uma edição pendente para este tópico.',
        )
      }

      if (
        uncertainDeletions.some(
          (deletion) => deletion.topicoId === topicoId,
        )
      ) {
        throw new Error(
          'Este tópico possui uma exclusão não reconciliada. Resolva a exclusão antes de resolver a edição.',
        )
      }

      const entry =
        editResults[recordKey(concursoId, disciplinaId, topicoId)]

      if (
        entry?.recordTimestamp !== record.timestamp ||
        entry.result.status !== 'different'
      ) {
        throw new Error(
          'Consulte o tópico antes de decidir como resolver a edição incerta.',
        )
      }

      return record
    },
    [
      uncertainEdits,
      uncertainDeletions,
      unverifiedDeletionIds,
      editResults,
      state.status,
      concursoId,
      disciplinaId,
    ],
  )

  // Resolução confirmada (dados atuais mantidos, reaplicação
  // aceita ou tópico ausente): remove somente esta pendência e
  // confere a atualização da lista. Se a conferência falhar, o
  // estado global vira sync-failed e a interface oferece somente
  // atualizar a lista — sem repetir mutação já confirmada.
  const confirmEditResolved = useCallback(
    async (topicoId: number, topic: ConcursoTopico | null): Promise<void> => {
      clearUncertainEditRecord(topicoId)

      try {
        await verifyListRefresh()
      } catch {
        const message =
          topic === null
            ? 'O tópico não foi encontrado, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.'
            : 'A edição foi resolvida, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.'

        setState({ status: 'sync-failed', mode: 'edit', message })

        throw new MutationSyncError(message)
      }

      if (topic !== null) {
        setStatePreservingGlobal({
          status: 'success',
          mode: 'edit',
          topic,
        })
      } else {
        setStatePreservingGlobal({
          status: 'not-found',
          message: 'O tópico não foi encontrado durante a resolução.',
        })
      }
    },
    [clearUncertainEditRecord, verifyListRefresh, setStatePreservingGlobal],
  )

  // Decisão explícita de usar os dados atuais do servidor,
  // encerrando o acompanhamento da edição original. Reconfirma
  // com nova consulta e com a lista atual (região protegida por
  // exclusão incerta) antes de remover a pendência; nunca envia
  // PUT. Isto não cancela retroativamente o PUT original, que
  // ainda pode ser concluído depois pelo servidor.
  const keepCurrentTopicAfterUncertainEdit = useCallback(
    async (topicoId: number): Promise<KeepCurrentTopicResult> => {
      const record = ensureEditResolutionAvailable(topicoId)

      reconciliationInProgressRef.current = true
      setIsReconciling(true)
      setEditResolutionInProgress({ topicoId, action: 'keep' })

      try {
        let topic: ConcursoTopico

        try {
          topic = await requestGet<ConcursoTopico>(
            `${listPath}/${topicoId}`,
          )

          if (topic.id !== topicoId) {
            throw new Error(
              'A API retornou um tópico diferente do solicitado.',
            )
          }
        } catch (error: unknown) {
          if (isHttpError(error) && error.status === 404) {
            await confirmEditResolved(topicoId, null)
            return { status: 'missing' }
          }

          const message = getErrorMessage(
            error,
            'Não foi possível reconfirmar o tópico para usar os dados atuais. Consulte novamente antes de decidir.',
          )

          setEditResult(topicoId, record.timestamp, {
            status: 'unavailable',
            message,
          })

          return { status: 'unavailable', message }
        }

        // Lista atual antes de remover: se o tópico entrou na
        // região de uma exclusão incerta (ele ou um ancestral), a
        // decisão espera a exclusão ser resolvida. Falha de
        // consulta preserva a pendência e exige nova consulta.
        let topics: ConcursoTopico[]

        try {
          topics = await topicsForProtection()
        } catch (error: unknown) {
          const message = getErrorMessage(
            error,
            'Não foi possível atualizar a lista para usar os dados atuais. Consulte novamente antes de decidir.',
          )

          setEditResult(topicoId, record.timestamp, {
            status: 'unavailable',
            message,
          })

          return { status: 'unavailable', message }
        }

        const protectedIds = collectProtectedTopicIds(
          topics,
          uncertainDeletions.map((deletion) => deletion.topicoId),
        )

        if (protectedIds.has(topicoId)) {
          const message =
            'Este tópico está na região de uma exclusão ainda não confirmada. Resolva a exclusão antes de resolver a edição.'

          setEditResult(topicoId, record.timestamp, {
            status: 'different',
            topic,
            message,
          })

          return { status: 'unavailable', message }
        }

        await confirmEditResolved(topicoId, topic)

        return { status: 'kept', topic }
      } finally {
        reconciliationInProgressRef.current = false
        setIsReconciling(false)
        setEditResolutionInProgress(null)
      }
    },
    [
      ensureEditResolutionAvailable,
      requestGet,
      listPath,
      topicsForProtection,
      uncertainDeletions,
      confirmEditResolved,
      setEditResult,
    ],
  )

  // Reaplicação explícita dos valores originalmente enviados.
  // Reconfirma com nova consulta: 404 ou dados já iguais resolvem
  // sem PUT; dados ainda diferentes só enviam exatamente um PUT
  // depois de revalidar, na árvore atual, o pai solicitado e as
  // regiões protegidas — sem enfraquecer ensureOperationSafe,
  // que bloquearia o próprio registro pendente. Nunca limpa o
  // registro antes de confirmar o resultado da nova tentativa.
  const retryEditAfterUncertainOutcome = useCallback(
    async (topicoId: number): Promise<RetryTopicEditResult> => {
      const record = ensureEditResolutionAvailable(topicoId)

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setEditResolutionInProgress({ topicoId, action: 'retry' })

      try {
        let freshTopic: ConcursoTopico

        try {
          freshTopic = await requestGet<ConcursoTopico>(
            `${listPath}/${topicoId}`,
          )

          if (freshTopic.id !== topicoId) {
            throw new Error(
              'A API retornou um tópico diferente do solicitado.',
            )
          }
        } catch (error: unknown) {
          if (isHttpError(error) && error.status === 404) {
            await confirmEditResolved(topicoId, null)
            return { status: 'missing' }
          }

          const message = getErrorMessage(
            error,
            'Não foi possível reconfirmar o tópico para reaplicar as alterações. Consulte novamente antes de decidir.',
          )

          setEditResult(topicoId, record.timestamp, {
            status: 'unavailable',
            message,
          })

          return { status: 'unavailable', message }
        }

        if (matchesRequest(freshTopic, record.requested)) {
          await confirmEditResolved(topicoId, freshTopic)
          return { status: 'updated', topic: freshTopic }
        }

        // Hierarquia atual antes do PUT: o pai solicitado pode
        // ter deixado de existir, virado descendente do tópico
        // editado ou entrado em região protegida enquanto a
        // edição estava pendente.
        let topics: ConcursoTopico[]

        try {
          topics = await topicsForProtection()
        } catch (error: unknown) {
          const message = getErrorMessage(
            error,
            'Não foi possível consultar a lista atual para reaplicar as alterações. Consulte novamente antes de decidir.',
          )

          setEditResult(topicoId, record.timestamp, {
            status: 'unavailable',
            message,
          })

          return { status: 'unavailable', message }
        }

        const protectedIds = collectProtectedTopicIds(
          topics,
          uncertainDeletions.map((deletion) => deletion.topicoId),
        )
        const parentId = record.requested.topicoPaiId
        const descendants = collectDescendantIds(topics, topicoId)

        const invalidReason =
          protectedIds.has(topicoId)
            ? 'Este tópico está na região de uma exclusão ainda não confirmada. Resolva a exclusão antes de reaplicar as alterações.'
            : parentId !== null && parentId === topicoId
              ? 'O tópico pai solicitado é o próprio tópico. Use os dados atuais ou revise a situação antes de reaplicar.'
              : parentId !== null &&
                  !topics.some((topic) => topic.id === parentId)
                ? 'O tópico pai solicitado não existe mais. Use os dados atuais ou revise a situação antes de reaplicar.'
                : parentId !== null && descendants.has(parentId)
                  ? 'O tópico pai solicitado passou a ser descendente deste tópico e criaria um ciclo. Use os dados atuais ou revise a situação antes de reaplicar.'
                  : parentId !== null && protectedIds.has(parentId)
                    ? 'O tópico pai solicitado está na região de uma exclusão ainda não confirmada. Resolva a exclusão antes de reaplicar as alterações.'
                    : null

        if (invalidReason !== null) {
          // Sem PUT e com a pendência mantida; o resultado segue
          // 'different' para a decisão de usar os dados atuais
          // continuar disponível.
          setEditResult(topicoId, record.timestamp, {
            status: 'different',
            topic: freshTopic,
            message: invalidReason,
          })

          return { status: 'unavailable', message: invalidReason }
        }

        setEditResult(topicoId, record.timestamp, {
          status: 'different',
          topic: freshTopic,
        })

        try {
          const topic = await requestPut<
            ConcursoTopico,
            ConcursoTopicoRequest
          >(`${listPath}/${topicoId}`, record.requested)

          if (topic.id !== topicoId) {
            throw new Error(
              'A API retornou um tópico diferente do solicitado.',
            )
          }

          await confirmEditResolved(topicoId, topic)

          return { status: 'updated', topic }
        } catch (error: unknown) {
          if (error instanceof MutationSyncError) throw error

          if (isHttpError(error) && error.status === 404) {
            await confirmEditResolved(topicoId, null)
            return { status: 'missing' }
          }

          // Incerto ou erro HTTP definido: a pendência original
          // permanece e o resultado anterior é descartado, para
          // nenhuma decisão se apoiar em consulta velha.
          const message = isUncertainFailure(error)
            ? 'Não foi possível confirmar o resultado da reaplicação. Consulte o tópico antes de decidir o próximo passo.'
            : getErrorMessage(
                error,
                'Não foi possível reaplicar as alterações. Consulte o tópico antes de decidir o próximo passo.',
              )

          setEditResult(topicoId, record.timestamp, {
            status: 'unavailable',
            message,
          })

          return { status: 'unavailable', message }
        }
      } finally {
        submissionInProgressRef.current = false
        setIsSubmitting(false)
        setEditResolutionInProgress(null)
      }
    },
    [
      ensureEditResolutionAvailable,
      requestGet,
      requestPut,
      listPath,
      topicsForProtection,
      uncertainDeletions,
      confirmEditResolved,
      setEditResult,
    ],
  )

  // Liberação explícita do acompanhamento de uma exclusão
  // incerta, por decisão do usuário após confirmação de risco no
  // painel. Pré-condições validadas aqui, não só no botão: existe
  // registro para concurso+disciplina+tópico e o último resultado
  // válido da reconciliação DESTE registro (mesmo timestamp) é
  // 'exists' — que só é gravado depois de GET individual 200 E
  // atualização da lista bem-sucedida. Falha de consulta ou de
  // lista grava 'unavailable' e recusa a liberação; registro
  // apenas verificado (criado nesta montagem) também não basta;
  // resultado/verificação de um registro anterior do mesmo
  // tópico, reconciliado antes de ele ser liberado/limpo
  // (inclusive por outra instância), não libera o registro novo.
  // Com falha de sincronização ou não encontrado pendentes, a
  // liberação também é recusada: primeiro atualize a lista —
  // o resultado 'exists' é preservado e a liberação pode ser
  // refeita depois, sem beco sem saída. Remove somente este
  // registro, sem chamar POST/PUT/DELETE e sem tocar nas demais
  // pendências. Isto não cancela nem desfaz o DELETE original.
  //
  // Se a remoção não puder ser gravada no sessionStorage, a
  // liberação vale nesta tela e isDeletePersistenceUnavailable
  // passa a (ou continua a) ser exposto: o painel mantém o aviso
  // global de que a pendência pode reaparecer ao recarregar.
  // Recusar a liberação nesse caso criaria um beco sem saída
  // quando o armazenamento falha sempre (o registro voltaria a
  // cada recarregamento sem nunca poder ser liberado); aceitar
  // com aviso persistente preserva a decisão do usuário nesta
  // sessão e, se o registro reaparecer, ele volta protegido e
  // pode ser reconciliado/liberado de novo.
  const releaseDeleteTracking = useCallback(
    (topicoId: number): void => {
      if (releaseInProgressRef.current) {
        throw new Error(
          'Já existe um encerramento de acompanhamento em andamento.',
        )
      }

      if (submissionInProgressRef.current) {
        throw new Error(
          'Aguarde a operação de tópico em andamento antes de encerrar o acompanhamento.',
        )
      }

      if (reconciliationInProgressRef.current) {
        throw new Error(
          'Aguarde a reconciliação em andamento antes de encerrar o acompanhamento.',
        )
      }

      const record = uncertainDeletions.find(
        (deletion) => deletion.topicoId === topicoId,
      )

      if (!record) {
        throw new Error(
          'Não existe uma exclusão pendente para este tópico.',
        )
      }

      if (state.status === 'sync-failed' || state.status === 'not-found') {
        throw new Error(
          'Atualize a lista antes de encerrar o acompanhamento da exclusão.',
        )
      }

      const key = recordKey(concursoId, disciplinaId, topicoId)
      const entry = deleteResults[key]

      if (
        entry?.recordTimestamp !== record.timestamp ||
        entry.result.status !== 'exists' ||
        verifiedDeletionTimestamps.get(key) !== record.timestamp
      ) {
        throw new Error(
          'Consulte novamente a exclusão e confirme que o tópico ainda existe antes de encerrar o acompanhamento.',
        )
      }

      releaseInProgressRef.current = true
      setIsReleasingDeleteTracking(true)

      try {
        clearDeleteUncertain(concursoId, disciplinaId, topicoId)
        setDeleteResults((previous) => {
          const next = { ...previous }
          delete next[key]
          return next
        })
        setVerifiedDeletionTimestamps((previous) => {
          if (!previous.has(key)) return previous
          const next = new Map(previous)
          next.delete(key)
          return next
        })
        // Sem sobrescrever cadastro incerto/falha de sincronização
        // que ainda exigem ação do usuário.
        setStatePreservingGlobal({ status: 'idle' })
      } finally {
        releaseInProgressRef.current = false
        setIsReleasingDeleteTracking(false)
      }
    },
    [
      uncertainDeletions,
      deleteResults,
      verifiedDeletionTimestamps,
      state.status,
      clearDeleteUncertain,
      setStatePreservingGlobal,
      concursoId,
      disciplinaId,
    ],
  )

  const acceptPossibleMatch = useCallback((): ConcursoTopico | null => {
    const pending = pendingCreateRef.current

    if (
      pending === null ||
      pending.concursoId !== concursoId ||
      pending.disciplinaId !== disciplinaId ||
      submissionInProgressRef.current ||
      reconciliationInProgressRef.current ||
      state.status !== 'uncertain' ||
      !state.possibleMatch
    ) {
      return null
    }

    const topic = state.possibleMatch
    pendingCreateRef.current = null

    setState({
      status: 'reconciled',
      topic,
      message:
        'Você optou por utilizar o registro existente. Não foi possível determinar se ele foi criado pela requisição original.',
    })

    return topic
  }, [state, concursoId, disciplinaId])

  const reset = useCallback(() => {
    if (
      submissionInProgressRef.current ||
      reconciliationInProgressRef.current
    ) {
      return
    }

    // Cadastro incerto de outro contexto não impede o reset do
    // contexto atual; o do contexto atual continua bloqueando.
    if (
      pendingCreateRef.current !== null &&
      (pendingCreateRef.current.concursoId !== concursoId ||
        pendingCreateRef.current.disciplinaId !== disciplinaId)
    ) {
      pendingCreateRef.current = null
    }

    if (pendingCreateRef.current !== null) {
      return
    }

    // Reset só limpa o estado global: registros persistidos de
    // exclusão/edição incerta permanecem até serem reconciliados.
    setState({ status: 'idle' })
  }, [concursoId, disciplinaId])

  return {
    state,
    isSubmitting,
    isReconciling,
    uncertainDeletions,
    deleteReconciliationResults,
    deleteResolutionInProgress,
    unverifiedDeletionIds,
    uncertainEdits,
    isDeletePersistenceUnavailable,
    isEditPersistenceUnavailable,
    isReleasingDeleteTracking,
    editReconciliationResults,
    editResolutionInProgress,
    createTopic,
    updateTopic,
    deleteTopic,
    reconcile,
    reconcileDelete,
    reconcileEdit,
    keepCurrentTopicAfterUncertainEdit,
    retryEditAfterUncertainOutcome,
    releaseDeleteTracking,
    acceptPossibleMatch,
    reset,
  }
}
