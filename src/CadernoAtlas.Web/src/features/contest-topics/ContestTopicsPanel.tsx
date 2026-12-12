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
  actionsDisabled: boolean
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
  actionsDisabled,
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
            disabled={actionsDisabled}
          >
            Adicionar subtópico
          </button>

          <button
            className="button button-secondary button-small"
            type="button"
            aria-label={`Editar tópico ${path}`}
            onClick={() => onEdit(topic)}
            disabled={actionsDisabled}
          >
            Editar
          </button>

          <button
            className="button button-danger button-small"
            type="button"
            aria-label={`Excluir tópico ${path}`}
            onClick={() => onDelete(topic)}
            disabled={actionsDisabled}
          >
            Excluir
          </button>
        </div>
      </div>

      {children.length > 0 && (
        <ul className="contest-topic-children">
          {children.map((child) => (
            <TopicTreeNode
              key={child.topic.id}
              node={child}
              path={`${path} › ${child.topic.descricao}`}
              actionsDisabled={actionsDisabled}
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
  })

  const [formMode, setFormMode] = useState<TopicFormMode>(null)
  const [editingTopic, setEditingTopic] = useState<ConcursoTopico | null>(
    null,
  )
  const [createParentId, setCreateParentId] = useState<number | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ConcursoTopico | null>(
    null,
  )

  const mutationState = mutations.state
  const outcomeUnknown = mutationState.status === 'uncertain'
  const syncFailed = mutationState.status === 'sync-failed'
  const listNotReady = state.status !== 'success'
  const mutationsBlocked =
    listNotReady ||
    mutations.isSubmitting ||
    mutations.isReconciling ||
    outcomeUnknown ||
    syncFailed

  const topics = state.data ?? []
  const topicTree = buildContestTopicTree(topics)
  const parentOptions = buildParentOptions(
    topics,
    formMode === 'edit' && editingTopic ? editingTopic.id : null,
  )
  const deleteDescendantCount = deleteTarget
    ? collectDescendantIds(topics, deleteTarget.id).size
    : 0

  function startCreate(parentId: number | null): void {
    if (state.status !== 'success' || mutationsBlocked || formMode !== null) {
      return
    }

    mutations.reset()
    setEditingTopic(null)
    setCreateParentId(parentId)
    setFormMode('create')
  }

  function startEdit(topic: ConcursoTopico): void {
    if (state.status !== 'success' || mutationsBlocked || formMode !== null) {
      return
    }

    mutations.reset()
    setEditingTopic(topic)
    setFormMode('edit')
  }

  async function handleSubmit(
    request: ConcursoTopicoRequest,
  ): Promise<void> {
    if (listNotReady || mutationsBlocked) return

    try {
      if (formMode === 'create') {
        await mutations.createTopic(request)
      } else if (formMode === 'edit' && editingTopic) {
        await mutations.updateTopic(editingTopic.id, request)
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

    if (mutations.state.status === 'uncertain') return

    setFormMode(null)
    setEditingTopic(null)
  }

  async function handleConfirmDelete(): Promise<void> {
    if (!deleteTarget) return

    if (listNotReady || mutationsBlocked) {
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
              mutationsBlocked ||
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
              outcomeUnknown
            }
          >
            Voltar às disciplinas
          </button>

          {state.data && (
            <span className="count-badge">{state.data.length}</span>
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

      {outcomeUnknown &&
        mutationState.status === 'uncertain' &&
        mutationState.mode === 'delete' && (
          <div className="contest-management-uncertain" role="alert">
            <strong>Resultado da exclusão ainda não confirmado</strong>
            <p>
              Exclusão de “{mutationState.topicDescricao}” não confirmada.
            </p>
            <p>{mutationState.message}</p>

            {mutationState.reconciliationError && (
              <p>{mutationState.reconciliationError}</p>
            )}

            <button
              className="button button-primary"
              type="button"
              disabled={mutations.isReconciling}
              onClick={() => void handleReconcile()}
            >
              {mutations.isReconciling
                ? 'Consultando...'
                : 'Consultar novamente'}
            </button>

            <p className="contest-management-form-note">
              A exclusão permanece pendente nesta aba enquanto não for
              reconciliada, inclusive se a página for recarregada. Não
              repita a exclusão automaticamente: ela pode já ter sido
              aplicada no servidor, com todos os subtópicos descendentes.
            </p>
          </div>
        )}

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
                  disabled={mutationsBlocked || formMode !== null}
                >
                  Cadastrar primeiro tópico
                </button>
              }
            />
          ) : (
            // A árvore é derivada da lista plana da API por
            // buildContestTopicTree, preservando a ordem dos irmãos
            // recebida. Não reordenar aqui.
            <ul className="contest-topic-tree">
              {topicTree.map((node) => (
                <TopicTreeNode
                  key={node.topic.id}
                  node={node}
                  path={node.topic.descricao}
                  actionsDisabled={mutationsBlocked || formMode !== null}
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
    </section>
  )
}
