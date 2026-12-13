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
import type { UncertainDisciplineDeletion } from './useContestDisciplineUncertainDeletions'
import type { UncertainDisciplineEdit } from './useContestDisciplineUncertainEdits'
import ContestTopicsPanel from '../contest-topics/ContestTopicsPanel'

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
  const [keepTarget, setKeepTarget] =
    useState<UncertainDisciplineDeletion | null>(null)
  const [retryDeleteTarget, setRetryDeleteTarget] =
    useState<UncertainDisciplineDeletion | null>(null)
  const [keepCurrentTarget, setKeepCurrentTarget] =
    useState<UncertainDisciplineEdit | null>(null)
  const [retryEditTarget, setRetryEditTarget] =
    useState<UncertainDisciplineEdit | null>(null)
  const [topicsDisciplineId, setTopicsDisciplineId] = useState<
    number | null
  >(null)
  // Persistência indisponível reconhecida pelo usuário nesta
  // montagem: até reconhecer, as alterações ficam bloqueadas
  // (pendências podem existir sem recuperação/proteção
  // conhecida); o aviso global continua visível depois do
  // reconhecimento, enquanto a indisponibilidade durar.
  const [
    persistenceWarningAcknowledged,
    setPersistenceWarningAcknowledged,
  ] = useState(false)

  const mutationState = mutations.state
  // O cadastro incerto vive no estado global e continua exigindo
  // que o usuário permaneça no painel. Edições e exclusões
  // incertas são persistidas em sessionStorage, restauradas ao
  // reabrir esta sub-visão e acompanhadas pelas coleções próprias
  // do hook, bloqueando somente a disciplina pendente.
  const outcomeUnknown = mutationState.status === 'uncertain'
  const syncFailed = mutationState.status === 'sync-failed'
  const notFound = mutationState.status === 'not-found'
  const listNotReady = state.status !== 'success'
  const persistenceUnavailable =
    mutations.isDeletePersistenceUnavailable ||
    mutations.isEditPersistenceUnavailable
  const persistenceWarningPending =
    persistenceUnavailable && !persistenceWarningAcknowledged
  // Bloqueio global: somente o que realmente impede qualquer
  // operação. Uma exclusão incerta persistida protege apenas a
  // própria disciplina (hasUncertainDelete), sem bloquear cadastro
  // nem edição/exclusão das demais. O aviso de persistência não
  // reconhecido bloqueia as alterações, mas não a consulta das
  // pendências nem a navegação de retorno.
  const globalBlocked =
    listNotReady ||
    mutations.isSubmitting ||
    mutations.isReconciling ||
    outcomeUnknown ||
    syncFailed ||
    persistenceWarningPending
  const createBlocked = globalBlocked

  function hasUncertainDelete(disciplineId: number): boolean {
    return mutations.uncertainDeletions.some(
      (deletion) => deletion.disciplineId === disciplineId,
    )
  }

  function hasUncertainEdit(disciplineId: number): boolean {
    return mutations.uncertainEdits.some(
      (edit) => edit.disciplineId === disciplineId,
    )
  }

  function editDeleteBlockedFor(disciplineId: number): boolean {
    return (
      globalBlocked ||
      hasUncertainDelete(disciplineId) ||
      hasUncertainEdit(disciplineId)
    )
  }

  // Disciplina cuja sub-visão de tópicos está aberta. É resolvida a
  // partir da lista completa (state.data): se a disciplina deixar de
  // existir na lista, a sub-visão fecha e a lista de disciplinas
  // volta a ser exibida, sem perder o concurso selecionado.
  const topicsDiscipline =
    topicsDisciplineId === null
      ? null
      : (state.data ?? []).find(
          (discipline) => discipline.id === topicsDisciplineId,
        ) ?? null

  // Abrir os tópicos é navegação, não mutação da disciplina, mas
  // respeita o bloqueio global (lista não pronta, mutação ou
  // reconciliação em andamento, cadastro incerto e falha de
  // sincronização) e o formulário aberto. A exclusão incerta da
  // própria disciplina também bloqueia: se o DELETE pendente for
  // concluído depois, a cascata apaga os tópicos. Edição incerta
  // (só nome/ordem) e pendências de outras disciplinas não
  // bloqueiam, na mesma linha das operações independentes.
  function topicsBlockedFor(disciplineId: number): boolean {
    return (
      globalBlocked ||
      notFound ||
      formMode !== null ||
      hasUncertainDelete(disciplineId)
    )
  }

  function handleOpenTopics(discipline: ConcursoDisciplina): void {
    if (state.status !== 'success' || topicsBlockedFor(discipline.id)) {
      return
    }

    setTopicsDisciplineId(discipline.id)
  }

  function handleBackFromTopics(): void {
    setTopicsDisciplineId(null)
  }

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
      editDeleteBlockedFor(discipline.id) ||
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
    if (
      formMode === 'edit' &&
      editingDiscipline &&
      editDeleteBlockedFor(editingDiscipline.id)
    ) {
      return
    }

    try {
      if (formMode === 'create') {
        await mutations.createDiscipline(request)
      } else if (formMode === 'edit' && editingDiscipline) {
        await mutations.updateDiscipline(
          editingDiscipline.id,
          request,
          editingDiscipline.nome,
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

  // Atualiza a lista após resolver uma exclusão, sem fechar
  // formulário de outra disciplina nem tocar outras pendências.
  // Com sync-failed/not-found global ativo, a atualização fica para
  // o botão do aviso global, para ele não afirmar algo já resolvido.
  function refreshAfterDeleteResolution(): void {
    if (syncFailed || notFound) return

    retry()
  }

  async function handleReconcileDelete(
    disciplineId: number,
  ): Promise<void> {
    try {
      const result = await mutations.reconcileDelete(disciplineId)

      if (result.status === 'deleted') {
        refreshAfterDeleteResolution()
      }
    } catch {
      // Pré-condição não atendida (operação em andamento ou registro
      // inexistente); falhas de consulta ficam no resultado do aviso.
    }
  }

  async function handleConfirmKeep(): Promise<void> {
    if (!keepTarget) return

    // A persistência pode ter se tornado indisponível com o modal
    // aberto: sem o reconhecimento do aviso, a decisão não é
    // executada e o modal fecha para o aviso ficar visível.
    if (persistenceWarningPending) {
      setKeepTarget(null)
      return
    }

    try {
      const result =
        await mutations.keepDisciplineAfterUncertainDelete(
          keepTarget.disciplineId,
        )

      setKeepTarget(null)

      if (result.status !== 'unavailable') {
        refreshAfterDeleteResolution()
      }
    } catch {
      // Pré-condição não atendida; a pendência e o aviso permanecem.
      setKeepTarget(null)
    }
  }

  async function handleConfirmRetryDelete(): Promise<void> {
    if (!retryDeleteTarget) return

    // A persistência pode ter se tornado indisponível com o modal
    // aberto: sem o reconhecimento do aviso, a decisão não é
    // executada e o modal fecha para o aviso ficar visível.
    if (persistenceWarningPending) {
      setRetryDeleteTarget(null)
      return
    }

    try {
      const result = await mutations.retryDeleteAfterUncertain(
        retryDeleteTarget.disciplineId,
      )

      setRetryDeleteTarget(null)

      if (result.status === 'deleted') {
        refreshAfterDeleteResolution()
      }
    } catch {
      // MutationSyncError já está no aviso global de sincronização;
      // pré-condição não atendida mantém pendência e aviso.
      setRetryDeleteTarget(null)
    }
  }

  // Atualiza a lista após resolver uma edição, fechando o
  // formulário somente se ele for da mesma disciplina e sem tocar
  // outras pendências. Com sync-failed/not-found global ativo, a
  // atualização fica para o botão do aviso global.
  function refreshAfterEditResolution(disciplineId: number): void {
    if (formMode === 'edit' && editingDiscipline?.id === disciplineId) {
      setFormMode(null)
      setEditingDiscipline(null)
    }

    if (syncFailed || notFound) return

    retry()
  }

  async function handleReconcileEdit(
    disciplineId: number,
  ): Promise<void> {
    try {
      const result = await mutations.reconcileEdit(disciplineId)

      if (result.status === 'updated' || result.status === 'missing') {
        refreshAfterEditResolution(disciplineId)
      }
    } catch {
      // Pré-condição não atendida; falhas de consulta ficam no
      // resultado do aviso.
    }
  }

  async function handleConfirmKeepCurrent(): Promise<void> {
    if (!keepCurrentTarget) return

    // A persistência pode ter se tornado indisponível com o modal
    // aberto: sem o reconhecimento do aviso, a decisão não é
    // executada e o modal fecha para o aviso ficar visível.
    if (persistenceWarningPending) {
      setKeepCurrentTarget(null)
      return
    }

    try {
      const result =
        await mutations.keepCurrentDisciplineAfterUncertainEdit(
          keepCurrentTarget.disciplineId,
        )

      setKeepCurrentTarget(null)

      if (result.status !== 'unavailable') {
        refreshAfterEditResolution(keepCurrentTarget.disciplineId)
      }
    } catch {
      setKeepCurrentTarget(null)
    }
  }

  async function handleConfirmRetryEdit(): Promise<void> {
    if (!retryEditTarget) return

    // A persistência pode ter se tornado indisponível com o modal
    // aberto: sem o reconhecimento do aviso, a decisão não é
    // executada e o modal fecha para o aviso ficar visível.
    if (persistenceWarningPending) {
      setRetryEditTarget(null)
      return
    }

    try {
      const result = await mutations.retryEditAfterUncertainOutcome(
        retryEditTarget.disciplineId,
      )

      setRetryEditTarget(null)

      if (result.status !== 'unavailable') {
        refreshAfterEditResolution(retryEditTarget.disciplineId)
      }
    } catch {
      // MutationSyncError já está no aviso global; pré-condição não
      // atendida mantém pendência e aviso.
      setRetryEditTarget(null)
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

    if (listNotReady || editDeleteBlockedFor(deleteTarget.id)) {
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

  // Dados atuais da última consulta, para o modal de excluir
  // novamente não mostrar nome/ordem antigos do registro.
  const retryDeleteResult = retryDeleteTarget
    ? mutations.deleteReconciliationResults[retryDeleteTarget.disciplineId]
    : undefined
  const retryDeleteCurrent =
    retryDeleteResult?.status === 'exists'
      ? retryDeleteResult.discipline
      : null

  const retryEditResult = retryEditTarget
    ? mutations.editReconciliationResults[retryEditTarget.disciplineId]
    : undefined
  const retryEditCurrent =
    retryEditResult?.status === 'different'
      ? retryEditResult.discipline
      : null

  if (topicsDiscipline) {
    return (
      <ContestTopicsPanel
        contest={contest}
        discipline={topicsDiscipline}
        onBack={handleBackFromTopics}
      />
    )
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
            <span className="count-badge" role="img" aria-label={`${state.data.length} ${state.data.length === 1 ? 'disciplina' : 'disciplinas'}`}>{state.data.length}</span>
          )}
        </div>
      </div>

      {persistenceUnavailable && (
        <div className="contest-management-uncertain" role="alert">
          <strong>Armazenamento da aba indisponível</strong>
          <p>
            Não foi possível recuperar as pendências desta aba: o
            armazenamento está indisponível e o acompanhamento está
            apenas em memória, sem garantia de recuperação se a
            página for recarregada. Pendências podem existir sem
            proteção conhecida, e uma remoção ou atualização pode
            não ter sido gravada — nesse caso, a pendência pode
            reaparecer ao recarregar. As proteções conhecidas
            continuam valendo nesta tela.
          </p>
          {persistenceWarningPending && (
            <>
              <p>
                As alterações ficam bloqueadas até você confirmar que
                entendeu este aviso. Consultar as pendências e voltar
                ao concurso continuam disponíveis.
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

      {mutations.uncertainDeletions.map((deletion) => {
        const result =
          mutations.deleteReconciliationResults[deletion.disciplineId]
        const resolution =
          mutations.deleteResolutionInProgress?.disciplineId ===
          deletion.disciplineId
            ? mutations.deleteResolutionInProgress.action
            : null
        const resolutionBlocked =
          mutations.isSubmitting || mutations.isReconciling
        // Decidir (manter/excluir novamente) também espera a
        // atualização da lista com sync-failed/not-found global:
        // resolver nesse estado sobrescreveria o aviso e poderia
        // reabilitar um formulário já confirmado. Consultar
        // continua liberado.
        const resolutionDecisionBlocked =
          resolutionBlocked ||
          outcomeUnknown ||
          syncFailed ||
          notFound ||
          persistenceWarningPending

        return (
          <div
            className="contest-management-uncertain"
            role="alert"
            key={deletion.disciplineId}
          >
            <strong>Resultado da exclusão ainda não confirmado</strong>
            <p>
              Exclusão de “{deletion.disciplineName}” não confirmada.
              Somente esta disciplina está protegida: as demais podem
              ser cadastradas, editadas e excluídas normalmente.
            </p>

            {result?.status === 'unavailable' && <p>{result.message}</p>}

            {result?.status === 'exists' && (
              <>
                <p>
                  A consulta encontrou a disciplina: “
                  {result.discipline.nome}”, ordem{' '}
                  {result.discipline.ordem}. Ela existe no momento da
                  consulta; isso não garante que a requisição de
                  exclusão anterior não possa ser concluída depois.
                  Decida explicitamente como resolver.
                </p>

                {result.message && <p>{result.message}</p>}

                <button
                  className="button button-primary"
                  type="button"
                  disabled={resolutionDecisionBlocked}
                  aria-label={`Manter disciplina ${deletion.disciplineName} e liberar edição`}
                  onClick={() => setKeepTarget(deletion)}
                >
                  {resolution === 'keep'
                    ? 'Mantendo...'
                    : 'Manter disciplina e liberar edição'}
                </button>

                <button
                  className="button button-danger"
                  type="button"
                  disabled={resolutionDecisionBlocked}
                  aria-label={`Excluir novamente a disciplina ${deletion.disciplineName}`}
                  onClick={() => setRetryDeleteTarget(deletion)}
                >
                  {resolution === 'retry'
                    ? 'Excluindo novamente...'
                    : 'Excluir novamente'}
                </button>
              </>
            )}

            <button
              className="button button-primary"
              type="button"
              disabled={resolutionBlocked}
              aria-label={`Consultar novamente a exclusão de ${deletion.disciplineName}`}
              onClick={() =>
                void handleReconcileDelete(deletion.disciplineId)
              }
            >
              {resolution === 'reconcile'
                ? 'Consultando...'
                : 'Consultar novamente'}
            </button>

            <p className="contest-management-form-note">
              {mutations.isDeletePersistenceUnavailable
                ? 'O acompanhamento desta exclusão está apenas em memória: o armazenamento da aba está indisponível, então a pendência pode não ser recuperada se a página for recarregada. A proteção continua valendo nesta tela. Não repita a exclusão automaticamente: ela pode já ter sido aplicada no servidor.'
                : 'A exclusão permanece pendente nesta aba enquanto não for resolvida, inclusive se a página for recarregada. Não repita a exclusão automaticamente: ela pode já ter sido aplicada no servidor.'}
            </p>
          </div>
        )
      })}

      {mutations.uncertainEdits.map((edit) => {
        const result =
          mutations.editReconciliationResults[edit.disciplineId]
        const resolution =
          mutations.editResolutionInProgress?.disciplineId ===
          edit.disciplineId
            ? mutations.editResolutionInProgress.action
            : null
        const resolutionBlocked =
          mutations.isSubmitting || mutations.isReconciling
        // Decidir espera sync-failed/not-found/cadastro incerto,
        // como na exclusão; consultar continua liberado.
        const resolutionDecisionBlocked =
          resolutionBlocked ||
          outcomeUnknown ||
          syncFailed ||
          notFound ||
          persistenceWarningPending

        return (
          <div
            className="contest-management-uncertain"
            role="alert"
            key={edit.disciplineId}
          >
            <strong>Resultado da edição ainda não confirmado</strong>
            <p>
              Edição de “{edit.disciplineName}” não confirmada.
              Somente esta disciplina está protegida: as demais podem
              ser cadastradas, editadas e excluídas normalmente.
            </p>
            <p>
              Valores enviados: “{edit.requested.nome}”, ordem{' '}
              {edit.requested.ordem}.
            </p>

            {result?.status === 'unavailable' && <p>{result.message}</p>}

            {result?.status === 'different' && (
              <>
                <p>
                  A consulta encontrou valores diferentes dos
                  enviados: “{result.discipline.nome}”, ordem{' '}
                  {result.discipline.ordem}. Esses são os dados no
                  momento da consulta; isso não garante que a
                  requisição de edição anterior não possa ser
                  concluída depois. Decida explicitamente como
                  resolver.
                </p>

                <button
                  className="button button-primary"
                  type="button"
                  disabled={resolutionDecisionBlocked}
                  aria-label={`Usar dados atuais de ${edit.disciplineName}`}
                  onClick={() => setKeepCurrentTarget(edit)}
                >
                  {resolution === 'keep'
                    ? 'Mantendo...'
                    : 'Usar dados atuais do servidor'}
                </button>

                <button
                  className="button button-primary"
                  type="button"
                  disabled={resolutionDecisionBlocked}
                  aria-label={`Reaplicar alterações de ${edit.disciplineName}`}
                  onClick={() => setRetryEditTarget(edit)}
                >
                  {resolution === 'retry'
                    ? 'Reaplicando...'
                    : 'Reaplicar minhas alterações'}
                </button>
              </>
            )}

            <button
              className="button button-primary"
              type="button"
              disabled={resolutionBlocked}
              aria-label={`Consultar novamente a edição de ${edit.disciplineName}`}
              onClick={() =>
                void handleReconcileEdit(edit.disciplineId)
              }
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
          isEditOutcomeUnknown={
            formMode === 'edit' &&
            editingDiscipline !== null &&
            hasUncertainEdit(editingDiscipline.id)
          }
          isReconciling={mutations.isReconciling}
          isPersistenceWarningPending={persistenceWarningPending}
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
                    onClick={() => handleOpenTopics(discipline)}
                    aria-label={`Gerenciar tópicos de ${discipline.nome}`}
                    disabled={topicsBlockedFor(discipline.id)}
                  >
                    Gerenciar tópicos
                  </button>

                  <button
                    className="button button-secondary button-small"
                    type="button"
                    onClick={() => startEdit(discipline)}
                    aria-label={`Editar disciplina ${discipline.nome}`}
                    disabled={
                      editDeleteBlockedFor(discipline.id) ||
                      formMode !== null
                    }
                  >
                    Editar
                  </button>

                  <button
                    className="button button-danger button-small"
                    type="button"
                    onClick={() => setDeleteTarget(discipline)}
                    aria-label={`Excluir disciplina ${discipline.nome}`}
                    disabled={
                      editDeleteBlockedFor(discipline.id) ||
                      formMode !== null
                    }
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
        open={keepTarget !== null}
        title="Manter disciplina"
        message={
          keepTarget
            ? `Manter “${keepTarget.disciplineName}” e liberar a edição e a exclusão normais? A consulta mostrou que ela existe agora, mas isso não garante que a requisição de exclusão anterior não possa ser concluída depois. Uma nova consulta será feita antes de remover a pendência.`
            : ''
        }
        confirmLabel="Manter disciplina"
        confirmVariant="primary"
        onConfirm={() => void handleConfirmKeep()}
        onCancel={() => {
          if (!mutations.isReconciling) setKeepTarget(null)
        }}
        busy={mutations.isReconciling}
      />

      <ConfirmActionModal
        open={retryDeleteTarget !== null}
        title="Excluir novamente"
        message={
          retryDeleteTarget
            ? `Excluir novamente “${retryDeleteCurrent?.nome ?? retryDeleteTarget.disciplineName}”${retryDeleteCurrent ? `, ordem ${retryDeleteCurrent.ordem}` : ''}? Esta é uma nova tentativa manual de exclusão, irreversível pela interface. Uma nova consulta será feita antes de enviar a exclusão. Todos os tópicos e subtópicos associados a esta disciplina também serão excluídos.`
            : ''
        }
        confirmLabel="Excluir novamente"
        confirmVariant="danger"
        onConfirm={() => void handleConfirmRetryDelete()}
        onCancel={() => {
          if (!mutations.isSubmitting) setRetryDeleteTarget(null)
        }}
        busy={mutations.isSubmitting}
      />

      <ConfirmActionModal
        open={keepCurrentTarget !== null}
        title="Usar dados atuais"
        message={
          keepCurrentTarget
            ? `Usar os dados atuais de “${keepCurrentTarget.disciplineName}” e descartar a alteração enviada (“${keepCurrentTarget.requested.nome}”, ordem ${keepCurrentTarget.requested.ordem})? A alteração anterior não foi confirmada e não pode ser cancelada retroativamente: ela ainda pode ser concluída depois. Uma nova consulta será feita antes de remover a pendência.`
            : ''
        }
        confirmLabel="Usar dados atuais"
        confirmVariant="primary"
        onConfirm={() => void handleConfirmKeepCurrent()}
        onCancel={() => {
          if (!mutations.isReconciling) setKeepCurrentTarget(null)
        }}
        busy={mutations.isReconciling}
      />

      <ConfirmActionModal
        open={retryEditTarget !== null}
        title="Reaplicar alterações"
        message={
          retryEditTarget
            ? `Reaplicar as alterações em “${retryEditTarget.disciplineName}”: “${retryEditTarget.requested.nome}”, ordem ${retryEditTarget.requested.ordem}${retryEditCurrent ? ` (dados atuais: “${retryEditCurrent.nome}”, ordem ${retryEditCurrent.ordem})` : ''}? Uma nova consulta será feita antes de enviar, e no máximo uma nova tentativa será enviada.`
            : ''
        }
        confirmLabel="Reaplicar alterações"
        confirmVariant="primary"
        onConfirm={() => void handleConfirmRetryEdit()}
        onCancel={() => {
          if (!mutations.isSubmitting) setRetryEditTarget(null)
        }}
        busy={mutations.isSubmitting}
      />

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
