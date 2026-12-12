import { useState } from 'react'
import ConfirmActionModal from '../../components/ui/ConfirmActionModal'
import EmptyState from '../../components/ui/EmptyState'
import StatusMessage from '../../components/ui/StatusMessage'
import { isMutationSyncError } from '../shared/mutationOutcome'
import type { ConcursoGerenciado } from '../contest-management/contestManagementTypes'
import ContestDisciplineForm from './ContestDisciplineForm'
import type {
  ConcursoDisciplina,
  ConcursoDisciplinaRequest,
} from './contestDisciplineTypes'
import { useContestDisciplines } from './useContestDisciplines'
import { useContestDisciplineMutations } from './useContestDisciplineMutations'

const MAX_INT32 = 2_147_483_647

interface ContestDisciplinesPanelProps {
  contest: ConcursoGerenciado
  onBack: () => void
}

type DisciplineFormMode = 'create' | 'edit' | null

// Sub-visão de disciplinas de um concurso, exibida dentro de
// ContestManagementPanel. Consulta, cadastro, edição e exclusão com
// confirmação explícita, reconciliação de resultados incertos e
// tratamento de falha de sincronização após mutação confirmada.
export default function ContestDisciplinesPanel({
  contest,
  onBack,
}: ContestDisciplinesPanelProps) {
  const { state, retry } = useContestDisciplines({
    concursoId: contest.id,
    active: true,
  })
  const mutations = useContestDisciplineMutations({ concursoId: contest.id })

  const [formMode, setFormMode] = useState<DisciplineFormMode>(null)
  const [editingDiscipline, setEditingDiscipline] =
    useState<ConcursoDisciplina | null>(null)
  const [deleteTarget, setDeleteTarget] =
    useState<ConcursoDisciplina | null>(null)

  const mutationState = mutations.state
  // Cadastro/edição incertos vivem no estado global e continuam
  // exigindo que o usuário permaneça no painel. Exclusões incertas
  // são persistidas em sessionStorage, restauradas ao reabrir esta
  // sub-visão e acompanhadas pela coleção própria do hook.
  const outcomeUnknown = mutationState.status === 'uncertain'
  const hasUncertainDeletions = mutations.uncertainDeletions.length > 0
  const syncFailed = mutationState.status === 'sync-failed'
  const listNotReady = state.status !== 'success'
  // Bloqueios separados por tipo de operação: uma exclusão incerta
  // persistida, isoladamente, não bloqueia um novo cadastro, mas
  // continua bloqueando edição e exclusão neste concurso.
  const createBlocked =
    listNotReady ||
    mutations.isSubmitting ||
    mutations.isReconciling ||
    outcomeUnknown ||
    syncFailed
  const editDeleteBlocked = createBlocked || hasUncertainDeletions

  // Ordem inicial sugerida para um novo cadastro: maior ordem
  // existente + 1 (0 quando a lista está vazia). É conveniência de
  // interface, não regra de domínio: o contrato não exige ordem
  // única nem valor mínimo.
  const suggestedOrdem =
    state.data && state.data.length > 0
      ? Math.min(
          Math.max(...state.data.map((discipline) => discipline.ordem)) + 1,
          MAX_INT32,
        )
      : 0

  function startCreate(): void {
    if (state.status !== 'success' || createBlocked || formMode !== null) {
      return
    }

    mutations.reset()
    setEditingDiscipline(null)
    setFormMode('create')
  }

  function startEdit(discipline: ConcursoDisciplina): void {
    if (
      state.status !== 'success' ||
      editDeleteBlocked ||
      formMode !== null
    ) {
      return
    }

    mutations.reset()
    setEditingDiscipline(discipline)
    setFormMode('edit')
  }

  async function handleSubmit(
    request: ConcursoDisciplinaRequest,
  ): Promise<void> {
    if (listNotReady) return
    if (formMode === 'create' && createBlocked) return
    if (formMode === 'edit' && editDeleteBlocked) return

    try {
      if (formMode === 'create') {
        await mutations.createDiscipline(request)
      } else if (formMode === 'edit' && editingDiscipline) {
        await mutations.updateDiscipline(editingDiscipline.id, request)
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
    setEditingDiscipline(null)
    retry()
  }

  async function handleReconcile(): Promise<void> {
    try {
      const reconciled = await mutations.reconcile()

      if (!reconciled) return

      setFormMode(null)
      setEditingDiscipline(null)
      setDeleteTarget(null)
      retry()
    } catch {
      // O hook mantém a incerteza e apresenta o erro da reconciliação.
    }
  }

  async function handleReconcileDelete(
    disciplineId: number,
  ): Promise<void> {
    try {
      const resolved = await mutations.reconcileDelete(disciplineId)

      // Somente atualiza a lista: não fecha o formulário nem limpa
      // formMode/deleteTarget, para a reconciliação da exclusão não
      // interferir em um cadastro em andamento ou incerto.
      if (resolved) retry()
    } catch {
      // Pré-condição não atendida (operação em andamento ou registro
      // inexistente); falhas de consulta ficam na mensagem do aviso.
    }
  }

  function handleAcceptPossibleMatch(): ConcursoDisciplina | null {
    const discipline = mutations.acceptPossibleMatch()

    if (!discipline) return null

    setFormMode(null)
    setEditingDiscipline(null)
    retry()

    return discipline
  }

  function handleCancelForm(): void {
    mutations.reset()

    if (mutations.state.status === 'uncertain') return

    setFormMode(null)
    setEditingDiscipline(null)
  }

  async function handleConfirmDelete(): Promise<void> {
    if (!deleteTarget) return

    if (listNotReady || editDeleteBlocked) {
      setDeleteTarget(null)
      return
    }

    try {
      await mutations.deleteDiscipline(deleteTarget)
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
    // mutação confirmada, reenviá-la criaria uma disciplina
    // duplicada (cadastro) — o aviso afirma que a operação não
    // será repetida, e o formulário aberto contradizia isso.
    // Quando o formulário não está aberto, as duas linhas são inócuas.
    setFormMode(null)
    setEditingDiscipline(null)
  }

  function handleDismissMutationError(): void {
    mutations.reset()
  }

  function handleDismissNotFound(): void {
    retry()
    mutations.reset()
  }

  return (
    <section
      className="panel"
      aria-labelledby="contest-disciplines-panel-title"
    >
      <div className="panel-heading">
        <div>
          <p className="eyebrow">{contest.nome}</p>
          <h2 id="contest-disciplines-panel-title">
            Disciplinas do edital
          </h2>
          <p className="panel-description">{contest.orgao}</p>
        </div>

        <div className="contest-management-panel-actions">
          <button
            className="button button-primary"
            type="button"
            onClick={startCreate}
            disabled={
              state.status !== 'success' ||
              createBlocked ||
              formMode !== null
            }
          >
            Cadastrar disciplina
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
            Voltar ao concurso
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
            <strong>Não foi possível excluir a disciplina</strong>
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

      {mutations.uncertainDeletions.map((deletion) => (
        <div
          className="contest-management-uncertain"
          role="alert"
          key={deletion.disciplineId}
        >
          <strong>Resultado da exclusão ainda não confirmado</strong>
          <p>
            Exclusão de “{deletion.disciplineName}” não confirmada.
          </p>
          <p>
            A exclusão desta disciplina não foi confirmada. Consulte a
            disciplina antes de decidir o próximo passo.
          </p>

          {mutations.deleteReconciliationMessages[
            deletion.disciplineId
          ] && (
            <p>
              {
                mutations.deleteReconciliationMessages[
                  deletion.disciplineId
                ]
              }
            </p>
          )}

          <button
            className="button button-primary"
            type="button"
            disabled={mutations.isSubmitting || mutations.isReconciling}
            onClick={() =>
              void handleReconcileDelete(deletion.disciplineId)
            }
          >
            {mutations.reconcilingDeleteId === deletion.disciplineId
              ? 'Consultando...'
              : 'Consultar novamente'}
          </button>

          <p className="contest-management-form-note">
            A exclusão permanece pendente nesta aba enquanto não for
            reconciliada, inclusive se a página for recarregada. Não
            repita a exclusão automaticamente: ela pode já ter sido
            aplicada no servidor. Você pode cadastrar novas
            disciplinas, mas edição e exclusão continuam bloqueadas
            até a reconciliação.
          </p>
        </div>
      ))}

      {formMode !== null && (
        <ContestDisciplineForm
          key={
            formMode === 'edit' && editingDiscipline
              ? `edit-${editingDiscipline.id}`
              : 'create'
          }
          mode={formMode}
          initialValue={
            formMode === 'edit' && editingDiscipline
              ? {
                  nome: editingDiscipline.nome,
                  ordem: editingDiscipline.ordem,
                }
              : { nome: '', ordem: suggestedOrdem }
          }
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
          <span>Carregando disciplinas...</span>
        </div>
      )}

      {state.status === 'error' && !state.data && (
        <StatusMessage
          title="Não foi possível carregar as disciplinas"
          description={state.error}
          onRetry={retry}
          variant="danger"
        />
      )}

      {state.status === 'loading' && state.data && (
        <p className="contest-management-refresh-status" role="status">
          Atualizando lista de disciplinas...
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
          aria-label="Disciplinas cadastradas"
        >
          {state.data.length === 0 ? (
            <EmptyState
              title="Nenhuma disciplina cadastrada"
              description="As disciplinas do edital deste concurso aparecerão aqui."
              icon="book"
              action={
                <button
                  className="button button-primary"
                  type="button"
                  onClick={startCreate}
                  disabled={createBlocked || formMode !== null}
                >
                  Cadastrar primeira disciplina
                </button>
              }
            />
          ) : (
            // A listagem respeita a ordem devolvida pela API
            // (Ordem e, em caso de empate, Nome). Não reordenar aqui.
            state.data.map((discipline) => (
              <article
                className="contest-management-card"
                key={discipline.id}
              >
                <div className="contest-management-card-heading">
                  <div>
                    <h3>{discipline.nome}</h3>
                    <p>Ordem {discipline.ordem}</p>
                  </div>
                </div>

                <div className="contest-management-detail-actions">
                  <button
                    className="button button-secondary button-small"
                    type="button"
                    onClick={() => startEdit(discipline)}
                    disabled={editDeleteBlocked || formMode !== null}
                  >
                    Editar
                  </button>

                  <button
                    className="button button-danger button-small"
                    type="button"
                    onClick={() => setDeleteTarget(discipline)}
                    disabled={editDeleteBlocked || formMode !== null}
                  >
                    Excluir
                  </button>
                </div>
              </article>
            ))
          )}
        </section>
      )}

      <ConfirmActionModal
        open={deleteTarget !== null}
        title="Excluir disciplina"
        message={
          deleteTarget
            ? `Excluir “${deleteTarget.nome}”? Esta operação é irreversível pela interface. Todos os tópicos e subtópicos associados a esta disciplina também serão excluídos.`
            : ''
        }
        confirmLabel="Excluir disciplina"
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
