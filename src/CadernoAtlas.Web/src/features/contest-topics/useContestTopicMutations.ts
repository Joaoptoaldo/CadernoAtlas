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
  ConcursoTopico,
  ConcursoTopicoRequest,
  StatusTopicoEdital,
} from './contestTopicTypes'
import {
  useContestTopicUncertainDeletions,
  type UncertainTopicDeletion,
} from './useContestTopicUncertainDeletions'

interface UseContestTopicMutationsOptions {
  concursoId: number
  disciplinaId: number
  apiGet?: typeof apiGet
  apiPost?: typeof apiPost
  apiPut?: typeof apiPut
  apiDelete?: typeof apiDelete
}

export type TopicMutationMode = 'create' | 'edit' | 'delete'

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
      mode: TopicMutationMode
      message: string
      reconciliationError?: string
      possibleMatch?: ConcursoTopico
      topicId?: number
      topicDescricao?: string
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

interface PendingCreate {
  mode: 'create'
  concursoId: number
  disciplinaId: number
  request: ConcursoTopicoRequest
  baselineIds: Set<number>
}

interface PendingEdit {
  mode: 'edit'
  concursoId: number
  disciplinaId: number
  id: number
  request: ConcursoTopicoRequest
}

interface PendingDelete {
  mode: 'delete'
  concursoId: number
  disciplinaId: number
  id: number
  descricao: string
  ordem: number
  topicoPaiId: number | null
  status: StatusTopicoEdital
}

type PendingMutation = PendingCreate | PendingEdit | PendingDelete

interface UseContestTopicMutationsReturn {
  state: TopicMutationState
  isSubmitting: boolean
  isReconciling: boolean
  createTopic: (request: ConcursoTopicoRequest) => Promise<ConcursoTopico>
  updateTopic: (
    id: number,
    request: ConcursoTopicoRequest,
  ) => Promise<ConcursoTopico>
  deleteTopic: (topic: ConcursoTopico) => Promise<void>
  reconcile: () => Promise<ConcursoTopico | null>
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

// Converte um registro de exclusão incerta persistido em
// sessionStorage no estado incerto e na operação pendente que a
// reconciliação precisa. Retorna null quando não há registro.
// O registro guarda só a identidade da operação (concurso, disciplina
// e tópico) e os dados de exibição; pai e status do tópico excluído
// não são necessários para reconciliar — a consulta individual do
// tópico pai decide pela cascata inteira.
function toRestoredUncertainDelete(
  record: UncertainTopicDeletion | undefined,
): {
  pending: PendingDelete
  state: TopicMutationState
} | null {
  if (!record) return null

  return {
    pending: {
      mode: 'delete',
      concursoId: record.concursoId,
      disciplinaId: record.disciplinaId,
      id: record.topicoId,
      descricao: record.descricao,
      ordem: record.ordem,
      topicoPaiId: null,
      status: 'Pendente',
    },
    state: {
      status: 'uncertain',
      mode: 'delete',
      message:
        'A exclusão deste tópico não foi confirmada. Consulte o tópico antes de decidir o próximo passo.',
      topicId: record.topicoId,
      topicDescricao: record.descricao,
    },
  }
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
    uncertainDeletions,
    registerDeleteUncertain,
    clearDeleteUncertain,
    isDeleteUncertain,
  } = useContestTopicUncertainDeletions()

  // Recupera uma exclusão incerta registrada em sessionStorage nesta
  // aba (por exemplo, após recarregar a página) e a recoloca no
  // estado incerto, sem reenviar o DELETE. A reconciliação acontece
  // somente quando o usuário escolhe consultar novamente.
  // O estado inicial é derivado diretamente do registro persistido
  // (inicialização preguiçosa); se o registro surgir depois, a
  // interface o exibe via displayState e a operação pendente é
  // preenchida preguiçosamente em ensureOperationAvailable e em
  // reconcile. Não há setState dentro de efeito nem leitura de refs
  // durante a renderização.
  const restoredDelete = toRestoredUncertainDelete(
    uncertainDeletions.find(
      (deletion) =>
        deletion.concursoId === concursoId &&
        deletion.disciplinaId === disciplinaId,
    ),
  )

  const [state, setState] = useState<TopicMutationState>(
    restoredDelete?.state ?? { status: 'idle' },
  )
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isReconciling, setIsReconciling] = useState(false)

  const submissionInProgressRef = useRef(false)
  const reconciliationInProgressRef = useRef(false)
  const pendingMutationRef = useRef<PendingMutation | null>(
    restoredDelete?.pending ?? null,
  )

  // Quando o estado interno ainda está ocioso mas existe um registro
  // persistido para este concurso e disciplina, a interface exibe a
  // exclusão como incerta. A derivação acontece durante a
  // renderização, sem ler refs e sem setState em efeito; a operação
  // pendente correspondente só é preenchida preguiçosamente em
  // ensureOperationAvailable e em reconcile, fora da renderização.
  const displayState: TopicMutationState =
    state.status === 'idle' && restoredDelete
      ? restoredDelete.state
      : state

  // O estado interno pertence ao contexto exibido (concurso e
  // disciplina): ao trocar de contexto sem remontar o painel, ele é
  // ajustado durante a renderização (padrão recomendado do React
  // para ajustar estado quando uma prop muda) para o estado do novo
  // contexto — incerto restaurado, quando houver registro persistido
  // para ele, ou ocioso. Nenhuma ref é lida ou escrita aqui: a
  // operação pendente de outro contexto é descartada preguiçosamente
  // em ensureOperationAvailable, reconcile e reset. Uma operação em
  // andamento não é interrompida pela troca: o ajuste é adiado até
  // ela terminar, e o resultado dela ainda é aplicado ao final.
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
      const nextRestored = toRestoredUncertainDelete(
        uncertainDeletions.find(
          (deletion) =>
            deletion.concursoId === concursoId &&
            deletion.disciplinaId === disciplinaId,
        ),
      )

      setState(nextRestored?.state ?? { status: 'idle' })
    }
  }

  const ensureOperationAvailable = useCallback(() => {
    if (submissionInProgressRef.current) {
      throw new Error('Já existe uma operação de tópico em andamento.')
    }

    if (reconciliationInProgressRef.current) {
      throw new Error('Aguarde a reconciliação em andamento.')
    }

    // Uma operação pendente de outro contexto (outro concurso ou
    // outra disciplina) não bloqueia o contexto atual: ela é
    // descartada aqui, e o registro persistido deste contexto, se
    // houver, é restaurado abaixo.
    if (
      pendingMutationRef.current !== null &&
      (pendingMutationRef.current.concursoId !== concursoId ||
        pendingMutationRef.current.disciplinaId !== disciplinaId)
    ) {
      pendingMutationRef.current = null
    }

    if (pendingMutationRef.current !== null) {
      throw new Error(
        'Reconcilie a operação anterior antes de iniciar outra alteração.',
      )
    }

    // Restauração preguiçosa: se existe um registro persistido para
    // este contexto (por exemplo, após trocar de disciplina sem
    // remontar o painel), ele passa a ser a operação pendente e
    // bloqueia qualquer nova alteração até ser reconciliado.
    const restored = toRestoredUncertainDelete(
      uncertainDeletions.find(
        (deletion) =>
          deletion.concursoId === concursoId &&
          deletion.disciplinaId === disciplinaId,
      ),
    )

    if (restored) {
      pendingMutationRef.current = restored.pending
      setState(restored.state)
      throw new Error(
        'Reconcilie a operação anterior antes de iniciar outra alteração.',
      )
    }
  }, [uncertainDeletions, concursoId, disciplinaId])

  // Confere se a lista pode ser atualizada após uma mutação
  // confirmada. Se a consulta falhar, a mutação não é repetida: o
  // chamador recebe um MutationSyncError e a interface oferece
  // somente uma nova consulta.
  const verifyListRefresh = useCallback(async (): Promise<void> => {
    const topicos = await requestGet<ConcursoTopico[]>(listPath)

    if (!Array.isArray(topicos)) {
      throw new Error('A API retornou uma lista inválida de tópicos.')
    }
  }, [requestGet, listPath])

  const createTopic = useCallback(
    async (request: ConcursoTopicoRequest): Promise<ConcursoTopico> => {
      ensureOperationAvailable()

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'create' })

      const normalizedRequest = normalizeRequest(request)

      try {
        // Registra os IDs existentes antes de enviar o cadastro.
        // Se a consulta falhar, o POST não será enviado.
        const existingTopics =
          await requestGet<ConcursoTopico[]>(listPath)

        if (!Array.isArray(existingTopics)) {
          throw new Error(
            'Não foi possível verificar a lista de tópicos. O cadastro não foi enviado.',
          )
        }

        pendingMutationRef.current = {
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

        pendingMutationRef.current = null

        try {
          await verifyListRefresh()
        } catch {
          const message =
            'O tópico foi cadastrado, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.'

          setState({ status: 'sync-failed', mode: 'create', message })

          throw new MutationSyncError(message)
        }

        setState({
          status: 'success',
          mode: 'create',
          topic,
        })

        return topic
      } catch (error: unknown) {
        if (error instanceof MutationSyncError) throw error

        if (
          pendingMutationRef.current !== null &&
          isUncertainFailure(error)
        ) {
          setState({
            status: 'uncertain',
            mode: 'create',
            message:
              'Não foi possível confirmar o resultado do cadastro. Consulte a lista antes de decidir o próximo passo.',
          })
        } else if (isHttpError(error) && error.status === 404) {
          // A disciplina (ou o concurso) foi excluída entre a
          // abertura do painel e o envio: não é falha incerta nem
          // erro genérico, é um fato terminal — o destino do
          // cadastro não existe mais.
          pendingMutationRef.current = null
          setState({
            status: 'not-found',
            message:
              'A disciplina selecionada não foi encontrada. Atualize a lista de disciplinas.',
          })
        } else {
          pendingMutationRef.current = null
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
      ensureOperationAvailable,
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
    ): Promise<ConcursoTopico> => {
      ensureOperationAvailable()

      if (!Number.isInteger(id) || id <= 0) {
        throw new Error('Informe um identificador válido para o tópico.')
      }

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'edit' })

      const normalizedRequest = normalizeRequest(request)

      pendingMutationRef.current = {
        mode: 'edit',
        concursoId,
        disciplinaId,
        id,
        request: normalizedRequest,
      }

      try {
        const topic = await requestPut<
          ConcursoTopico,
          ConcursoTopicoRequest
        >(`${listPath}/${id}`, normalizedRequest)

        pendingMutationRef.current = null

        try {
          await verifyListRefresh()
        } catch {
          const message =
            'O tópico foi atualizado, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.'

          setState({ status: 'sync-failed', mode: 'edit', message })

          throw new MutationSyncError(message)
        }

        setState({
          status: 'success',
          mode: 'edit',
          topic,
        })

        return topic
      } catch (error: unknown) {
        if (error instanceof MutationSyncError) throw error

        if (isUncertainFailure(error)) {
          setState({
            status: 'uncertain',
            mode: 'edit',
            message:
              'Não foi possível confirmar o resultado da edição. Consulte o tópico antes de decidir o próximo passo.',
          })
        } else if (isHttpError(error) && error.status === 404) {
          pendingMutationRef.current = null
          setState({
            status: 'not-found',
            message: 'O tópico não foi encontrado. Atualize a lista.',
          })
        } else {
          pendingMutationRef.current = null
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
      ensureOperationAvailable,
      requestPut,
      listPath,
      verifyListRefresh,
      concursoId,
      disciplinaId,
    ],
  )

  const deleteTopic = useCallback(
    async (topic: ConcursoTopico): Promise<void> => {
      // A verificação específica vem antes do bloqueio genérico:
      // quando há uma exclusão incerta deste tópico, a mensagem diz
      // exatamente o que falta fazer, em vez da mensagem genérica de
      // "reconcilie a operação anterior".
      if (isDeleteUncertain(concursoId, disciplinaId, topic.id)) {
        throw new Error(
          'Este tópico possui uma exclusão não reconciliada. Reconcilie antes de tentar excluir novamente.',
        )
      }

      ensureOperationAvailable()

      if (!Number.isInteger(topic.id) || topic.id <= 0) {
        throw new Error('Informe um identificador válido para o tópico.')
      }

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'delete' })

      pendingMutationRef.current = {
        mode: 'delete',
        concursoId,
        disciplinaId,
        id: topic.id,
        descricao: topic.descricao,
        ordem: topic.ordem,
        topicoPaiId: topic.topicoPaiId,
        status: topic.status,
      }

      try {
        // Um único DELETE no tópico pai: o backend remove os
        // descendentes em cascata. Nunca excluir filhos um a um.
        await requestDelete(`${listPath}/${topic.id}`)

        pendingMutationRef.current = null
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

        if (isUncertainFailure(error)) {
          // Registra a exclusão incerta em sessionStorage para
          // recuperação nesta aba; não há caminho de abandono.
          registerDeleteUncertain({
            concursoId,
            disciplinaId,
            topicoId: topic.id,
            descricao: topic.descricao,
            ordem: topic.ordem,
          })

          setState({
            status: 'uncertain',
            mode: 'delete',
            message:
              'Não foi possível confirmar o resultado da exclusão. Consulte o tópico antes de decidir o próximo passo.',
            topicId: topic.id,
            topicDescricao: topic.descricao,
          })
        } else if (isHttpError(error) && error.status === 404) {
          // O tópico já não existe no servidor: a exclusão está
          // aplicada (inclusive a cascata), mesmo sem o DELETE ter
          // confirmado. Trata como exclusão reconciliada (padrão das
          // sessões e das disciplinas), para o painel atualizar a
          // lista em vez de deixar um tópico fantasma sem resposta.
          // Não relança o erro: o painel segue o caminho de sucesso
          // e atualiza a lista.
          pendingMutationRef.current = null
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
          pendingMutationRef.current = null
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
      ensureOperationAvailable,
      isDeleteUncertain,
      registerDeleteUncertain,
      clearDeleteUncertain,
      requestDelete,
      listPath,
      verifyListRefresh,
      concursoId,
      disciplinaId,
    ],
  )

  const reconcile = useCallback(async (): Promise<ConcursoTopico | null> => {
    if (submissionInProgressRef.current) {
      throw new Error(
        'Aguarde a operação de tópico em andamento antes de reconciliar.',
      )
    }

    // Restauração preguiçosa: a reconciliação pode ser acionada a
    // partir do estado incerto exibido (derivado do registro
    // persistido) antes de qualquer tentativa de mutação; nesse caso
    // a operação pendente ainda não foi preenchida.
    // Uma operação pendente de outro contexto é descartada antes:
    // ela não pode ser reconciliada no contexto atual.
    if (
      pendingMutationRef.current !== null &&
      (pendingMutationRef.current.concursoId !== concursoId ||
        pendingMutationRef.current.disciplinaId !== disciplinaId)
    ) {
      pendingMutationRef.current = null
    }

    if (pendingMutationRef.current === null) {
      const restored = toRestoredUncertainDelete(
        uncertainDeletions.find(
          (deletion) =>
            deletion.concursoId === concursoId &&
            deletion.disciplinaId === disciplinaId,
        ),
      )

      if (restored) {
        pendingMutationRef.current = restored.pending
      }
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
      }

      if (pending.mode === 'edit') {
        const topic = await requestGet<ConcursoTopico>(
          `${listPath}/${pending.id}`,
        )

        if (topic.id !== pending.id) {
          throw new Error(
            'A API retornou um tópico diferente do solicitado.',
          )
        }

        if (matchesRequest(topic, pending.request)) {
          pendingMutationRef.current = null
          setState({
            status: 'success',
            mode: 'edit',
            topic,
          })

          return topic
        }

        setState({
          status: 'uncertain',
          mode: 'edit',
          message:
            'O tópico existe, mas os dados atuais diferem dos enviados. Não repita a edição automaticamente.',
        })

        return null
      }

      // pending.mode === 'delete': a consulta individual do tópico
      // pai decide pela cascata inteira. 404 significa que ele não
      // existe mais (descendentes incluídos): exclusão reconciliada.
      // 200 significa que ele ainda existe: a exclusão permanece
      // incerta e o DELETE não é reenviado.
      const topic = await requestGet<ConcursoTopico>(
        `${listPath}/${pending.id}`,
      )

      if (topic.id !== pending.id) {
        throw new Error(
          'A API retornou um tópico diferente do solicitado.',
        )
      }

      setState({
        status: 'uncertain',
        mode: 'delete',
        message:
          'O tópico ainda existe. A exclusão não foi confirmada. Não repita a exclusão automaticamente.',
        topicId: pending.id,
        topicDescricao: pending.descricao,
      })

      return null
    } catch (error: unknown) {
      if (
        pending.mode === 'edit' &&
        isHttpError(error) &&
        error.status === 404
      ) {
        // O tópico foi excluído no servidor entre o PUT incerto e a
        // reconciliação: é um fato terminal, não uma incerteza.
        // Resolve para 'not-found' (padrão do referência) e libera
        // novas operações, sem relançar.
        pendingMutationRef.current = null
        setState({
          status: 'not-found',
          message: 'O tópico não foi encontrado durante a reconciliação.',
        })

        return null
      }

      if (
        pending.mode === 'delete' &&
        isHttpError(error) &&
        error.status === 404
      ) {
        pendingMutationRef.current = null
        clearDeleteUncertain(concursoId, disciplinaId, pending.id)

        const deletedTopic: ConcursoTopico = {
          id: pending.id,
          disciplinaEditalId: disciplinaId,
          topicoPaiId: pending.topicoPaiId,
          descricao: pending.descricao,
          ordem: pending.ordem,
          status: pending.status,
        }

        setState({
          status: 'deleted',
          topicId: pending.id,
          topicDescricao: pending.descricao,
          message: 'A exclusão foi confirmada: o tópico não existe mais.',
        })

        return deletedTopic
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
          'Não foi possível consultar os tópicos para reconciliar a operação.',
        ),
        ...(pending.mode === 'delete'
          ? {
              topicId: pending.id,
              topicDescricao: pending.descricao,
            }
          : {}),
        ...(previous.status === 'uncertain' && previous.possibleMatch
          ? { possibleMatch: previous.possibleMatch }
          : {}),
      }))

      throw error
    } finally {
      reconciliationInProgressRef.current = false
      setIsReconciling(false)
    }
  }, [
    requestGet,
    listPath,
    clearDeleteUncertain,
    concursoId,
    disciplinaId,
    uncertainDeletions,
  ])

  const acceptPossibleMatch = useCallback((): ConcursoTopico | null => {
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

    const topic = state.possibleMatch
    pendingMutationRef.current = null

    setState({
      status: 'reconciled',
      topic,
      message:
        'Você optou por utilizar o registro existente. Não foi possível determinar se ele foi criado pela requisição original.',
    })

    return topic
  }, [state])

  const reset = useCallback(() => {
    if (
      submissionInProgressRef.current ||
      reconciliationInProgressRef.current
    ) {
      return
    }

    // Uma operação pendente de outro contexto não impede o reset do
    // contexto atual.
    if (
      pendingMutationRef.current !== null &&
      (pendingMutationRef.current.concursoId !== concursoId ||
        pendingMutationRef.current.disciplinaId !== disciplinaId)
    ) {
      pendingMutationRef.current = null
    }

    if (pendingMutationRef.current !== null) {
      return
    }

    setState({ status: 'idle' })
  }, [concursoId, disciplinaId])

  return {
    state: displayState,
    isSubmitting,
    isReconciling,
    createTopic,
    updateTopic,
    deleteTopic,
    reconcile,
    acceptPossibleMatch,
    reset,
  }
}
