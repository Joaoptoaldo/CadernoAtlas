import { useState } from 'react'
import { isHttpError } from '../apiClient'
import CadernoConteudoWorkspace from '../features/study-notebooks/CadernoConteudoWorkspace'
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
  // O workspace permanece montado ao voltar à listagem, para a
  // seleção e o acompanhamento de uma operação incerta de seção não
  // se perderem; só a visibilidade alterna.
  const [openCaderno, setOpenCaderno] = useState<Caderno | null>(null)
  const [workspaceVisible, setWorkspaceVisible] = useState(false)
  const [workspaceOperationPending, setWorkspaceOperationPending] =
    useState(false)
  const [workspaceUnsavedForm, setWorkspaceUnsavedForm] = useState(false)
  const [openContentNotice, setOpenContentNotice] = useState<string | null>(
    null,
  )

  // Operação de seção em envio ou incerta, ou formulário de seção
  // com alterações não salvas, no caderno aberto trava abrir outro
  // caderno (desmontaria o workspace e perderia o acompanhamento
  // ou o rascunho) e editar/excluir o caderno aberto. Reabrir o
  // mesmo caderno continua permitido e preserva o contexto.
  const workspaceLocked = workspaceOperationPending || workspaceUnsavedForm

  function isLockedByWorkspace(cadernoId: number): boolean {
    return (
      workspaceLocked &&
      openCaderno !== null &&
      openCaderno.id === cadernoId
    )
  }

  function warnWorkspaceLocked(): void {
    setOpenContentNotice(
      workspaceUnsavedForm && !workspaceOperationPending
        ? 'Há alterações não salvas no formulário de seção do caderno aberto. Salve ou cancele antes de abrir outro caderno ou editar/excluir o caderno aberto.'
        : 'Há uma operação de seção em envio ou ainda não confirmada no caderno aberto. Resolva o acompanhamento antes de abrir outro caderno ou editar/excluir o caderno aberto.',
    )
  }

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
    if (isLockedByWorkspace(caderno.id)) {
      warnWorkspaceLocked()
      return
    }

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
    if (isLockedByWorkspace(caderno.id)) {
      warnWorkspaceLocked()
      return
    }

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

  function openContent(caderno: Caderno): void {
    if (
      formMode !== null ||
      mutations.isSubmitting ||
      mutations.isReconciling ||
      mutations.state.status === 'uncertain'
    ) {
      return
    }

    if (
      workspaceLocked &&
      openCaderno !== null &&
      openCaderno.id !== caderno.id
    ) {
      warnWorkspaceLocked()
      return
    }

    setOpenContentNotice(null)
    setOpenCaderno(caderno)
    setWorkspaceVisible(true)
  }

  function handleBackFromWorkspace(): void {
    setWorkspaceVisible(false)
    // O botão focado some com o workspace oculto; o foco vai ao
    // título da listagem em vez de cair no body.
    requestAnimationFrame(() => {
      document
        .getElementById('study-notebooks-panel-title')
        ?.focus()
    })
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
            Gerencie os cadernos de estudo e o conteúdo de suas seções e anotações.
          </p>
        </div>
      </section>

      {openContentNotice && !workspaceVisible && (
        <p className="form-error" role="alert">
          {openContentNotice}
        </p>
      )}

      {workspaceUnsavedForm && !workspaceVisible && (
        <p className="form-error" role="alert">
          Há alterações não salvas no formulário de seção do caderno
          aberto. Reabra o caderno para salvar ou cancelar antes de
          abrir outro caderno.
        </p>
      )}

      <div hidden={workspaceVisible}>
      <CadernosPanel
        state={state}
        onRetry={retry}
        formMode={formMode}
        editingCaderno={editingCaderno}
        mutationState={mutations.state}
        isSubmitting={mutations.isSubmitting}
        isReconciling={mutations.isReconciling}
        lockedCadernoId={
          workspaceLocked && openCaderno ? openCaderno.id : null
        }
        onStartCreate={startCreate}
        onStartEdit={startEdit}
        onOpenContent={openContent}
        onDelete={handleDelete}
        onSubmit={handleSubmit}
        onCancelForm={handleCancelForm}
        onReconcile={handleReconcile}
        onDecision={handleDecision}
      />
      </div>

      {openCaderno && (
        <div hidden={!workspaceVisible}>
          <CadernoConteudoWorkspace
            key={openCaderno.id}
            caderno={openCaderno}
            active={active && workspaceVisible}
            onBack={handleBackFromWorkspace}
            onOperationPendingChange={setWorkspaceOperationPending}
            onUnsavedFormChange={setWorkspaceUnsavedForm}
          />
        </div>
      )}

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
