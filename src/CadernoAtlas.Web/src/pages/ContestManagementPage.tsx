import { useState } from 'react'
import ContestManagementPanel from '../features/contest-management/ContestManagementPanel'
import {
  useContestManagement,
} from '../features/contest-management/useContestManagement'
import {
  useContestManagementMutations,
} from '../features/contest-management/useContestManagementMutations'
import type {
  ConcursoGerenciado,
  ConcursoGerenciadoRequest,
} from '../features/contest-management/contestManagementTypes'
import { isMutationSyncError } from '../features/shared/mutationOutcome'

interface ContestManagementPageProps {
  active: boolean
}

type ContestFormMode = 'create' | 'edit' | null

export default function ContestManagementPage({
  active,
}: ContestManagementPageProps) {
  const { state, retry } = useContestManagement({ active })
  const mutations = useContestManagementMutations()

  const [formMode, setFormMode] = useState<ContestFormMode>(null)
  const [editingContest, setEditingContest] =
    useState<ConcursoGerenciado | null>(null)

  const mutationBlocksNewOperation =
    mutations.isSubmitting ||
    mutations.isReconciling ||
    (mutations.state.status === 'uncertain' &&
      mutations.state.mode === 'delete')

  function startCreate(): void {
    if (state.status !== 'success' || mutationBlocksNewOperation) return

    mutations.reset()
    setEditingContest(null)
    setFormMode('create')
  }

  function startEdit(contest: ConcursoGerenciado): void {
    if (state.status !== 'success' || mutationBlocksNewOperation) return

    mutations.reset()
    setEditingContest(contest)
    setFormMode('edit')
  }

  async function handleSubmit(
    request: ConcursoGerenciadoRequest,
  ): Promise<void> {
    if (formMode === 'create') {
      await mutations.createContest(request)
    } else if (formMode === 'edit' && editingContest) {
      await mutations.updateContest(editingContest.id, request)
    } else {
      throw new Error('Não foi possível identificar a operação solicitada.')
    }

    setFormMode(null)
    setEditingContest(null)
    retry()
  }

  async function handleDelete(contest: ConcursoGerenciado): Promise<void> {
    try {
      await mutations.deleteContest(contest)
      retry()
    } catch (error: unknown) {
      if (isMutationSyncError(error)) {
        // Exclusão confirmada, lista desatualizada: somente uma
        // nova consulta da lista, nunca outro DELETE.
        retry()
      }
      // Incerteza e erro definido ficam no estado da mutação,
      // apresentados pelo painel sem repetir a exclusão.
    }
  }

  async function handleReconcile(): Promise<void> {
    const wasUncertainDelete =
      mutations.state.status === 'uncertain' &&
      mutations.state.mode === 'delete'

    try {
      const reconciledContest = await mutations.reconcile()

      if (!reconciledContest && !wasUncertainDelete) return

      retry()

      if (!reconciledContest) return

      setFormMode(null)
      setEditingContest(null)
    } catch (error: unknown) {
      if (isMutationSyncError(error)) {
        setFormMode(null)
        setEditingContest(null)
        retry()
        return
      }

      throw error
    }
  }

  async function handleDeleteDecision(
    decision: 'keep' | 'delete-again',
  ): Promise<void> {
    try {
      const resolved = decision === 'keep'
        ? await mutations.keepAfterUncertainDelete()
        : await mutations.deleteAgainAfterUncertain()

      if (resolved) retry()
    } catch (error: unknown) {
      if (isMutationSyncError(error)) {
        retry()
      }
      // Decisão recusada ou falha preserva a pendência; o estado
      // da mutação apresenta o motivo e exige nova consulta.
    }
  }

  function handleAcceptPossibleMatch(): ConcursoGerenciado | null {
    const contest = mutations.acceptPossibleMatch()

    if (!contest) return null

    setFormMode(null)
    setEditingContest(null)
    retry()

    return contest
  }

  function handleStopTracking(): void {
    const stopped = mutations.stopTrackingUncertainMutation()

    if (!stopped) return

    setFormMode(null)
    setEditingContest(null)
    retry()
  }

  function handleCancelForm(): void {
    mutations.reset()

    if (mutations.state.status === 'uncertain') return

    setFormMode(null)
    setEditingContest(null)
  }

  return (
    <div hidden={!active}>
      <section className="page-heading">
        <div>
          <h1>Meus concursos</h1>
          <p className="page-subtitle">
            Gerencie seus concursos e consulte os dados dos respectivos editais.
          </p>
        </div>
      </section>

      <ContestManagementPanel
        state={state}
        onRetry={retry}
        formMode={formMode}
        editingContest={editingContest}
        mutationState={mutations.state}
        isSubmitting={mutations.isSubmitting}
        isReconciling={mutations.isReconciling}
        onStartCreate={startCreate}
        onStartEdit={startEdit}
        onDelete={handleDelete}
        onDeleteDecision={handleDeleteDecision}
        onSubmit={handleSubmit}
        onCancelForm={handleCancelForm}
        onReconcile={handleReconcile}
        onAcceptPossibleMatch={handleAcceptPossibleMatch}
        onStopTracking={handleStopTracking}
      />

      <footer className="page-footer">
        <span>
          Consulte os dados e documentos oficiais antes de tomar decisões.
        </span>
        <span>
          CadernoAtlas <span className="footer-separator">·</span> Gestão de concursos
        </span>
      </footer>
    </div>
  )
}
