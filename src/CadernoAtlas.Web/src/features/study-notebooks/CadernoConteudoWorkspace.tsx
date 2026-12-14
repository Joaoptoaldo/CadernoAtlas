import './study-notebooks.css'
import { useEffect, useRef, useState } from 'react'
import { isHttpError } from '../../apiClient'
import ConfirmActionModal from '../../components/ui/ConfirmActionModal'
import EmptyState from '../../components/ui/EmptyState'
import StatusMessage from '../../components/ui/StatusMessage'
import { isMutationSyncError } from '../shared/mutationOutcome'
import SecaoForm from './SecaoForm'
import type {
  Caderno,
  SecaoCaderno,
  SecaoCadernoRequest,
  SecaoUncertainDecision,
} from './cadernoTypes'
import { useAnotacaoDetalhe } from './useAnotacaoDetalhe'
import { useAnotacoesSecao } from './useAnotacoesSecao'
import { useSecaoCadernoMutations } from './useSecaoCadernoMutations'
import { useSecoesCaderno } from './useSecoesCaderno'

interface CadernoConteudoWorkspaceProps {
  caderno: Caderno
  active: boolean
  onBack: () => void
  onOperationPendingChange: (pending: boolean) => void
  onUnsavedFormChange: (unsaved: boolean) => void
}

type SecaoFormMode = 'create' | 'edit' | null

function formatDateTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Não informada'
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date)
}

const decisionModals: Record<
  SecaoUncertainDecision,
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
      'Utilizar a seção encontrada como resultado do cadastro? Não é possível confirmar que ela foi criada pela requisição original, e nenhuma nova requisição de cadastro será enviada.',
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
  'keep-section': {
    title: 'Manter seção',
    message:
      'Manter a seção e encerrar o acompanhamento da exclusão incerta? Uma nova consulta será feita antes de resolver, e nenhuma nova exclusão será enviada. A requisição original ainda pode ser concluída depois pelo servidor.',
    confirmLabel: 'Manter seção',
    confirmVariant: 'primary',
  },
  'delete-again': {
    title: 'Excluir novamente',
    message:
      'Excluir novamente a seção? Esta é uma nova tentativa manual de exclusão, irreversível pela interface, e também removerá todas as anotações da seção. Uma nova consulta será feita antes de enviar a exclusão.',
    confirmLabel: 'Excluir novamente',
    confirmVariant: 'danger',
  },
}

export default function CadernoConteudoWorkspace({
  caderno,
  active,
  onBack,
  onOperationPendingChange,
  onUnsavedFormChange,
}: CadernoConteudoWorkspaceProps) {
  const secoes = useSecoesCaderno({ active, cadernoId: caderno.id })
  const mutations = useSecaoCadernoMutations({ cadernoId: caderno.id })

  const [formMode, setFormMode] = useState<SecaoFormMode>(null)
  const [formDirty, setFormDirty] = useState(false)
  const [editingSecao, setEditingSecao] = useState<SecaoCaderno | null>(null)
  const [selectedSecaoId, setSelectedSecaoId] = useState<number | null>(null)
  const [selectedAnotacaoId, setSelectedAnotacaoId] = useState<number | null>(
    null,
  )
  const [deleteTarget, setDeleteTarget] = useState<SecaoCaderno | null>(null)
  const [pendingDecision, setPendingDecision] =
    useState<SecaoUncertainDecision | null>(null)

  const headingRef = useRef<HTMLHeadingElement>(null)
  const wasActiveRef = useRef(false)

  // Se a seção selecionada sumir da lista (exclusão confirmada ou
  // atualização), a seleção efetiva é encerrada sem consultar um
  // contexto que não existe mais.
  const effectiveSecaoId: number | null =
    selectedSecaoId !== null &&
    secoes.state.status === 'success' &&
    !secoes.state.data.some((secao) => secao.id === selectedSecaoId)
      ? null
      : selectedSecaoId

  // Seleção que some da lista confirmada é limpa do estado (ajuste
  // durante a renderização), para não ressuscitar se o item
  // reaparecer numa lista posterior.
  if (
    selectedSecaoId !== null &&
    secoes.state.status === 'success' &&
    !secoes.state.data.some((secao) => secao.id === selectedSecaoId)
  ) {
    setSelectedSecaoId(null)
    setSelectedAnotacaoId(null)
  }

  const anotacoes = useAnotacoesSecao({
    active,
    cadernoId: caderno.id,
    secaoId: effectiveSecaoId,
  })

  const effectiveAnotacaoId: number | null =
    selectedAnotacaoId !== null &&
    anotacoes.state.status === 'success' &&
    !anotacoes.state.data.some(
      (anotacao) => anotacao.id === selectedAnotacaoId,
    )
      ? null
      : selectedAnotacaoId

  if (
    selectedAnotacaoId !== null &&
    anotacoes.state.status === 'success' &&
    !anotacoes.state.data.some(
      (anotacao) => anotacao.id === selectedAnotacaoId,
    )
  ) {
    setSelectedAnotacaoId(null)
  }

  const detalhe = useAnotacaoDetalhe({
    active,
    cadernoId: caderno.id,
    secaoId: effectiveSecaoId,
    anotacaoId: effectiveAnotacaoId,
  })

  const uncertain = mutations.state.status === 'uncertain'
  const busy = mutations.isSubmitting || mutations.isReconciling
  const actionsDisabled =
    secoes.state.status !== 'success' || busy || uncertain || formMode !== null

  // A página precisa saber de qualquer operação em envio ou
  // incerta, não só da incerta: trocar de caderno desmonta este
  // workspace e perderia o acompanhamento, e excluir o caderno
  // aberto deixaria a pendência sem caminho de resolução.
  const operationPending = busy || uncertain

  useEffect(() => {
    onOperationPendingChange(operationPending)
  }, [onOperationPendingChange, operationPending])

  // Formulário de seção com alterações não salvas: a página trava
  // abrir outro caderno (desmontaria este workspace e perderia o
  // rascunho); voltar e reabrir o mesmo preserva o formulário.
  const unsavedForm = formMode !== null && formDirty

  useEffect(() => {
    onUnsavedFormChange(unsavedForm)
  }, [onUnsavedFormChange, unsavedForm])

  useEffect(
    () => () => {
      onUnsavedFormChange(false)
    },
    [onUnsavedFormChange],
  )

  // Seleção atual para os desfechos assíncronos: o ID excluído vem
  // do retorno da mutação e é comparado com a seleção vigente no
  // momento da conclusão, não com a capturada no clique.
  const selectedSecaoIdRef = useRef<number | null>(null)

  useEffect(() => {
    selectedSecaoIdRef.current = selectedSecaoId
  }, [selectedSecaoId])

  useEffect(() => {
    if (active && !wasActiveRef.current) {
      headingRef.current?.focus()
    }
    wasActiveRef.current = active
  }, [active])


  function focusHeading(): void {
    headingRef.current?.focus()
  }

  function focusHeadingAfterModalClose(): void {
    // O fechamento do modal restaura o foco ao acionador (que pode
    // ter sumido ou estar desabilitado); o título é o destino
    // determinístico depois dessa restauração.
    requestAnimationFrame(() => {
      headingRef.current?.focus()
    })
  }

  function closeFormAndRefresh(): void {
    setFormMode(null)
    setFormDirty(false)
    setEditingSecao(null)
    secoes.retry()
    focusHeading()
  }

  function startCreate(): void {
    if (actionsDisabled) return
    mutations.reset()
    setEditingSecao(null)
    setFormMode('create')
  }

  function startEdit(secao: SecaoCaderno): void {
    if (actionsDisabled) return
    mutations.reset()
    setEditingSecao(secao)
    setFormMode('edit')
  }

  async function handleSubmit(request: SecaoCadernoRequest): Promise<void> {
    try {
      if (formMode === 'create') {
        await mutations.createSecao(request)
      } else if (formMode === 'edit' && editingSecao) {
        await mutations.updateSecao(editingSecao.id, request)
      } else {
        throw new Error('Não foi possível identificar a operação solicitada.')
      }
    } catch (error: unknown) {
      if (
        isMutationSyncError(error) ||
        (isHttpError(error) && error.status === 404)
      ) {
        closeFormAndRefresh()
        return
      }
      throw error
    }
    closeFormAndRefresh()
  }

  async function handleConfirmDelete(): Promise<void> {
    if (!deleteTarget) return
    const target = deleteTarget
    // O modal permanece aberto (com busy) até a operação assentar,
    // como no painel de cadernos; só então fecha.
    try {
      const outcome = await mutations.deleteSecao(target)
      clearSelectionIfDeleted(outcome.deletedSecaoId)
      secoes.retry()
    } catch {
      // Incerteza ou erro definido: nenhuma exclusão foi
      // confirmada, a seleção é preservada e o estado da mutação
      // apresenta o acompanhamento ou o erro.
    } finally {
      setDeleteTarget(null)
      focusHeadingAfterModalClose()
    }
  }

  function clearSelectionIfDeleted(deletedSecaoId: number | null): void {
    // Só a exclusão confirmada da própria seção selecionada limpa
    // a seleção (mesmo se o refresh da lista falhar, para não
    // consultar anotações de uma seção que não existe mais).
    // Excluir outra seção preserva a seleção e o detalhe atuais.
    if (
      deletedSecaoId !== null &&
      selectedSecaoIdRef.current === deletedSecaoId
    ) {
      setSelectedSecaoId(null)
      setSelectedAnotacaoId(null)
    }
  }

  async function handleReconcile(): Promise<void> {
    try {
      const outcome = await mutations.reconcile()
      if (outcome.resolved) {
        clearSelectionIfDeleted(outcome.deletedSecaoId)
        closeFormAndRefresh()
      }
    } catch {
      // Falha de consulta preserva a pendência e a seleção; o erro
      // já está no estado da mutação.
    }
  }

  async function handleConfirmDecision(): Promise<void> {
    if (!pendingDecision) return
    const decision = pendingDecision
    let resolved = false
    // O modal permanece aberto (com busy) até a decisão assentar.
    try {
      // O desfecho informa o ID efetivamente excluído, se houver:
      // excluir novamente e manter com consulta 404 confirmam a
      // exclusão; manter com a seção existente não exclui nada.
      // A seleção só limpa se for a seção excluída.
      const outcome = await (async () => {
        switch (decision) {
          case 'accept-match':
            return mutations.acceptPossibleMatch()
          case 'stop-tracking':
            return mutations.stopTrackingUncertainMutation()
          case 'keep-current':
            return mutations.keepCurrentAfterUncertainEdit()
          case 'reapply':
            return mutations.reapplyAfterUncertainEdit()
          case 'keep-section':
            return mutations.keepAfterUncertainDelete()
          case 'delete-again':
            return mutations.deleteAgainAfterUncertain()
        }
      })()
      resolved = outcome.resolved
      if (resolved) {
        clearSelectionIfDeleted(outcome.deletedSecaoId)
        closeFormAndRefresh()
      }
    } catch {
      // Decisão recusada ou falha de consulta preserva a pendência
      // e a seleção; o estado da mutação apresenta o motivo.
    } finally {
      setPendingDecision(null)
      // Resolvido: o formulário fecha e o acionador some, então o
      // foco vai ao título. Não resolvido: a restauração do modal
      // devolve o foco ao botão da decisão no formulário.
      if (resolved) focusHeadingAfterModalClose()
    }
  }

  function handleCancelForm(): void {
    mutations.reset()
    if (mutations.state.status === 'uncertain') return
    setFormMode(null)
    setFormDirty(false)
    setEditingSecao(null)
    focusHeading()
  }

  function selectSecao(secaoId: number): void {
    if (secaoId === selectedSecaoId) return
    setSelectedSecaoId(secaoId)
    setSelectedAnotacaoId(null)
  }

  const mutationState = mutations.state
  const decisionModal = pendingDecision ? decisionModals[pendingDecision] : null
  const selectedSecao =
    secoes.state.data?.find((secao) => secao.id === effectiveSecaoId) ?? null

  return (
    <section
      className="panel study-notebooks-panel study-notebooks-workspace"
      aria-labelledby="study-notebooks-workspace-title"
    >
      <div className="panel-heading">
        <div>
          <p className="eyebrow">CONTEÚDO DO CADERNO</p>
          <h2
            id="study-notebooks-workspace-title"
            ref={headingRef}
            tabIndex={-1}
          >
            {caderno.titulo}
          </h2>
          <p className="panel-description">
            Gerencie as seções deste caderno e consulte suas anotações.
          </p>
        </div>
        <div className="study-notebooks-panel-actions">
          <button
            className="button button-secondary"
            type="button"
            onClick={onBack}
          >
            Voltar aos cadernos
          </button>
          <button
            className="button button-secondary"
            type="button"
            onClick={secoes.retry}
            disabled={busy || (secoes.state.status === 'loading' && !secoes.state.data)}
          >
            Atualizar seções
          </button>
          <button
            className="button button-primary"
            type="button"
            onClick={startCreate}
            disabled={actionsDisabled}
          >
            Cadastrar seção
          </button>
        </div>
      </div>

      {(mutationState.status === 'success' ||
        mutationState.status === 'reconciled' ||
        mutationState.status === 'deleted') && (
        <p className="study-notebooks-success" role="status">
          {mutationState.message}
        </p>
      )}

      {mutationState.status === 'not-found' && (
        <StatusMessage
          title="Registro não encontrado"
          description={mutationState.message}
          onRetry={secoes.retry}
          compact
          variant="warning"
        />
      )}

      {mutationState.status === 'sync-failed' && (
        <StatusMessage
          title="Operação realizada, lista não atualizada"
          description={mutationState.message}
          onRetry={secoes.retry}
          compact
          variant="warning"
        />
      )}

      {mutationState.status === 'error' && formMode === null && (
        <p className="form-error" role="alert">
          {mutationState.message}
        </p>
      )}

      {mutationState.status === 'uncertain' && mutationState.mode === 'delete' && (
        <div className="study-notebooks-uncertain" role="alert">
          <strong>Resultado da exclusão ainda não confirmado</strong>
          <p>
            Seção: “{mutationState.titulo}”. {mutationState.message}
          </p>
          {mutationState.reconciliationError && (
            <p>{mutationState.reconciliationError}</p>
          )}
          {mutationState.current && (
            <p>
              <strong>Dados atuais do servidor:</strong> “
              {mutationState.current.titulo}” (
              {mutationState.current.quantidadeAnotacoes}{' '}
              {mutationState.current.quantidadeAnotacoes === 1
                ? 'anotação'
                : 'anotações'}
              )
            </p>
          )}
          <div className="study-notebooks-actions">
            <button
              className="button button-primary"
              type="button"
              disabled={mutations.isReconciling}
              onClick={() => void handleReconcile()}
            >
              {mutations.isReconciling
                ? 'Consultando...'
                : 'Consultar antes de decidir'}
            </button>
            <button
              className="button button-secondary"
              type="button"
              disabled={mutations.isReconciling || !mutationState.current}
              onClick={() => setPendingDecision('keep-section')}
            >
              Manter seção
            </button>
            <button
              className="button button-secondary"
              type="button"
              disabled={mutations.isReconciling || !mutationState.current}
              onClick={() => setPendingDecision('delete-again')}
            >
              Excluir novamente
            </button>
          </div>
        </div>
      )}

      {formMode === 'create' && (
        <SecaoForm
          mode="create"
          mutationState={mutationState}
          isReconciling={mutations.isReconciling}
          onSubmit={handleSubmit}
          onCancel={handleCancelForm}
          onReconcile={handleReconcile}
          onRequestDecision={setPendingDecision}
          onDirtyChange={setFormDirty}
        />
      )}

      {formMode === 'edit' && editingSecao && (
        <SecaoForm
          key={`edit-${editingSecao.id}`}
          mode="edit"
          initialValue={editingSecao}
          mutationState={mutationState}
          isReconciling={mutations.isReconciling}
          onSubmit={handleSubmit}
          onCancel={handleCancelForm}
          onReconcile={handleReconcile}
          onRequestDecision={setPendingDecision}
          onDirtyChange={setFormDirty}
        />
      )}

      <div className="study-notebooks-workspace-grid">
        <section
          className="study-notebooks-workspace-column"
          aria-labelledby="study-notebooks-sections-title"
        >
          <h3 id="study-notebooks-sections-title">Seções</h3>

          {secoes.state.status === 'loading' && !secoes.state.data && (
            <div className="study-notebooks-loading" role="status">
              <span className="planning-spinner" aria-hidden="true" />
              <span>Carregando seções...</span>
            </div>
          )}

          {secoes.state.status === 'error' && !secoes.state.data && (
            <StatusMessage
              title="Não foi possível carregar as seções"
              description={secoes.state.error}
              onRetry={secoes.retry}
              variant="danger"
            />
          )}

          {secoes.state.status === 'loading' && secoes.state.data && (
            <p className="study-notebooks-refresh-status" role="status">
              Atualizando lista de seções...
            </p>
          )}

          {secoes.state.status === 'error' && secoes.state.data && (
            <StatusMessage
              title="A lista de seções pode estar desatualizada"
              description={secoes.state.error}
              onRetry={secoes.retry}
              compact
              variant="warning"
            />
          )}

          {secoes.state.data &&
            (secoes.state.data.length === 0 ? (
              <EmptyState
                title="Nenhuma seção cadastrada"
                description="Cadastre a primeira seção para organizar o conteúdo deste caderno."
                icon="book"
              />
            ) : (
              <ul className="study-notebooks-section-list">
                {secoes.state.data.map((secao) => {
                  const selected = secao.id === effectiveSecaoId
                  return (
                    <li
                      key={secao.id}
                      className={`study-notebooks-section-item${
                        selected ? ' is-selected' : ''
                      }`}
                    >
                      <button
                        className="study-notebooks-section-select"
                        type="button"
                        aria-pressed={selected}
                        aria-label={`Abrir seção ${secao.titulo} (ID ${secao.id})`}
                        onClick={() => selectSecao(secao.id)}
                      >
                        <span className="study-notebooks-section-title">
                          {secao.titulo}
                        </span>
                        <span className="study-notebooks-section-count">
                          {secao.quantidadeAnotacoes}{' '}
                          {secao.quantidadeAnotacoes === 1
                            ? 'anotação'
                            : 'anotações'}
                        </span>
                      </button>
                      <div className="study-notebooks-actions">
                        <button
                          className="button button-secondary"
                          type="button"
                          aria-label={`Renomear seção ${secao.titulo} (ID ${secao.id})`}
                          onClick={() => startEdit(secao)}
                          disabled={actionsDisabled}
                        >
                          Renomear
                        </button>
                        <button
                          className="button button-secondary"
                          type="button"
                          aria-label={`Excluir seção ${secao.titulo} (ID ${secao.id})`}
                          onClick={() => setDeleteTarget(secao)}
                          disabled={actionsDisabled}
                        >
                          Excluir
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            ))}
        </section>

        <section
          className="study-notebooks-workspace-column"
          aria-labelledby="study-notebooks-notes-title"
        >
          <h3 id="study-notebooks-notes-title">
            {selectedSecao
              ? `Anotações de “${selectedSecao.titulo}”`
              : 'Anotações'}
          </h3>

          {effectiveSecaoId === null && (
            <EmptyState
              title="Nenhuma seção selecionada"
              description="Selecione uma seção para consultar suas anotações."
              icon="book"
            />
          )}

          {effectiveSecaoId !== null &&
            anotacoes.state.status === 'loading' &&
            !anotacoes.state.data && (
              <div className="study-notebooks-loading" role="status">
                <span className="planning-spinner" aria-hidden="true" />
                <span>Carregando anotações...</span>
              </div>
            )}

          {effectiveSecaoId !== null &&
            anotacoes.state.status === 'error' &&
            !anotacoes.state.data && (
              <StatusMessage
                title="Não foi possível carregar as anotações"
                description={anotacoes.state.error}
                onRetry={anotacoes.retry}
                variant="danger"
              />
            )}

          {effectiveSecaoId !== null &&
            anotacoes.state.status === 'error' &&
            anotacoes.state.data && (
              <StatusMessage
                title="A lista de anotações pode estar desatualizada"
                description={anotacoes.state.error}
                onRetry={anotacoes.retry}
                compact
                variant="warning"
              />
            )}

          {effectiveSecaoId !== null &&
            anotacoes.state.data &&
            (anotacoes.state.data.length === 0 ? (
              <EmptyState
                title="Nenhuma anotação nesta seção"
                description="As anotações desta seção aparecerão aqui quando forem cadastradas."
                icon="book"
              />
            ) : (
              <ul className="study-notebooks-note-list">
                {anotacoes.state.data.map((anotacao) => {
                  const selected = anotacao.id === effectiveAnotacaoId
                  return (
                    <li key={anotacao.id}>
                      <button
                        className={`study-notebooks-note-select${
                          selected ? ' is-selected' : ''
                        }`}
                        type="button"
                        aria-pressed={selected}
                        aria-label={`Abrir anotação ${anotacao.titulo} (ID ${anotacao.id})`}
                        onClick={() => setSelectedAnotacaoId(anotacao.id)}
                      >
                        <span className="study-notebooks-section-title">
                          {anotacao.titulo}
                        </span>
                        <span className="study-notebooks-section-count">
                          Atualizada em {formatDateTime(anotacao.atualizadoEm)}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            ))}

          {effectiveAnotacaoId !== null &&
            detalhe.state.status === 'loading' &&
            !detalhe.state.data && (
              <div className="study-notebooks-loading" role="status">
                <span className="planning-spinner" aria-hidden="true" />
                <span>Carregando anotação...</span>
              </div>
            )}

          {effectiveAnotacaoId !== null &&
            detalhe.state.status === 'error' &&
            !detalhe.state.data && (
              <StatusMessage
                title="Não foi possível carregar a anotação"
                description={detalhe.state.error}
                onRetry={detalhe.retry}
                variant="danger"
              />
            )}

          {effectiveAnotacaoId !== null &&
            detalhe.state.status === 'error' &&
            detalhe.state.data && (
              <StatusMessage
                title="A anotação pode estar desatualizada"
                description={detalhe.state.error}
                onRetry={detalhe.retry}
                compact
                variant="warning"
              />
            )}

          {detalhe.state.data && effectiveAnotacaoId !== null && (
            <article
              className="study-notebooks-note-detail"
              aria-labelledby="study-notebooks-note-detail-title"
            >
              <h4 id="study-notebooks-note-detail-title">
                {detalhe.state.data.titulo}
              </h4>
              <p className="study-notebooks-card-date">
                Atualizada em {formatDateTime(detalhe.state.data.atualizadoEm)}
              </p>
              <pre className="study-notebooks-note-content">
                {detalhe.state.data.conteudoMarkdown}
              </pre>
            </article>
          )}
        </section>
      </div>

      <ConfirmActionModal
        open={deleteTarget !== null}
        title="Excluir seção"
        message={
          deleteTarget
            ? `Excluir a seção “${deleteTarget.titulo}” (ID ${deleteTarget.id})? Todas as anotações desta seção também serão excluídas${
                deleteTarget.quantidadeAnotacoes > 0
                  ? ` (${deleteTarget.quantidadeAnotacoes} ${
                      deleteTarget.quantidadeAnotacoes === 1
                        ? 'anotação'
                        : 'anotações'
                    })`
                  : ''
              }. Esta ação é irreversível pela interface.`
            : ''
        }
        confirmLabel="Excluir seção"
        confirmVariant="danger"
        busy={mutations.isSubmitting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmActionModal
        open={decisionModal !== null}
        title={decisionModal?.title ?? ''}
        message={decisionModal?.message ?? ''}
        confirmLabel={decisionModal?.confirmLabel ?? ''}
        confirmVariant={decisionModal?.confirmVariant ?? 'primary'}
        busy={mutations.isReconciling}
        onConfirm={() => void handleConfirmDecision()}
        onCancel={() => setPendingDecision(null)}
      />
    </section>
  )
}
