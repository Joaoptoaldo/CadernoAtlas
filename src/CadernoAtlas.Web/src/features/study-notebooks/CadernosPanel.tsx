import './study-notebooks.css'
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import ConfirmActionModal from '../../components/ui/ConfirmActionModal'
import EmptyState from '../../components/ui/EmptyState'
import StatusMessage from '../../components/ui/StatusMessage'
import type { LoadState } from '../shared/loadState'
import CadernoForm from './CadernoForm'
import type {
  Caderno,
  CadernoRequest,
  CadernoUncertainDecision,
} from './cadernoTypes'
import {
  cadernoUncertainReloadWarning,
  type CadernoMutationState,
} from './useCadernoMutations'

type CadernoFormMode = 'create' | 'edit' | null

interface CadernosPanelProps {
  state: LoadState<Caderno[]>
  onRetry: () => void
  formMode: CadernoFormMode
  editingCaderno: Caderno | null
  mutationState: CadernoMutationState
  isSubmitting: boolean
  isReconciling: boolean
  lockedCadernoId?: number | null
  onStartCreate: () => void
  onStartEdit: (caderno: Caderno) => void
  onOpenContent: (caderno: Caderno) => void
  onDelete: (caderno: Caderno) => Promise<void>
  onSubmit: (request: CadernoRequest) => Promise<void>
  onCancelForm: () => void
  onReconcile: () => Promise<void>
  onDecision: (decision: CadernoUncertainDecision) => Promise<void>
}

function formatDateTime(value: string): string {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return 'Não informada'

  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date)
}

const decisionModals: Record<
  CadernoUncertainDecision,
  {
    title: string
    message: string
    confirmLabel: string
    confirmVariant: 'danger' | 'primary' | 'secondary'
  }
> = {
  'accept-match': {
    title: 'Usar cadastro existente',
    message:
      'Utilizar o registro encontrado como resultado do cadastro? Não é possível confirmar que ele foi criado pela requisição original, e nenhuma nova requisição de cadastro será enviada.',
    confirmLabel: 'Usar este cadastro',
    confirmVariant: 'primary',
  },
  'stop-tracking': {
    title: 'Encerrar acompanhamento',
    message:
      'Encerrar o acompanhamento local do cadastro incerto? Isso não cancela a requisição original nem altera os dados no servidor: ela pode ter sido aplicada mesmo sem confirmação, e uma nova tentativa pode gerar um cadastro duplicado.',
    confirmLabel: 'Encerrar acompanhamento',
    confirmVariant: 'secondary',
  },
  'keep-current': {
    title: 'Usar dados atuais',
    message:
      'Usar os dados atuais do servidor e encerrar o acompanhamento da edição incerta? Uma nova consulta será feita antes de resolver, e nenhuma nova edição será enviada. A requisição original ainda pode ser concluída depois pelo servidor.',
    confirmLabel: 'Usar dados atuais',
    confirmVariant: 'primary',
  },
  reapply: {
    title: 'Reaplicar alterações',
    message:
      'Reaplicar as alterações enviadas originalmente? Uma nova consulta será feita antes de enviar, e no máximo uma nova tentativa de edição será enviada. A requisição original ainda pode ser concluída depois pelo servidor.',
    confirmLabel: 'Reaplicar alterações',
    confirmVariant: 'primary',
  },
  'keep-notebook': {
    title: 'Manter caderno de estudo',
    message:
      'Manter o caderno de estudo e encerrar o acompanhamento da exclusão incerta? Uma nova consulta será feita antes de resolver, e nenhuma nova exclusão será enviada. A requisição original ainda pode ser concluída depois pelo servidor.',
    confirmLabel: 'Manter caderno',
    confirmVariant: 'primary',
  },
  'delete-again': {
    title: 'Excluir novamente',
    message:
      'Excluir novamente o caderno de estudo? Esta é uma nova tentativa manual de exclusão, irreversível pela interface. Uma nova consulta será feita antes de enviar a exclusão.',
    confirmLabel: 'Excluir novamente',
    confirmVariant: 'danger',
  },
}

export default function CadernosPanel({
  state,
  onRetry,
  lockedCadernoId = null,
  formMode,
  editingCaderno,
  mutationState,
  isSubmitting,
  isReconciling,
  onStartCreate,
  onStartEdit,
  onOpenContent,
  onDelete,
  onSubmit,
  onCancelForm,
  onReconcile,
  onDecision,
}: CadernosPanelProps) {
  const [deleteTarget, setDeleteTarget] = useState<Caderno | null>(null)
  const [pendingDecision, setPendingDecision] =
    useState<CadernoUncertainDecision | null>(null)

  const busy = isSubmitting || isReconciling
  const uncertain = mutationState.status === 'uncertain'
  const actionsDisabled =
    state.status !== 'success' || busy || uncertain || formMode !== null

  // Foco do formulário (A1): o acionador fica desabilitado com o
  // formulário aberto e o formulário desmonta com o foco dentro ao
  // fechar. Guardamos o botão que abriu e restauramos o foco a ele
  // quando o formulário fecha e o botão volta a estar habilitado
  // (após cancelar, salvar ou resolver um incerto; erro definido
  // mantém o formulário aberto e não restaura nada).
  const formTriggerRef = useRef<HTMLButtonElement | null>(null)
  const panelTitleRef = useRef<HTMLHeadingElement | null>(null)
  const previousFormModeRef = useRef<CadernoFormMode>(formMode)
  const restoreFocusPendingRef = useRef(false)

  function startCreate(event: MouseEvent<HTMLButtonElement>): void {
    formTriggerRef.current = event.currentTarget
    onStartCreate()
  }

  function startEdit(
    event: MouseEvent<HTMLButtonElement>,
    caderno: Caderno,
  ): void {
    formTriggerRef.current = event.currentTarget
    onStartEdit(caderno)
  }

  useEffect(() => {
    if (previousFormModeRef.current !== null && formMode === null) {
      restoreFocusPendingRef.current = true
    }
    previousFormModeRef.current = formMode

    if (!restoreFocusPendingRef.current || formMode !== null) return

    // Não roubar o foco se a pessoa já o moveu para outro elemento
    // enquanto a lista atualizava; só recuperar quando ele se
    // perdeu (caiu no body com a desmontagem do formulário).
    const active = document.activeElement
    if (active && active !== document.body) {
      restoreFocusPendingRef.current = false
      return
    }

    const trigger = formTriggerRef.current
    if (trigger?.isConnected && !trigger.disabled) {
      restoreFocusPendingRef.current = false
      trigger.focus()
      return
    }

    // Acionador inexistente (ex.: edição de registro removido) ou
    // lista em erro definitivo: destino determinístico é o título
    // da listagem, nunca um elemento oculto ou desabilitado.
    if (!trigger?.isConnected || state.status === 'error') {
      restoreFocusPendingRef.current = false
      panelTitleRef.current?.focus()
    }
    // Caso contrário (lista atualizando após salvar), aguarda a
    // próxima renderização com o acionador reabilitado.
  }, [formMode, actionsDisabled, state.status])

  async function handleConfirmDelete(): Promise<void> {
    if (!deleteTarget) return

    await onDelete(deleteTarget)
    setDeleteTarget(null)
  }

  async function handleConfirmDecision(): Promise<void> {
    if (!pendingDecision) return

    await onDecision(pendingDecision)
    setPendingDecision(null)
  }

  const decisionModal = pendingDecision
    ? decisionModals[pendingDecision]
    : null

  return (
    <section
      className="panel study-notebooks-panel"
      aria-labelledby="study-notebooks-panel-title"
    >
      <div className="panel-heading">
        <div>
          <p className="eyebrow">CADERNOS DE ESTUDO</p>
          <h2 id="study-notebooks-panel-title" tabIndex={-1} ref={panelTitleRef}>
            Cadernos cadastrados
          </h2>
          <p className="panel-description">
            Consulte, cadastre, edite e exclua cadernos de estudo
            registrados na API.
          </p>
        </div>

        <div className="study-notebooks-panel-actions">
          <button
            className="button button-secondary"
            type="button"
            onClick={onRetry}
            disabled={busy || state.status === 'loading'}
          >
            Atualizar lista
          </button>
          <button
            className="button button-primary"
            type="button"
            onClick={startCreate}
            disabled={actionsDisabled}
          >
            Cadastrar caderno
          </button>
          <span className="count-badge" role="img" aria-label={state.data ? `${state.data.length} ${state.data.length === 1 ? 'caderno' : 'cadernos'}` : undefined}>{state.data?.length ?? '—'}</span>
        </div>
      </div>

      {state.status === 'loading' && !state.data && (
        <div className="study-notebooks-loading" role="status">
          <span className="planning-spinner" aria-hidden="true" />
          <span>Carregando cadernos de estudo...</span>
        </div>
      )}

      {state.status === 'error' && !state.data && (
        <StatusMessage
          title="Não foi possível carregar os cadernos de estudo"
          description={state.error}
          onRetry={onRetry}
          variant="danger"
        />
      )}

      {state.status === 'loading' && state.data && (
        <p className="study-notebooks-refresh-status" role="status">
          Atualizando lista de cadernos de estudo...
        </p>
      )}

      {state.status === 'error' && state.data && (
        <StatusMessage
          title="A lista pode estar desatualizada"
          description={state.error}
          onRetry={onRetry}
          compact
          variant="warning"
        />
      )}

      {(mutationState.status === 'success' ||
        mutationState.status === 'reconciled' ||
        mutationState.status === 'deleted') && (
        <p className="study-notebooks-success" role="status">
          {mutationState.message}
        </p>
      )}

      {mutationState.status === 'not-found' && (
        <StatusMessage
          title="Caderno de estudo não encontrado"
          description={mutationState.message}
          onRetry={state.status === 'success' ? undefined : onRetry}
          compact
          variant="warning"
        />
      )}

      {mutationState.status === 'sync-failed' &&
        state.status !== 'success' && (
        <StatusMessage
          title="Operação realizada, lista não atualizada"
          description={mutationState.message}
          onRetry={onRetry}
          compact
          variant="warning"
        />
      )}

      {mutationState.status === 'error' && formMode === null && (
        <p className="form-error" role="alert">
          {mutationState.message}
        </p>
      )}

      {uncertain && mutationState.mode === 'delete' && (
        <div className="study-notebooks-uncertain" role="alert">
          <strong>Resultado da exclusão ainda não confirmado</strong>
          <p>
            Caderno de estudo: “{mutationState.titulo}”.{' '}
            {mutationState.message}
          </p>

          {mutationState.reconciliationError && (
            <p>{mutationState.reconciliationError}</p>
          )}

          {mutationState.current && (
            <p>
              <strong>Dados atuais do servidor:</strong> “
              {mutationState.current.titulo}”
              {mutationState.current.descricao
                ? ` — ${mutationState.current.descricao}`
                : ' (sem descrição)'}
            </p>
          )}

          <div className="study-notebooks-actions">
            <button
              className="button button-primary"
              type="button"
              disabled={isReconciling}
              onClick={() => void onReconcile()}
            >
              {isReconciling
                ? 'Consultando...'
                : 'Consultar antes de decidir'}
            </button>
            <button
              className="button button-secondary"
              type="button"
              disabled={isReconciling || !mutationState.current}
              onClick={() => setPendingDecision('keep-notebook')}
            >
              Manter caderno
            </button>
            <button
              className="button button-secondary"
              type="button"
              disabled={isReconciling || !mutationState.current}
              onClick={() => setPendingDecision('delete-again')}
            >
              Excluir novamente
            </button>
          </div>

          <p className="study-notebooks-hint">
            {cadernoUncertainReloadWarning}
          </p>
        </div>
      )}

      {formMode === 'create' && (
        <CadernoForm
          mode="create"
          mutationState={mutationState}
          isReconciling={isReconciling}
          onSubmit={onSubmit}
          onCancel={onCancelForm}
          onReconcile={onReconcile}
          onRequestDecision={setPendingDecision}
        />
      )}

      {formMode === 'edit' && editingCaderno && (
        <CadernoForm
          key={`edit-${editingCaderno.id}`}
          mode="edit"
          initialValue={editingCaderno}
          mutationState={mutationState}
          isReconciling={isReconciling}
          onSubmit={onSubmit}
          onCancel={onCancelForm}
          onReconcile={onReconcile}
          onRequestDecision={setPendingDecision}
        />
      )}

      {state.data && (
        <section
          className="study-notebooks-list"
          aria-label="Cadernos de estudo cadastrados"
        >
          {state.data.length === 0 ? (
            <EmptyState
              title="Nenhum caderno de estudo cadastrado"
              description="Os cadernos de estudo cadastrados aparecerão aqui."
              icon="book"
            />
          ) : (
            state.data.map((caderno) => {
              // Com operação de seção pendente no caderno aberto,
              // abrir outro e editar/excluir o aberto ficam
              // travados; reabrir o mesmo continua permitido.
              const locked = lockedCadernoId === caderno.id
              const otherLocked =
                lockedCadernoId !== null && !locked
              return (
              <article className="study-notebooks-card" key={caderno.id}>
                <div className="study-notebooks-card-heading">
                  <h3>{caderno.titulo}</h3>
                  <span className="study-notebooks-card-date">
                    Criado em {formatDateTime(caderno.criadoEm)}
                  </span>
                </div>
                <p className="study-notebooks-card-description">
                  {caderno.descricao?.trim()
                    ? caderno.descricao
                    : 'Sem descrição'}
                </p>
                <div className="study-notebooks-actions">
                  <button
                    className="button button-primary"
                    type="button"
                    aria-label={`Abrir conteúdo do caderno ${caderno.titulo} (ID ${caderno.id})`}
                    onClick={() => onOpenContent(caderno)}
                    disabled={actionsDisabled || otherLocked}
                  >
                    Abrir conteúdo
                  </button>
                  <button
                    className="button button-secondary"
                    type="button"
                    aria-label={`Editar caderno ${caderno.titulo} (ID ${caderno.id})`}
                    onClick={(event) => startEdit(event, caderno)}
                    disabled={actionsDisabled || locked}
                  >
                    Editar
                  </button>
                  <button
                    className="button button-secondary"
                    type="button"
                    aria-label={`Excluir caderno ${caderno.titulo} (ID ${caderno.id})`}
                    onClick={() => setDeleteTarget(caderno)}
                    disabled={actionsDisabled || locked}
                  >
                    Excluir
                  </button>
                </div>
              </article>
              )
            })
          )}
        </section>
      )}

      <ConfirmActionModal
        open={deleteTarget !== null}
        title="Excluir caderno de estudo"
        message={
          deleteTarget
            ? `Excluir o caderno de estudo “${deleteTarget.titulo}” (ID ${deleteTarget.id}, criado em ${formatDateTime(deleteTarget.criadoEm)})? Todas as seções e anotações deste caderno também serão excluídas. Esta ação é irreversível pela interface.`
            : ''
        }
        confirmLabel="Excluir caderno"
        confirmVariant="danger"
        busy={isSubmitting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmActionModal
        open={decisionModal !== null}
        title={decisionModal?.title ?? ''}
        message={decisionModal?.message ?? ''}
        confirmLabel={decisionModal?.confirmLabel ?? ''}
        confirmVariant={decisionModal?.confirmVariant ?? 'primary'}
        busy={isReconciling}
        onConfirm={() => void handleConfirmDecision()}
        onCancel={() => setPendingDecision(null)}
      />
    </section>
  )
}
