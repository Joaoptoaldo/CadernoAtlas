import './contest-topics.css'
import { useState } from 'react'
import ConfirmActionModal from '../../components/ui/ConfirmActionModal'
import EmptyState from '../../components/ui/EmptyState'
import StatusMessage from '../../components/ui/StatusMessage'
import { isMutationSyncError } from '../shared/mutationOutcome'
import type { ConcursoGerenciado } from '../contest-management/contestManagementTypes'
import type { ConcursoDisciplina } from '../contest-disciplines/contestDisciplineTypes'
import ContestTopicForm from './ContestTopicForm'
import {
  buildContestTopicTree,
  buildParentOptions,
  collectDescendantIds,
  collectProtectedTopicIds,
  suggestTopicOrdem,
  type ContestTopicNode,
} from './contestTopicTree'
import type {
  ConcursoTopico,
  ConcursoTopicoRequest,
} from './contestTopicTypes'
import { useContestTopics } from './useContestTopics'
import { useContestTopicMutations } from './useContestTopicMutations'

interface ContestTopicsPanelProps {
  contest: ConcursoGerenciado
  discipline: ConcursoDisciplina
  onBack: () => void
}

type TopicFormMode = 'create' | 'edit' | null

interface TopicTreeNodeProps {
  node: ContestTopicNode
  // Caminho hierárquico (ancestrais + descrição) para os nomes
  // acessíveis: descrições repetidas em ramos diferentes geram
  // ações distinguíveis, como no seletor de tópico pai.
  path: string
  // Bloqueios por ação e por tópico: a região protegida por uma
  // exclusão incerta bloqueia só as operações que a cascata pode
  // alcançar; ramos independentes continuam liberados.
  isAddSubtopicDisabled: (topic: ConcursoTopico) => boolean
  isEditDisabled: (topic: ConcursoTopico) => boolean
  isDeleteDisabled: (topic: ConcursoTopico) => boolean
  onAddSubtopic: (topic: ConcursoTopico) => void
  onEdit: (topic: ConcursoTopico) => void
  onDelete: (topic: ConcursoTopico) => void
}

// Nó da árvore: só renderiza o resultado de buildContestTopicTree.
// Nenhuma lógica hierárquica vive no JSX — agrupamento, ordem dos
// irmãos e descendentes são responsabilidade de contestTopicTree.
function TopicTreeNode({
  node,
  path,
  isAddSubtopicDisabled,
  isEditDisabled,
  isDeleteDisabled,
  onAddSubtopic,
  onEdit,
  onDelete,
}: TopicTreeNodeProps) {
  const { topic, children } = node

  return (
    <li className="contest-topic-node">
      <div className="contest-topic-row">
        <div className="contest-topic-info">
          <span className="contest-topic-description">
            {topic.descricao}
          </span>
          <span className="contest-topic-meta">
            Ordem {topic.ordem}
            <span className="contest-topic-status">{topic.status}</span>
          </span>
        </div>

        <div className="contest-topic-actions">
          <button
            className="button button-secondary button-small"
            type="button"
            aria-label={`Adicionar subtópico a ${path}`}
            onClick={() => onAddSubtopic(topic)}
            disabled={isAddSubtopicDisabled(topic)}
          >
            Adicionar subtópico
          </button>

          <button
            className="button button-secondary button-small"
            type="button"
            aria-label={`Editar tópico ${path}`}
            onClick={() => onEdit(topic)}
            disabled={isEditDisabled(topic)}
          >
            Editar
          </button>

          <button
            className="button button-danger button-small"
            type="button"
            aria-label={`Excluir tópico ${path}`}
            onClick={() => onDelete(topic)}
            disabled={isDeleteDisabled(topic)}
          >
            Excluir
          </button>
        </div>
      </div>

      {children.length > 0 && (
        <ul className="contest-topic-children" role="list">
          {children.map((child) => (
            <TopicTreeNode
              key={child.topic.id}
              node={child}
              path={`${path} › ${child.topic.descricao}`}
              isAddSubtopicDisabled={isAddSubtopicDisabled}
              isEditDisabled={isEditDisabled}
              isDeleteDisabled={isDeleteDisabled}
              onAddSubtopic={onAddSubtopic}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          ))}
        </ul>
      )}
    </li>
  )
}

// Sub-visão de tópicos de uma disciplina, exibida dentro de
// ContestDisciplinesPanel. Árvore derivada da lista plana da API,
// cadastro de tópicos e subtópicos, edição com mudança de hierarquia,
// exclusão em cascata com confirmação explícita, reconciliação de
// resultados incertos e tratamento de falha de sincronização após
// mutação confirmada.
export default function ContestTopicsPanel({
  contest,
  discipline,
  onBack,
}: ContestTopicsPanelProps) {
  const { state, retry } = useContestTopics({
    concursoId: contest.id,
    disciplinaId: discipline.id,
    active: true,
  })
  const mutations = useContestTopicMutations({
    concursoId: contest.id,
    disciplinaId: discipline.id,
    topics: state.data ?? [],
  })

  const [formMode, setFormMode] = useState<TopicFormMode>(null)
  const [editingTopic, setEditingTopic] = useState<ConcursoTopico | null>(
    null,
  )
  const [createParentId, setCreateParentId] = useState<number | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ConcursoTopico | null>(
    null,
  )
  // Aviso dispensável do painel (operação bloqueada, erro ao
  // encerrar acompanhamento, região que segue protegida).
  const [panelNotice, setPanelNotice] = useState<{
    title: string
    message: string
  } | null>(null)
  // Persistência indisponível reconhecida pelo usuário nesta
  // montagem: até reconhecer, as alterações ficam bloqueadas
  // (pendências podem existir sem recuperação/proteção
  // conhecida); o aviso global continua visível depois do
  // reconhecimento, enquanto a indisponibilidade durar.
  const [
    persistenceWarningAcknowledged,
    setPersistenceWarningAcknowledged,
  ] = useState(false)
  // Exclusão incerta aguardando confirmação explícita de
  // encerramento do acompanhamento. Enquanto a confirmação está
  // aberta (ou a liberação em processamento), nenhuma mutação é
  // permitida.
  const [releaseTargetId, setReleaseTargetId] = useState<number | null>(
    null,
  )
  // Edição incerta aguardando confirmação de uma das decisões
  // explícitas (usar dados atuais ou reaplicar). A resolução em
  // si pertence ao banner/hook, não ao formulário.
  const [keepCurrentTargetId, setKeepCurrentTargetId] = useState<
    number | null
  >(null)
  const [retryEditTargetId, setRetryEditTargetId] = useState<
    number | null
  >(null)

  const mutationState = mutations.state
  // Somente o cadastro incerto ocupa o estado global e bloqueia
  // tudo. Exclusões e edições incertas são registros persistidos
  // individuais: protegem só a região que a operação pendente pode
  // alcançar, sem bloquear ramos independentes nem a navegação.
  const createOutcomeUnknown = mutationState.status === 'uncertain'
  const syncFailed = mutationState.status === 'sync-failed'
  const notFound = mutationState.status === 'not-found'
  const listNotReady = state.status !== 'success'
  const persistenceUnavailable =
    mutations.isDeletePersistenceUnavailable ||
    mutations.isEditPersistenceUnavailable
  const persistenceWarningPending =
    persistenceUnavailable && !persistenceWarningAcknowledged
  // Registros restaurados ainda não consultados nesta montagem:
  // sem árvore verificada, nenhuma mutação é liberada (navegar é).
  const treeUnverified = mutations.unverifiedDeletionIds.length > 0
  const releaseInProgress =
    releaseTargetId !== null || mutations.isReleasingDeleteTracking
  const editDecisionModalOpen =
    keepCurrentTargetId !== null || retryEditTargetId !== null
  const globalBlocked =
    listNotReady ||
    mutations.isSubmitting ||
    mutations.isReconciling ||
    createOutcomeUnknown ||
    syncFailed ||
    treeUnverified ||
    releaseInProgress ||
    editDecisionModalOpen ||
    persistenceWarningPending

  const topics = state.data ?? []
  const topicTree = buildContestTopicTree(topics)
  const pendingDeletionIds = mutations.uncertainDeletions.map(
    (deletion) => deletion.topicoId,
  )
  const protectedIds = collectProtectedTopicIds(
    topics,
    pendingDeletionIds,
  )
  const editUncertainIds = new Set(
    mutations.uncertainEdits.map((edit) => edit.topicoId),
  )
  // Excluir também é bloqueado nos ancestrais de um tópico
  // pendente: a cascata alcançaria a operação não confirmada.
  const deleteBlockedIds = new Set<number>([
    ...protectedIds,
    ...editUncertainIds,
  ])
  for (const topic of topics) {
    const descendants = collectDescendantIds(topics, topic.id)
    const reachesPending = [...pendingDeletionIds, ...editUncertainIds].some(
      (pendingId) => descendants.has(pendingId),
    )
    if (reachesPending) deleteBlockedIds.add(topic.id)
  }

  const parentOptions = buildParentOptions(
    topics,
    formMode === 'edit' && editingTopic ? editingTopic.id : null,
  ).filter((option) => !protectedIds.has(option.id))
  // Caminho hierárquico de cada tópico para os nomes acessíveis
  // dos banners de pendência (descrições repetidas em ramos
  // diferentes geram botões distinguíveis, como nas ações da
  // árvore). Tópico ausente da lista usa a descrição do registro.
  const topicPaths = new Map(
    buildParentOptions(topics).map((option) => [option.id, option.path]),
  )
  // Rótulo do tópico pai nos valores enviados/atuais do banner de
  // edição incerta, pelo caminho hierárquico quando conhecido.
  const parentLabel = (parentId: number | null): string =>
    parentId === null
      ? 'nenhum (tópico principal)'
      : (topicPaths.get(parentId) ?? `tópico ${parentId}`)
  const describeValues = (values: {
    descricao: string
    ordem: number
    topicoPaiId: number | null
    status: string
  }): string =>
    `“${values.descricao}”, ordem ${values.ordem}, tópico pai ${parentLabel(values.topicoPaiId)}, status ${values.status}`

  function isAddSubtopicDisabled(topic: ConcursoTopico): boolean {
    return (
      globalBlocked || formMode !== null || protectedIds.has(topic.id)
    )
  }

  function isEditDisabled(topic: ConcursoTopico): boolean {
    return (
      globalBlocked ||
      formMode !== null ||
      protectedIds.has(topic.id) ||
      editUncertainIds.has(topic.id)
    )
  }

  function isDeleteDisabled(topic: ConcursoTopico): boolean {
    return (
      globalBlocked || formMode !== null || deleteBlockedIds.has(topic.id)
    )
  }
  const deleteDescendantCount = deleteTarget
    ? collectDescendantIds(topics, deleteTarget.id).size
    : 0

  function startCreate(parentId: number | null): void {
    if (
      state.status !== 'success' ||
      globalBlocked ||
      formMode !== null ||
      (parentId !== null && protectedIds.has(parentId))
    ) {
      return
    }

    mutations.reset()
    setEditingTopic(null)
    setCreateParentId(parentId)
    setFormMode('create')
  }

  function startEdit(topic: ConcursoTopico): void {
    if (state.status !== 'success' || isEditDisabled(topic)) {
      return
    }

    mutations.reset()
    setEditingTopic(topic)
    setFormMode('edit')
  }

  async function handleSubmit(
    request: ConcursoTopicoRequest,
  ): Promise<void> {
    if (listNotReady || globalBlocked) return
    // Pendência que surgiu com o formulário aberto (sincronização
    // entre instâncias): avisar no formulário em vez de retornar
    // em silêncio; Cancelar continua disponível.
    if (
      request.topicoPaiId !== null &&
      protectedIds.has(request.topicoPaiId)
    ) {
      throw new Error(
        'O tópico pai entrou na região de uma exclusão ainda não confirmada. Consulte a pendência ou escolha outro tópico pai.',
      )
    }
    if (
      formMode === 'edit' &&
      editingTopic &&
      (protectedIds.has(editingTopic.id) ||
        editUncertainIds.has(editingTopic.id))
    ) {
      throw new Error(
        'Este tópico possui uma operação ainda não confirmada. Consulte a pendência antes de alterá-lo.',
      )
    }

    try {
      if (formMode === 'create') {
        await mutations.createTopic(request)
      } else if (formMode === 'edit' && editingTopic) {
        await mutations.updateTopic(
          editingTopic.id,
          request,
          editingTopic.descricao,
        )
      } else {
        throw new Error('Não foi possível identificar a operação solicitada.')
      }
    } catch (error: unknown) {
      // A falha de sincronização já está refletida no estado da
      // mutação e é exibida no aviso próprio; não deve aparecer
      // como erro do formulário nem provocar nova tentativa.
      if (isMutationSyncError(error)) return

      throw error
    }

    setFormMode(null)
    setEditingTopic(null)
    retry()
  }

  async function handleReconcile(): Promise<void> {
    try {
      if (
        formMode === 'edit' &&
        editingTopic &&
        editUncertainIds.has(editingTopic.id)
      ) {
        const result = await mutations.reconcileEdit(editingTopic.id)

        if (result.status === 'updated' || result.status === 'missing') {
          setFormMode(null)
          setEditingTopic(null)
          retry()
        } else if (result.status === 'different') {
          retry()
        }

        return
      }

      const reconciled = await mutations.reconcile()

      if (!reconciled) return

      setFormMode(null)
      setEditingTopic(null)
      setDeleteTarget(null)
      retry()
    } catch {
      // O hook mantém a incerteza e apresenta o erro da reconciliação.
    }
  }

  async function handleReconcileDelete(topicoId: number): Promise<void> {
    try {
      const result = await mutations.reconcileDelete(topicoId)

      // 200 e 404 atualizam a lista exibida; falha de consulta
      // mantém a pendência e o aviso, sem liberar dependentes.
      if (result.status !== 'unavailable') {
        retry()
      }
    } catch {
      // Pré-condição não atendida; a pendência permanece visível.
    }
  }

  async function handleReconcileEdit(topicoId: number): Promise<void> {
    try {
      const result = await mutations.reconcileEdit(topicoId)

      if (result.status === 'updated' || result.status === 'missing') {
        if (editingTopic?.id === topicoId) {
          setFormMode(null)
          setEditingTopic(null)
        }
        retry()
      } else if (result.status === 'different') {
        // Mostrar os dados atuais na árvore, não só afirmar a
        // diferença na mensagem.
        retry()
      }
    } catch {
      // Pré-condição não atendida; a pendência permanece visível.
    }
  }

  // Decisões explícitas da edição incerta: o hook reconfirma com
  // nova consulta antes de resolver. Ao concluir, fecha somente o
  // formulário do tópico resolvido e atualiza a lista; falha
  // mantém o banner com a mensagem do resultado.
  async function handleConfirmKeepCurrent(): Promise<void> {
    if (keepCurrentTargetId === null) return
    const topicoId = keepCurrentTargetId

    try {
      const result =
        await mutations.keepCurrentTopicAfterUncertainEdit(topicoId)

      if (result.status !== 'unavailable') {
        if (editingTopic?.id === topicoId) {
          setFormMode(null)
          setEditingTopic(null)
        }
        retry()
      }
    } catch (error: unknown) {
      // Falha de sincronização após resolução confirmada: o aviso
      // próprio é exibido e a operação não é repetida.
      if (isMutationSyncError(error)) {
        if (editingTopic?.id === topicoId) {
          setFormMode(null)
          setEditingTopic(null)
        }
        retry()
      }
    } finally {
      setKeepCurrentTargetId(null)
    }
  }

  async function handleConfirmRetryEdit(): Promise<void> {
    if (retryEditTargetId === null) return
    const topicoId = retryEditTargetId

    try {
      const result =
        await mutations.retryEditAfterUncertainOutcome(topicoId)

      if (result.status !== 'unavailable') {
        if (editingTopic?.id === topicoId) {
          setFormMode(null)
          setEditingTopic(null)
        }
        retry()
      }
    } catch (error: unknown) {
      if (isMutationSyncError(error)) {
        if (editingTopic?.id === topicoId) {
          setFormMode(null)
          setEditingTopic(null)
        }
        retry()
      }
    } finally {
      setRetryEditTargetId(null)
    }
  }

  function handleConfirmReleaseDeleteTracking(): void {
    if (releaseTargetId === null) return

    const released = mutations.uncertainDeletions.find(
      (deletion) => deletion.topicoId === releaseTargetId,
    )
    // Pendências restantes cuja região (tópico + descendentes)
    // ainda alcança o tópico liberado — tipicamente um ancestral
    // pendente: liberar o descendente não desprotege a região.
    const stillProtecting = mutations.uncertainDeletions.filter(
      (deletion) =>
        deletion.topicoId !== releaseTargetId &&
        collectProtectedTopicIds(topics, [deletion.topicoId]).has(
          releaseTargetId,
        ),
    )

    try {
      // O hook valida novamente as pré-condições (registro
      // existente e último resultado 'exists' deste registro);
      // nenhuma chamada de mutação é feita pela liberação.
      mutations.releaseDeleteTracking(releaseTargetId)

      if (released && stillProtecting.length > 0) {
        setPanelNotice({
          title: 'Acompanhamento encerrado, região ainda protegida',
          message: `O acompanhamento da exclusão de “${released.descricao}” foi encerrado, mas este tópico continua protegido pela exclusão ainda não confirmada de ${stillProtecting
            .map((deletion) => `“${deletion.descricao}”`)
            .join(', ')}. Consulte essa pendência antes de alterá-lo.`,
        })
      }
    } catch (error: unknown) {
      // Pré-condição mudou com a confirmação aberta: a pendência
      // e as proteções permanecem, e o usuário é avisado em vez
      // de o modal fechar em silêncio.
      setPanelNotice({
        title: 'Não foi possível encerrar o acompanhamento',
        message:
          error instanceof Error && error.message
            ? `${error.message} Nenhum acompanhamento foi encerrado e a pendência permanece protegida.`
            : 'Nenhum acompanhamento foi encerrado e a pendência permanece protegida. Consulte a exclusão novamente antes de tentar encerrar o acompanhamento.',
      })
    } finally {
      setReleaseTargetId(null)
    }
  }

  function handleAcceptPossibleMatch(): ConcursoTopico | null {
    const topic = mutations.acceptPossibleMatch()

    if (!topic) return null

    setFormMode(null)
    setEditingTopic(null)
    retry()

    return topic
  }

  function handleCancelForm(): void {
    mutations.reset()

    // Cadastro incerto não é persistido e prende o formulário;
    // edição incerta está registrada e o aviso do painel mantém a
    // pendência após cancelar.
    if (mutations.state.status === 'uncertain') return

    setFormMode(null)
    setEditingTopic(null)
  }

  async function handleConfirmDelete(): Promise<void> {
    if (!deleteTarget) return

    if (listNotReady || isDeleteDisabled(deleteTarget)) {
      // Pendência que surgiu com o modal aberto: fechar avisando,
      // em vez de fechar em silêncio.
      setPanelNotice({
        title: 'Operação bloqueada',
        message:
          'A exclusão foi bloqueada porque este tópico passou a estar protegido por uma operação ainda não confirmada. Consulte a pendência antes de excluir.',
      })
      setDeleteTarget(null)
      return
    }

    try {
      // Um único DELETE no tópico pai: a cascata de descendentes é
      // do backend. Nunca excluir descendentes individualmente.
      await mutations.deleteTopic(deleteTarget)
      setDeleteTarget(null)
      retry()
    } catch {
      // Erro, incerteza ou falha de sincronização já estão
      // refletidos no estado da mutação e são exibidos nos avisos
      // próprios do painel. O DELETE não é reenviado.
      setDeleteTarget(null)
    }
  }

  function handleRefreshAfterSyncFailure(): void {
    retry()
    mutations.reset()
    // O formulário fecha junto com a atualização: depois de uma
    // mutação confirmada, reenviá-la criaria um tópico duplicado
    // (cadastro) — o aviso afirma que a operação não será repetida,
    // e o formulário aberto contradizia isso. Quando o formulário
    // não está aberto, as duas linhas são inócuas.
    setFormMode(null)
    setEditingTopic(null)
  }

  function handleDismissMutationError(): void {
    mutations.reset()
  }

  function handleDismissNotFound(): void {
    retry()
    mutations.reset()
  }

  function deleteConfirmationMessage(): string {
    if (!deleteTarget) return ''

    const base = `Excluir “${deleteTarget.descricao}”? Esta operação é irreversível pela interface.`

    if (deleteDescendantCount === 1) {
      return `${base} O subtópico descendente também será excluído.`
    }

    if (deleteDescendantCount > 1) {
      return `${base} Os ${deleteDescendantCount} subtópicos descendentes também serão excluídos.`
    }

    return `${base} Todos os subtópicos descendentes também serão excluídos.`
  }

  return (
    <section className="panel" aria-labelledby="contest-topics-panel-title">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">{contest.nome}</p>
          <h2 id="contest-topics-panel-title">Tópicos do edital</h2>
          <p className="panel-description">{discipline.nome}</p>
        </div>

        <div className="contest-management-panel-actions">
          <button
            className="button button-primary"
            type="button"
            onClick={() => startCreate(null)}
            disabled={
              state.status !== 'success' ||
              globalBlocked ||
              formMode !== null
            }
          >
            Cadastrar tópico
          </button>

          <button
            className="button button-secondary"
            type="button"
            onClick={onBack}
            disabled={
              formMode !== null ||
              mutations.isSubmitting ||
              mutations.isReconciling ||
              createOutcomeUnknown ||
              releaseInProgress ||
              editDecisionModalOpen
            }
          >
            Voltar às disciplinas
          </button>

          {state.data && (
            <span className="count-badge" role="img" aria-label={`${state.data.length} ${state.data.length === 1 ? 'tópico' : 'tópicos'}`}>{state.data.length}</span>
          )}
        </div>
      </div>

      {mutationState.status === 'not-found' && (
        <div className="contest-management-uncertain" role="alert">
          <strong>Não encontrado</strong>
          <p>{mutationState.message}</p>
          <button
            className="button button-primary"
            type="button"
            onClick={handleDismissNotFound}
          >
            Atualizar lista
          </button>
        </div>
      )}

      {panelNotice && (
        <div className="contest-management-uncertain" role="alert">
          <strong>{panelNotice.title}</strong>
          <p>{panelNotice.message}</p>
          <button
            className="button button-secondary"
            type="button"
            onClick={() => setPanelNotice(null)}
          >
            Entendi
          </button>
        </div>
      )}

      {persistenceUnavailable && (
        <div className="contest-management-uncertain" role="alert">
          <strong>Armazenamento da aba indisponível</strong>
          <p>
            Não foi possível recuperar as pendências desta aba: o
            armazenamento está indisponível e o acompanhamento está
            apenas em memória, sem garantia de recuperação se a
            página for recarregada. Pendências podem existir sem
            proteção conhecida, e uma remoção ou liberação pode não
            ter sido gravada — nesse caso, a pendência pode
            reaparecer ao recarregar. As proteções conhecidas
            continuam valendo nesta tela.
          </p>
          {persistenceWarningPending && (
            <>
              <p>
                As alterações ficam bloqueadas até você confirmar que
                entendeu este aviso. Consultar as pendências e voltar
                às disciplinas continuam disponíveis.
              </p>
              <button
                className="button button-secondary"
                type="button"
                onClick={() => setPersistenceWarningAcknowledged(true)}
              >
                Entendi, continuar
              </button>
            </>
          )}
        </div>
      )}

      {syncFailed && mutationState.status === 'sync-failed' && (
        <div className="contest-management-uncertain" role="alert">
          <strong>Operação realizada, mas a lista não foi atualizada</strong>
          <p>{mutationState.message}</p>
          <p>
            A operação não será repetida. Atualize a lista para conferir o
            resultado.
          </p>
          <button
            className="button button-primary"
            type="button"
            onClick={handleRefreshAfterSyncFailure}
          >
            Atualizar lista
          </button>
        </div>
      )}

      {mutationState.status === 'error' &&
        mutationState.mode === 'delete' && (
          <div className="contest-management-uncertain" role="alert">
            <strong>Não foi possível excluir o tópico</strong>
            <p>{mutationState.message}</p>
            <button
              className="button button-secondary"
              type="button"
              onClick={handleDismissMutationError}
            >
              Entendi
            </button>
          </div>
        )}

      {mutations.uncertainDeletions.map((deletion) => {
        const result =
          mutations.deleteReconciliationResults[deletion.topicoId]
        const resolutionInProgress =
          mutations.deleteResolutionInProgress?.topicoId ===
          deletion.topicoId
        const unverified = mutations.unverifiedDeletionIds.includes(
          deletion.topicoId,
        )

        return (
          <div
            className="contest-management-uncertain"
            role="alert"
            key={deletion.topicoId}
          >
            <strong>Resultado da exclusão ainda não confirmado</strong>
            <p>
              Exclusão de “{deletion.descricao}” não confirmada.
              Somente este tópico e seus subtópicos estão protegidos:
              os demais ramos podem ser gerenciados normalmente.
            </p>

            {result?.status === 'exists' && result.message && (
              <p>{result.message}</p>
            )}
            {result?.status === 'unavailable' && <p>{result.message}</p>}
            {unverified && !result && (
              <p>
                Consulte novamente para verificar a árvore atual
                antes de alterar os tópicos.
              </p>
            )}

            <button
              className="button button-primary"
              type="button"
              disabled={
                mutations.isSubmitting ||
                mutations.isReconciling ||
                releaseInProgress
              }
              aria-label={`Consultar novamente a exclusão de ${topicPaths.get(deletion.topicoId) ?? deletion.descricao}`}
              onClick={() => void handleReconcileDelete(deletion.topicoId)}
            >
              {resolutionInProgress
                ? 'Consultando...'
                : 'Consultar novamente'}
            </button>

            {result?.status === 'exists' && (
              <button
                className="button button-secondary"
                type="button"
                disabled={
                  mutations.isSubmitting ||
                  mutations.isReconciling ||
                  releaseInProgress ||
                  formMode !== null ||
                  listNotReady ||
                  syncFailed ||
                  notFound ||
                  persistenceWarningPending
                }
                aria-label={`Encerrar acompanhamento e liberar tópico ${topicPaths.get(deletion.topicoId) ?? deletion.descricao}`}
                onClick={() => setReleaseTargetId(deletion.topicoId)}
              >
                Encerrar acompanhamento e liberar tópico
              </button>
            )}

            <p className="contest-management-form-note">
              {mutations.isDeletePersistenceUnavailable
                ? 'O acompanhamento desta exclusão está apenas em memória: o armazenamento da aba está indisponível, então a pendência pode não ser recuperada se a página for recarregada. A proteção continua valendo nesta tela. Não repita a exclusão automaticamente: ela pode já ter sido aplicada no servidor, com todos os subtópicos descendentes.'
                : 'A exclusão permanece pendente nesta aba enquanto não for reconciliada, inclusive se a página for recarregada. Não repita a exclusão automaticamente: ela pode já ter sido aplicada no servidor, com todos os subtópicos descendentes.'}
            </p>
          </div>
        )
      })}

      {mutations.uncertainEdits.map((edit) => {
        const result =
          mutations.editReconciliationResults[edit.topicoId]
        const resolution =
          mutations.editResolutionInProgress?.topicoId === edit.topicoId
            ? mutations.editResolutionInProgress.action
            : null
        const path =
          topicPaths.get(edit.topicoId) ?? edit.topicDescricao
        // Decidir espera cadastro incerto, sync-failed/not-found,
        // lista não pronta, árvore não verificada e o aviso de
        // persistência; consultar continua liberado.
        const decisionBlocked =
          mutations.isSubmitting ||
          mutations.isReconciling ||
          releaseInProgress ||
          editDecisionModalOpen ||
          createOutcomeUnknown ||
          syncFailed ||
          notFound ||
          listNotReady ||
          treeUnverified ||
          persistenceWarningPending

        return (
          <div
            className="contest-management-uncertain"
            role="alert"
            key={edit.topicoId}
          >
            <strong>Resultado da edição ainda não confirmado</strong>
            <p>
              Edição de “{edit.topicDescricao}” não confirmada.
              Somente este tópico está protegido: os demais podem ser
              gerenciados normalmente.
            </p>
            <p>Valores enviados: {describeValues(edit.requested)}.</p>

            {result?.status === 'different' && (
              <>
                <p>
                  Dados atuais encontrados na consulta:{' '}
                  {describeValues(result.topic)}. Esses são os dados
                  no momento da consulta; isso não garante que a
                  requisição de edição anterior não possa ser
                  concluída depois. Decida explicitamente como
                  resolver.
                </p>
                {result.message && <p>{result.message}</p>}

                <button
                  className="button button-primary"
                  type="button"
                  disabled={decisionBlocked}
                  aria-label={`Usar dados atuais do servidor para ${path}`}
                  onClick={() => setKeepCurrentTargetId(edit.topicoId)}
                >
                  {resolution === 'keep'
                    ? 'Mantendo...'
                    : 'Usar dados atuais do servidor'}
                </button>

                <button
                  className="button button-primary"
                  type="button"
                  disabled={decisionBlocked}
                  aria-label={`Reaplicar minhas alterações em ${path}`}
                  onClick={() => setRetryEditTargetId(edit.topicoId)}
                >
                  {resolution === 'retry'
                    ? 'Reaplicando...'
                    : 'Reaplicar minhas alterações'}
                </button>
              </>
            )}
            {result?.status === 'unavailable' && <p>{result.message}</p>}

            <button
              className="button button-primary"
              type="button"
              disabled={
                mutations.isSubmitting ||
                mutations.isReconciling ||
                releaseInProgress ||
                editDecisionModalOpen
              }
              aria-label={`Consultar novamente a edição de ${path}`}
              onClick={() => void handleReconcileEdit(edit.topicoId)}
            >
              {resolution === 'reconcile'
                ? 'Consultando...'
                : 'Consultar novamente'}
            </button>

            <p className="contest-management-form-note">
              {mutations.isEditPersistenceUnavailable
                ? 'O acompanhamento desta edição está apenas em memória: o armazenamento da aba está indisponível, então a pendência pode não ser recuperada se a página for recarregada. A proteção continua valendo nesta tela. Não repita a edição automaticamente: ela pode já ter sido aplicada no servidor.'
                : 'A edição permanece pendente nesta aba enquanto não for resolvida, inclusive se a página for recarregada. Não repita a edição automaticamente: ela pode já ter sido aplicada no servidor.'}
            </p>
          </div>
        )
      })}

      {formMode !== null && (
        <ContestTopicForm
          key={
            formMode === 'edit' && editingTopic
              ? `edit-${editingTopic.id}`
              : `create-${createParentId ?? 'root'}`
          }
          mode={formMode}
          initialValue={
            formMode === 'edit' && editingTopic
              ? {
                  descricao: editingTopic.descricao,
                  ordem: editingTopic.ordem,
                  topicoPaiId: editingTopic.topicoPaiId,
                  status: editingTopic.status,
                }
              : {
                  descricao: '',
                  ordem: suggestTopicOrdem(topics, createParentId),
                  topicoPaiId: createParentId,
                  status: 'Pendente',
                }
          }
          parentOptions={parentOptions}
          mutationState={mutationState}
          isEditOutcomeUnknown={
            formMode === 'edit' &&
            editingTopic !== null &&
            editUncertainIds.has(editingTopic.id)
          }
          isEditPersistenceUnavailable={
            mutations.isEditPersistenceUnavailable
          }
          isReconciling={mutations.isReconciling}
          isListReady={!listNotReady}
          onSubmit={handleSubmit}
          onCancel={handleCancelForm}
          onReconcile={handleReconcile}
          onAcceptPossibleMatch={handleAcceptPossibleMatch}
        />
      )}

      {state.status === 'loading' && !state.data && (
        <div className="contest-management-loading" role="status">
          <span className="planning-spinner" aria-hidden="true" />
          <span>Carregando tópicos...</span>
        </div>
      )}

      {state.status === 'error' && !state.data && (
        <StatusMessage
          title="Não foi possível carregar os tópicos"
          description={state.error}
          onRetry={retry}
          variant="danger"
        />
      )}

      {state.status === 'loading' && state.data && (
        <p className="contest-management-refresh-status" role="status">
          Atualizando lista de tópicos...
        </p>
      )}

      {state.status === 'error' && state.data && (
        <StatusMessage
          title="A lista pode estar desatualizada"
          description={state.error}
          onRetry={retry}
          compact
          variant="warning"
        />
      )}

      {state.data && (
        <section
          className="contest-management-list"
          aria-label="Tópicos cadastrados"
        >
          {state.data.length === 0 ? (
            <EmptyState
              title="Nenhum tópico cadastrado"
              description="Os tópicos do edital desta disciplina aparecerão aqui, com seus subtópicos."
              icon="book"
              action={
                <button
                  className="button button-primary"
                  type="button"
                  onClick={() => startCreate(null)}
                  disabled={globalBlocked || formMode !== null}
                >
                  Cadastrar primeiro tópico
                </button>
              }
            />
          ) : (
            // A árvore é derivada da lista plana da API por
            // buildContestTopicTree, preservando a ordem dos irmãos
            // recebida. Não reordenar aqui.
            <ul className="contest-topic-tree" role="list">
              {topicTree.map((node) => (
                <TopicTreeNode
                  key={node.topic.id}
                  node={node}
                  path={node.topic.descricao}
                  isAddSubtopicDisabled={isAddSubtopicDisabled}
                  isEditDisabled={isEditDisabled}
                  isDeleteDisabled={isDeleteDisabled}
                  onAddSubtopic={(topic) => startCreate(topic.id)}
                  onEdit={startEdit}
                  onDelete={setDeleteTarget}
                />
              ))}
            </ul>
          )}
        </section>
      )}

      <ConfirmActionModal
        open={deleteTarget !== null}
        title="Excluir tópico"
        message={deleteConfirmationMessage()}
        confirmLabel="Excluir tópico"
        confirmVariant="danger"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!mutations.isSubmitting) setDeleteTarget(null)
        }}
        busy={mutations.isSubmitting}
      />

      <ConfirmActionModal
        open={keepCurrentTargetId !== null}
        title="Usar dados atuais"
        message={(() => {
          const edit = mutations.uncertainEdits.find(
            (candidate) => candidate.topicoId === keepCurrentTargetId,
          )
          if (!edit) return ''
          const current =
            mutations.editReconciliationResults[edit.topicoId]
          const currentText =
            current?.status === 'different'
              ? ` Dados atuais encontrados: ${describeValues(current.topic)}.`
              : ''
          return `Usar os dados atuais de “${edit.topicDescricao}” e encerrar o acompanhamento da alteração enviada (${describeValues(edit.requested)})?${currentText} A alteração anterior não foi confirmada e não pode ser cancelada retroativamente: ela ainda pode ser concluída depois pelo servidor. Uma nova consulta será feita antes de remover a pendência, e nenhum PUT será enviado.`
        })()}
        confirmLabel="Usar dados atuais"
        confirmVariant="primary"
        onConfirm={() => void handleConfirmKeepCurrent()}
        onCancel={() => {
          if (!mutations.isReconciling) setKeepCurrentTargetId(null)
        }}
        busy={mutations.isReconciling}
      />

      <ConfirmActionModal
        open={retryEditTargetId !== null}
        title="Reaplicar alterações"
        message={(() => {
          const edit = mutations.uncertainEdits.find(
            (candidate) => candidate.topicoId === retryEditTargetId,
          )
          if (!edit) return ''
          const current =
            mutations.editReconciliationResults[edit.topicoId]
          const currentText =
            current?.status === 'different'
              ? ` Dados atuais encontrados: ${describeValues(current.topic)}.`
              : ''
          return `Reaplicar as alterações em “${edit.topicDescricao}”: ${describeValues(edit.requested)}?${currentText} Uma nova consulta será feita antes de enviar, a hierarquia atual será revalidada e no máximo uma nova tentativa será enviada. A requisição original ainda pode ser concluída depois pelo servidor.`
        })()}
        confirmLabel="Reaplicar alterações"
        confirmVariant="primary"
        onConfirm={() => void handleConfirmRetryEdit()}
        onCancel={() => {
          if (!mutations.isSubmitting) setRetryEditTargetId(null)
        }}
        busy={mutations.isSubmitting}
      />

      <ConfirmActionModal
        open={releaseTargetId !== null}
        title="Encerrar acompanhamento da exclusão"
        message={
          'Você está encerrando o acompanhamento de uma exclusão cujo resultado ainda não foi confirmado.\n\nEsta decisão não cancela nem desfaz a requisição DELETE original. Ela ainda poderá ser aplicada posteriormente pelo servidor, removendo o tópico e todos os seus subtópicos, inclusive aqueles que forem criados depois desta decisão.\n\nAo confirmar, o CadernoAtlas deixará de proteger esta região contra novas alterações.'
        }
        confirmLabel="Encerrar acompanhamento"
        confirmVariant="danger"
        onConfirm={handleConfirmReleaseDeleteTracking}
        onCancel={() => {
          if (!mutations.isReleasingDeleteTracking) {
            setReleaseTargetId(null)
          }
        }}
        busy={mutations.isReleasingDeleteTracking}
      />
    </section>
  )
}
