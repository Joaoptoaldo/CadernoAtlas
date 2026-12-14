import './study-notebooks.css'
import { useEffect, useRef, useState } from 'react'
import { isHttpError } from '../../apiClient'
import ConfirmActionModal from '../../components/ui/ConfirmActionModal'
import EmptyState from '../../components/ui/EmptyState'
import StatusMessage from '../../components/ui/StatusMessage'
import { isMutationSyncError } from '../shared/mutationOutcome'
import AnotacaoForm from './AnotacaoForm'
import AnotacaoMarkdown from './AnotacaoMarkdown'
import SecaoForm from './SecaoForm'
import type {
  AnotacaoCaderno,
  AnotacaoCadernoRequest,
  AnotacaoCadernoResumo,
  AnotacaoUncertainDecision,
  Caderno,
  SecaoCaderno,
  SecaoCadernoRequest,
  SecaoUncertainDecision,
} from './cadernoTypes'
import { useAnotacaoCadernoMutations } from './useAnotacaoCadernoMutations'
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
type AnotacaoFormMode = 'create' | 'edit' | null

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

const noteDecisionModals: Record<
  AnotacaoUncertainDecision,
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
      'Utilizar a anotação encontrada como resultado do cadastro? Não é possível confirmar que ela foi criada pela requisição original, e nenhuma nova requisição de cadastro será enviada.',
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
  'keep-note': {
    title: 'Manter anotação',
    message:
      'Manter a anotação e encerrar o acompanhamento da exclusão incerta? Uma nova consulta será feita antes de resolver, e nenhuma nova exclusão será enviada. A requisição original ainda pode ser concluída depois pelo servidor.',
    confirmLabel: 'Manter anotação',
    confirmVariant: 'primary',
  },
  'delete-again': {
    title: 'Excluir novamente',
    message:
      'Excluir novamente a anotação? Esta é uma nova tentativa manual de exclusão, irreversível pela interface. Uma nova consulta será feita antes de enviar a exclusão.',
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
  const noteMutations = useAnotacaoCadernoMutations({
    cadernoId: caderno.id,
  })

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
  const [noteFormMode, setNoteFormMode] = useState<AnotacaoFormMode>(null)
  const [noteFormDirty, setNoteFormDirty] = useState(false)
  const [editingAnotacao, setEditingAnotacao] =
    useState<AnotacaoCaderno | null>(null)
  const [deleteNoteTarget, setDeleteNoteTarget] =
    useState<AnotacaoCadernoResumo | null>(null)
  const [pendingNoteDecision, setPendingNoteDecision] =
    useState<AnotacaoUncertainDecision | null>(null)
  const [discardNoteConfirm, setDiscardNoteConfirm] = useState(false)
  const [navigationWarning, setNavigationWarning] = useState<string | null>(
    null,
  )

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
  const noteUncertain = noteMutations.state.status === 'uncertain'
  const noteBusy = noteMutations.isSubmitting || noteMutations.isReconciling
  const actionsDisabled =
    secoes.state.status !== 'success' ||
    busy ||
    uncertain ||
    formMode !== null ||
    noteBusy ||
    noteUncertain ||
    noteFormMode !== null
  const noteActionsDisabled =
    effectiveSecaoId === null ||
    anotacoes.state.status !== 'success' ||
    busy ||
    uncertain ||
    formMode !== null ||
    noteBusy ||
    noteUncertain ||
    noteFormMode !== null

  // A página precisa saber de qualquer operação em envio ou
  // incerta, não só da incerta: trocar de caderno desmonta este
  // workspace e perderia o acompanhamento, e excluir o caderno
  // aberto deixaria a pendência sem caminho de resolução.
  const operationPending = busy || uncertain || noteBusy || noteUncertain

  useEffect(() => {
    onOperationPendingChange(operationPending)
  }, [onOperationPendingChange, operationPending])

  // Formulário de seção com alterações não salvas: a página trava
  // abrir outro caderno (desmontaria este workspace e perderia o
  // rascunho); voltar e reabrir o mesmo preserva o formulário.
  const unsavedForm =
    (formMode !== null && formDirty) ||
    (noteFormMode !== null && noteFormDirty)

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

  const selectedAnotacaoIdRef = useRef<number | null>(null)

  useEffect(() => {
    selectedAnotacaoIdRef.current = selectedAnotacaoId
  }, [selectedAnotacaoId])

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

  function closeFormAndRefresh(secaoIdParaSelecionar?: number): void {
    setFormMode(null)
    setFormDirty(false)
    setEditingSecao(null)
    // Seção recém-cadastrada (ou correspondência aceita) já vem
    // selecionada: sem isso, o fluxo criar seção → criar anotação
    // dependia de um clique intermediário sem affordance. Só chega
    // aqui com o cadastro confirmado ou aceito explicitamente, e o
    // formulário de seção não coexiste com rascunho/incerto de
    // anotação (actionsDisabled), então nada é atropelado.
    if (secaoIdParaSelecionar !== undefined) {
      setSelectedSecaoId(secaoIdParaSelecionar)
      setSelectedAnotacaoId(null)
    }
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
    let createdSecaoId: number | undefined
    try {
      if (formMode === 'create') {
        const created = await mutations.createSecao(request)
        createdSecaoId = created.id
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
    // No sync-failed o ID criado não volta do hook (a exceção sobe
    // antes do retorno): o banner pede atualizar a lista e o botão
    // de anotação segue visível com a dica de selecionar a seção.
    closeFormAndRefresh(createdSecaoId)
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
    // Aceitar a correspondência de um cadastro incerto também
    // seleciona a seção aceita, como o cadastro confirmado; o ID
    // é o da correspondência exibida no momento da decisão.
    const acceptedSecaoId =
      decision === 'accept-match' &&
      mutations.state.status === 'uncertain' &&
      mutations.state.mode === 'create'
        ? mutations.state.possibleMatch?.id
        : undefined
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
        closeFormAndRefresh(acceptedSecaoId)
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

  // Rascunho de anotação e operação de anotação em envio/incerta
  // travam trocar de seção/anotação: o formulário e o
  // acompanhamento pertencem ao contexto atual e não podem ser
  // descartados silenciosamente. Voltar à listagem preserva o
  // workspace montado; abrir outro caderno é travado pela página
  // via onUnsavedFormChange/onOperationPendingChange.
  function noteContextLocked(): boolean {
    if (noteFormMode !== null && noteFormDirty) {
      setNavigationWarning(
        'Há alterações não salvas na anotação. Salve ou cancele o formulário antes de trocar de seção ou de anotação.',
      )
      return true
    }
    if (noteBusy || noteUncertain) {
      setNavigationWarning(
        'Há uma operação de anotação em andamento ou ainda não confirmada. Conclua ou reconcilie a operação antes de trocar de seção ou de anotação.',
      )
      return true
    }
    return false
  }

  // Formulário de anotação aberto e intocado não trava a troca de
  // contexto (nada foi digitado), mas também não pode sobreviver a
  // ela: mantido aberto, o salvamento miraria a seção nova com o
  // ID da anotação antiga e geraria um 404 confuso da própria
  // interface. Fechar o intocado ao trocar é a opção coerente com
  // o padrão do workspace; rascunho alterado e operação
  // pendente/incerta continuam travando em noteContextLocked.
  function closeUntouchedNoteForm(): void {
    if (noteFormMode === null || noteFormDirty) return
    noteMutations.reset()
    setNoteFormMode(null)
    setNoteFormDirty(false)
    setEditingAnotacao(null)
    setDiscardNoteConfirm(false)
  }

  function selectSecao(secaoId: number): void {
    if (secaoId === selectedSecaoId) return
    if (noteContextLocked()) return
    closeUntouchedNoteForm()
    setNavigationWarning(null)
    setSelectedSecaoId(secaoId)
    setSelectedAnotacaoId(null)
  }

  function selectAnotacao(anotacaoId: number): void {
    if (anotacaoId === selectedAnotacaoId) return
    if (noteContextLocked()) return
    closeUntouchedNoteForm()
    setNavigationWarning(null)
    setSelectedAnotacaoId(anotacaoId)
  }

  function closeNoteFormAndRefresh(anotacaoId: number | null): void {
    setNoteFormMode(null)
    setNoteFormDirty(false)
    setEditingAnotacao(null)
    setNavigationWarning(null)
    if (anotacaoId !== null) setSelectedAnotacaoId(anotacaoId)
    anotacoes.retry()
    secoes.retry()
    detalhe.retry()
    focusHeading()
  }

  function startCreateNote(): void {
    if (noteActionsDisabled) return
    noteMutations.reset()
    setEditingAnotacao(null)
    setNoteFormMode('create')
  }

  function startEditNote(): void {
    if (noteActionsDisabled || !detalhe.state.data) return
    if (detalhe.state.status === 'error') return
    noteMutations.reset()
    setEditingAnotacao(detalhe.state.data)
    setNoteFormMode('edit')
  }

  async function handleNoteSubmit(
    request: AnotacaoCadernoRequest,
  ): Promise<void> {
    if (effectiveSecaoId === null) {
      throw new Error('Selecione uma seção antes de salvar a anotação.')
    }
    try {
      const outcome =
        noteFormMode === 'create'
          ? await noteMutations.createAnotacao(effectiveSecaoId, request)
          : noteFormMode === 'edit' && editingAnotacao
            ? await noteMutations.updateAnotacao(
                effectiveSecaoId,
                editingAnotacao.id,
                request,
              )
            : null
      if (!outcome) {
        throw new Error('Não foi possível identificar a operação solicitada.')
      }
      // Edição com 404: invalida a seleção pelo ID do outcome,
      // mesmo se o refresh da lista falhar e preservar os dados.
      clearNoteSelectionIfUnavailable(outcome.unavailableAnotacaoId)
      closeNoteFormAndRefresh(outcome.anotacaoId)
    } catch (error: unknown) {
      if (isHttpError(error) && error.status === 404) {
        closeNoteFormAndRefresh(null)
        return
      }
      throw error
    }
  }

  function handleCancelNoteForm(): void {
    if (noteMutations.state.status === 'uncertain') return
    if (noteFormDirty) {
      setDiscardNoteConfirm(true)
      return
    }
    noteMutations.reset()
    closeNoteFormAndRefresh(null)
  }

  function handleConfirmDiscardNote(): void {
    setDiscardNoteConfirm(false)
    noteMutations.reset()
    closeNoteFormAndRefresh(null)
  }

  function clearNoteSelectionIfDeleted(
    deletedAnotacaoId: number | null,
  ): void {
    if (
      deletedAnotacaoId !== null &&
      selectedAnotacaoIdRef.current === deletedAnotacaoId
    ) {
      setSelectedAnotacaoId(null)
    }
  }

  // Edição com 404 (normal, reconciliada ou decidida): o contexto
  // da anotação não está mais disponível — sem afirmar exclusão
  // física, pois a seção ou o caderno também podem não existir.
  // Limpa só a seleção correspondente ao ID afetado, sem depender
  // de a lista atualizar; seleção diferente é preservada.
  function clearNoteSelectionIfUnavailable(
    unavailableAnotacaoId: number | null,
  ): void {
    if (
      unavailableAnotacaoId !== null &&
      selectedAnotacaoIdRef.current === unavailableAnotacaoId
    ) {
      setSelectedAnotacaoId(null)
    }
  }

  async function handleConfirmDeleteNote(): Promise<void> {
    if (!deleteNoteTarget || effectiveSecaoId === null) return
    const target = deleteNoteTarget
    try {
      const outcome = await noteMutations.deleteAnotacao(
        effectiveSecaoId,
        target,
      )
      clearNoteSelectionIfDeleted(outcome.deletedAnotacaoId)
      anotacoes.retry()
      secoes.retry()
    } catch {
      // Incerteza ou erro definido: seleção preservada; o estado
      // da mutação apresenta o acompanhamento ou o erro.
    } finally {
      setDeleteNoteTarget(null)
      focusHeadingAfterModalClose()
    }
  }

  async function handleNoteReconcile(): Promise<void> {
    try {
      const outcome = await noteMutations.reconcile()
      if (outcome.resolved) {
        clearNoteSelectionIfDeleted(outcome.deletedAnotacaoId)
        clearNoteSelectionIfUnavailable(outcome.unavailableAnotacaoId)
        closeNoteFormAndRefresh(outcome.anotacaoId)
      }
    } catch {
      // Falha de consulta preserva a pendência e a seleção.
    }
  }

  async function handleConfirmNoteDecision(): Promise<void> {
    if (!pendingNoteDecision) return
    const decision = pendingNoteDecision
    let resolved = false
    try {
      const outcome = await (async () => {
        switch (decision) {
          case 'accept-match':
            return noteMutations.acceptPossibleMatch()
          case 'stop-tracking':
            return noteMutations.stopTrackingUncertainMutation()
          case 'keep-current':
            return noteMutations.keepCurrentAfterUncertainEdit()
          case 'reapply':
            return noteMutations.reapplyAfterUncertainEdit()
          case 'keep-note':
            return noteMutations.keepAfterUncertainDelete()
          case 'delete-again':
            return noteMutations.deleteAgainAfterUncertain()
        }
      })()
      resolved = outcome.resolved
      if (resolved) {
        clearNoteSelectionIfDeleted(outcome.deletedAnotacaoId)
        clearNoteSelectionIfUnavailable(outcome.unavailableAnotacaoId)
        closeNoteFormAndRefresh(outcome.anotacaoId)
      }
    } catch {
      // Decisão recusada ou falha de consulta preserva a pendência.
    } finally {
      setPendingNoteDecision(null)
      if (resolved) focusHeadingAfterModalClose()
    }
  }

  const mutationState = mutations.state
  const noteMutationState = noteMutations.state
  const decisionModal = pendingDecision ? decisionModals[pendingDecision] : null
  const noteDecisionModal = pendingNoteDecision
    ? noteDecisionModals[pendingNoteDecision]
    : null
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
            Gerencie as seções e as anotações em Markdown deste caderno.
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

      {(noteMutationState.status === 'success' ||
        noteMutationState.status === 'reconciled' ||
        noteMutationState.status === 'deleted') && (
        <p className="study-notebooks-success" role="status">
          {noteMutationState.message}
        </p>
      )}

      {noteMutationState.status === 'not-found' && (
        <StatusMessage
          title="Registro não encontrado"
          description={noteMutationState.message}
          onRetry={() => {
            anotacoes.retry()
            secoes.retry()
          }}
          compact
          variant="warning"
        />
      )}

      {noteMutationState.status === 'sync-failed' && (
        <StatusMessage
          title="Operação realizada, lista não atualizada"
          description={noteMutationState.message}
          onRetry={() => {
            anotacoes.retry()
            secoes.retry()
          }}
          compact
          variant="warning"
        />
      )}

      {noteMutationState.status === 'error' && noteFormMode === null && (
        <p className="form-error" role="alert">
          {noteMutationState.message}
        </p>
      )}

      {navigationWarning && (
        <p className="form-error" role="alert">
          {navigationWarning}
        </p>
      )}

      {noteMutationState.status === 'uncertain' &&
        noteMutationState.mode === 'delete' && (
          <div className="study-notebooks-uncertain" role="alert">
            <strong>Resultado da exclusão ainda não confirmado</strong>
            <p>
              Anotação: “{noteMutationState.titulo}”.{' '}
              {noteMutationState.message}
            </p>
            {noteMutationState.reconciliationError && (
              <p>{noteMutationState.reconciliationError}</p>
            )}
            {noteMutationState.current && (
              <p>
                <strong>Dados atuais do servidor:</strong> “
                {noteMutationState.current.titulo}”
              </p>
            )}
            <div className="study-notebooks-actions">
              <button
                className="button button-primary"
                type="button"
                disabled={noteMutations.isReconciling}
                onClick={() => void handleNoteReconcile()}
              >
                {noteMutations.isReconciling
                  ? 'Consultando...'
                  : 'Consultar antes de decidir'}
              </button>
              <button
                className="button button-secondary"
                type="button"
                disabled={
                  noteMutations.isReconciling || !noteMutationState.current
                }
                onClick={() => setPendingNoteDecision('keep-note')}
              >
                Manter anotação
              </button>
              <button
                className="button button-secondary"
                type="button"
                disabled={
                  noteMutations.isReconciling || !noteMutationState.current
                }
                onClick={() => setPendingNoteDecision('delete-again')}
              >
                Excluir novamente
              </button>
            </div>
          </div>
        )}

      {noteFormMode === 'create' && (
        <AnotacaoForm
          mode="create"
          mutationState={noteMutationState}
          isReconciling={noteMutations.isReconciling}
          onSubmit={handleNoteSubmit}
          onCancel={handleCancelNoteForm}
          onReconcile={handleNoteReconcile}
          onRequestDecision={setPendingNoteDecision}
          onDirtyChange={setNoteFormDirty}
        />
      )}

      {noteFormMode === 'edit' && editingAnotacao && (
        <AnotacaoForm
          key={`edit-note-${editingAnotacao.id}`}
          mode="edit"
          initialValue={editingAnotacao}
          mutationState={noteMutationState}
          isReconciling={noteMutations.isReconciling}
          onSubmit={handleNoteSubmit}
          onCancel={handleCancelNoteForm}
          onReconcile={handleNoteReconcile}
          onRequestDecision={setPendingNoteDecision}
          onDirtyChange={setNoteFormDirty}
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

          {/* A ação principal fica sempre visível: escondê-la sem
              seção selecionada fazia a entrega parecer inexistente.
              Sem seção, ela desabilita com a dica do que falta. */}
          <div className="study-notebooks-actions">
            <button
              className="button button-primary"
              type="button"
              onClick={startCreateNote}
              disabled={noteActionsDisabled}
              aria-describedby={
                effectiveSecaoId === null
                  ? 'study-notebooks-create-note-hint'
                  : undefined
              }
            >
              Cadastrar anotação
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={anotacoes.retry}
              disabled={
                effectiveSecaoId === null ||
                noteBusy ||
                (anotacoes.state.status === 'loading' &&
                  !anotacoes.state.data)
              }
            >
              Atualizar anotações
            </button>
          </div>

          {effectiveSecaoId === null && (
            <>
              <p
                className="study-notebooks-hint"
                id="study-notebooks-create-note-hint"
              >
                Selecione uma seção para cadastrar anotações.
              </p>
              <EmptyState
                title="Nenhuma seção selecionada"
                description="Clique no título de uma seção na coluna Seções para abrir suas anotações e cadastrar uma nova."
                icon="book"
              />
            </>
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
                description="Cadastre a primeira anotação desta seção em Markdown."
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
                        onClick={() => selectAnotacao(anotacao.id)}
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
              <AnotacaoMarkdown
                conteudoMarkdown={detalhe.state.data.conteudoMarkdown}
              />
              <div className="study-notebooks-actions">
                <button
                  className="button button-secondary"
                  type="button"
                  aria-label={`Editar anotação ${detalhe.state.data.titulo} (ID ${detalhe.state.data.id})`}
                  onClick={startEditNote}
                  disabled={
                    noteActionsDisabled ||
                    detalhe.state.status === 'error'
                  }
                >
                  Editar anotação
                </button>
                <button
                  className="button button-secondary"
                  type="button"
                  aria-label={`Excluir anotação ${detalhe.state.data.titulo} (ID ${detalhe.state.data.id})`}
                  onClick={() => setDeleteNoteTarget(detalhe.state.data)}
                  disabled={noteActionsDisabled}
                >
                  Excluir anotação
                </button>
              </div>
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
        open={deleteNoteTarget !== null}
        title="Excluir anotação"
        message={
          deleteNoteTarget
            ? `Excluir a anotação “${deleteNoteTarget.titulo}” (ID ${deleteNoteTarget.id}) e todo o seu conteúdo em Markdown? Esta ação é irreversível pela interface.`
            : ''
        }
        confirmLabel="Excluir anotação"
        confirmVariant="danger"
        busy={noteMutations.isSubmitting}
        onConfirm={() => void handleConfirmDeleteNote()}
        onCancel={() => setDeleteNoteTarget(null)}
      />

      <ConfirmActionModal
        open={discardNoteConfirm}
        title="Descartar alterações"
        message="Descartar as alterações não salvas desta anotação? O rascunho será perdido e nenhuma alteração será enviada ao servidor."
        confirmLabel="Descartar alterações"
        confirmVariant="danger"
        onConfirm={handleConfirmDiscardNote}
        onCancel={() => setDiscardNoteConfirm(false)}
      />

      <ConfirmActionModal
        open={noteDecisionModal !== null}
        title={noteDecisionModal?.title ?? ''}
        message={noteDecisionModal?.message ?? ''}
        confirmLabel={noteDecisionModal?.confirmLabel ?? ''}
        confirmVariant={noteDecisionModal?.confirmVariant ?? 'primary'}
        busy={noteMutations.isReconciling}
        onConfirm={() => void handleConfirmNoteDecision()}
        onCancel={() => setPendingNoteDecision(null)}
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
