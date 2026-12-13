import { useState } from 'react'
import { isHttpError } from '../apiClient'
import CadernosPanel from '../features/study-notebooks/CadernosPanel'
import type {
  Caderno,
  CadernoRequest,
  CadernoUncertainDecision,
} from '../features/study-notebooks/cadernoTypes'
import { useCadernos } from '../features/study-notebooks/useCadernos'
import { useCadernoMutations } from '../features/study-notebooks/useCadernoMutations'
import { isMutationSyncError } from '../features/shared/mutationOutcome'

interface CadernosPageProps {
  active: boolean
}

type CadernoFormMode = 'create' | 'edit' | null

export default function CadernosPage({ active }: CadernosPageProps) {
  const { state, retry } = useCadernos({ active })
  const mutations = useCadernoMutations()

  const [formMode, setFormMode] = useState<CadernoFormMode>(null)
  const [editingCaderno, setEditingCaderno] = useState<Caderno | null>(
    null,
  )

  function closeFormAndRefresh(): void {
    setFormMode(null)
    setEditingCaderno(null)
    retry()
  }

  function startCreate(): void {
    if (
      state.status !== 'success' ||
      formMode !== null ||
      mutations.isSubmitting ||
      mutations.isReconciling ||
      mutations.state.status === 'uncertain'
    ) {
      return
    }

    mutations.reset()
    setEditingCaderno(null)
    setFormMode('create')
  }

  function startEdit(caderno: Caderno): void {
    if (
      state.status !== 'success' ||
      formMode !== null ||
      mutations.isSubmitting ||
      mutations.isReconciling ||
      mutations.state.status === 'uncertain'
    ) {
      return
    }

    mutations.reset()
    setEditingCaderno(caderno)
    setFormMode('edit')
  }

  async function handleSubmit(
    request: CadernoRequest,
  ): Promise<void> {
    try {
      if (formMode === 'create') {
        await mutations.createCaderno(request)
      } else if (formMode === 'edit' && editingCaderno) {
        await mutations.updateCaderno(editingCaderno.id, request)
      } else {
        throw new Error('Não foi possível identificar a operação solicitada.')
      }
    } catch (error: unknown) {
      // Operação confirmada sem atualização da lista, ou registro
      // inexistente: fecha o formulário para não permitir reenvio
      // e atualiza a lista. Incerteza e erro definido mantêm o
      // formulário aberto com os valores preservados.
      if (
        isMutationSyncError(error) ||
        (formMode === 'edit' &&
          isHttpError(error) &&
          error.status === 404)
      ) {
        closeFormAndRefresh()
        return
      }

      throw error
    }

    closeFormAndRefresh()
  }

  async function handleDelete(caderno: Caderno): Promise<void> {
    try {
      await mutations.deleteCaderno(caderno)
      retry()
    } catch (error: unknown) {
      if (isMutationSyncError(error)) {
        retry()
      }
      // Incerteza e erro definido ficam no estado da mutação,
      // apresentados pelo painel sem repetir a exclusão.
    }
  }

  async function handleReconcile(): Promise<void> {
    try {
      const resolved = await mutations.reconcile()

      if (resolved) closeFormAndRefresh()
    } catch (error: unknown) {
      if (isMutationSyncError(error)) {
        closeFormAndRefresh()
      }
      // Falha de consulta preserva a pendência e o erro já está
      // no estado da mutação.
    }
  }

  async function handleDecision(
    decision: CadernoUncertainDecision,
  ): Promise<void> {
    try {
      let resolved = false

      switch (decision) {
        case 'accept-match':
          resolved = await mutations.acceptPossibleMatch()
          break
        case 'stop-tracking':
          resolved = mutations.stopTrackingUncertainMutation()
          break
        case 'keep-current':
          resolved = await mutations.keepCurrentAfterUncertainEdit()
          break
        case 'reapply':
          resolved = await mutations.reapplyAfterUncertainEdit()
          break
        case 'keep-notebook':
          resolved = await mutations.keepAfterUncertainDelete()
          break
        case 'delete-again':
          resolved = await mutations.deleteAgainAfterUncertain()
          break
      }

      if (resolved) closeFormAndRefresh()
    } catch (error: unknown) {
      if (isMutationSyncError(error)) {
        closeFormAndRefresh()
      }
      // Decisão recusada ou falha preserva a pendência; o estado
      // da mutação apresenta o motivo e exige nova consulta.
    }
  }

  function handleCancelForm(): void {
    mutations.reset()

    if (mutations.state.status === 'uncertain') return

    setFormMode(null)
    setEditingCaderno(null)
  }

  // A página permanece montada ao navegar para outras seções:
  // `active` controla apenas visibilidade e consultas, para o
  // acompanhamento em memória de uma operação incerta não se
  // perder ao trocar de seção.
  return (
    <div hidden={!active}>
      <section className="page-heading">
        <div>
          <h1>Cadernos de estudo</h1>
          <p className="page-subtitle">
            Gerencie os cadernos de estudo registrados na API.
          </p>
        </div>
      </section>

      <CadernosPanel
        state={state}
        onRetry={retry}
        formMode={formMode}
        editingCaderno={editingCaderno}
        mutationState={mutations.state}
        isSubmitting={mutations.isSubmitting}
        isReconciling={mutations.isReconciling}
        onStartCreate={startCreate}
        onStartEdit={startEdit}
        onDelete={handleDelete}
        onSubmit={handleSubmit}
        onCancelForm={handleCancelForm}
        onReconcile={handleReconcile}
        onDecision={handleDecision}
      />

      <footer className="page-footer">
        <span>
          Os cadernos são registros da API, sem vínculo com concursos
          ou disciplinas nesta versão.
        </span>
        <span>
          CadernoAtlas <span className="footer-separator">·</span>{' '}
          Cadernos de estudo
        </span>
      </footer>
    </div>
  )
}
