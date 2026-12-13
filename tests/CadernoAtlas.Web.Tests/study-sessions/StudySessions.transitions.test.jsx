import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useStudySessionMutations } from '../../../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionMutations'
import { gate, findRequest, findRole, expectAlert, expectNoText, expectText, mockResolvedValue } from '../helpers/ui.js'
import {
  btn, clickBtn, card, clearUncertain, closeModal, confirmTransition, consultSessions, editTitle,
  detailsQueue, expectDisabled, expectEnabled, expectFoundText, expectPutRequests, expectStatus,
  expectStoredEmpty, expectTransitionRequests, formOf, generatePreview, label, listQueue,
  openDetails, openPlanning, openSessions,
  queryBtn, session, setup, setupAndOpen, setupAndOpenDetails, stored,
  DELETIONS_KEY, EDITS_KEY, TRANSITIONS_KEY,
} from './helpers.jsx'
const noActions = (modal) => {
  for (const name of ['Iniciar sessão', 'Concluir sessão', 'Cancelar sessão', 'Editar sessão']) {
    expect(queryBtn(name, modal)).not.toBeInTheDocument()
  }
}

describe('Sessões de estudo — Transições e edição', () => {
  it('inicia e conclui com duração real zero; final não transiciona nem edita', async () => {
    const planned = session({ titulo: 'Para iniciar' })
    const { fetchMock, user } = await setupAndOpen({ studySessions: [planned] }, planned.titulo)
    await clickBtn(user, /^Iniciar sessão /)
    await expectStatus('Em andamento')
    const modal = await openDetails(user, planned.titulo)
    await clickBtn(user, 'Concluir sessão', modal)
    await confirmTransition(user)
    await expectStatus('Concluída', modal)
    expectText('0 min', modal)
    noActions(modal)
    expectTransitionRequests(fetchMock, 2)
  })

  it('cancela planejada e em andamento somente após confirmação', async () => {
    const targets = [session({ titulo: 'Cancelável planejada' }),
      session({ id: 2, titulo: 'Cancelável ativa', situacao: 1 })]
    const { fetchMock, user } = await setupAndOpen({ studySessions: targets }, targets[0].titulo)
    for (const [index, target] of targets.entries()) {
      const modal = await openDetails(user, target.titulo)
      await clickBtn(user, 'Cancelar sessão', modal)
      await confirmTransition(user, 'Cancelar') // desistir não muta
      expectTransitionRequests(fetchMock, index)
      await clickBtn(user, 'Cancelar sessão', modal)
      await confirmTransition(user)
      await expectStatus('Cancelada', modal)
      noActions(modal)
      await closeModal(user, modal)
    }
  })

  it('erro definitivo 409 na transição não registra incerteza nem muda a situação', async () => {
    const target = session({ titulo: 'Com conflito' })
    const detail = 'Somente sessões planejadas podem ser iniciadas.'
    const { fetchMock, user } = await setupAndOpen({ studySessions: [target],
      studySessionTransitionResponses: { '1/iniciar': { status: 409, data: { detail } } } }, target.titulo)
    await clickBtn(user, /^Iniciar sessão /)
    await expectAlert(detail)
    expectStoredEmpty(TRANSITIONS_KEY)
    expectTransitionRequests(fetchMock)
  })

  // GET 200 divergente não prova a transição: incerteza permanece.
  it('falha de rede com reconciliação automática divergente mantém a incerteza, sem repetir o POST', async () => {
    const planned = session({ titulo: 'Incerta reconciliada' })
    const { fetchMock, user } = await setupAndOpen({ studySessions: [planned],
      studySessionTransitionNetworkFailures: { '1/iniciar': 1 },
      studySessionReconciliationDetails: { 1: planned } }, planned.titulo)
    await clickBtn(user, /^Iniciar sessão /)
    await waitFor(() => expect(stored(TRANSITIONS_KEY))
      .toEqual([expect.objectContaining({ sessionId: 1 })]))
    await expectStatus('Planejada')
    expectDisabled(undefined, /^Iniciar sessão /)
    expectTransitionRequests(fetchMock)
  })

  it('planejamento e transição se bloqueiam mutuamente, sem duplicar POST; transição invalida prévia', async () => {
    const [studySessionTransitionGate, releaseTransition] = gate()
    const [confirmationGate, releaseConfirmation] = gate()
    const planned = session({ titulo: 'Bloqueio mútuo' })
    const { fetchMock, user } = setup({ studySessions: [planned],
      studySessionTransitionGate, confirmationGate })
    await generatePreview(user)
    await openSessions(user, planned.titulo)
    const start = btn(/^Iniciar sessão /)
    await user.click(start); await user.click(start) // duplicidade com POST pendente
    expectTransitionRequests(fetchMock)
    await openPlanning(user)
    expectDisabled(undefined, 'Confirmar planejamento')
    releaseTransition()
    await expectFoundText(/Gere uma proposta com base nas demandas/)
    await generatePreview(user)
    await clickBtn(user, 'Confirmar planejamento')
    await waitFor(() => expect(fetchMock.getConfirmationPostRequests()).toBe(1))
    await openSessions(user, planned.titulo)
    await clickBtn(user, /^Concluir sessão /)
    await confirmTransition(user)
    await expectAlert(/operação de planejamento/)
    expectTransitionRequests(fetchMock)
    releaseConfirmation()
  })

  it('transição incerta bloqueia sessão e planejamento até reconciliar', async () => {
    const planned = session({ titulo: 'Incerta persistente' })
    const reconciled = { ...planned, situacao: 1, inicioRealEm: '2026-11-06T15:00:00Z' }
    let { fetchMock, user, modal } = await setupAndOpenDetails({ studySessions: [planned],
      studySessionTransitionNetworkFailures: { '1/iniciar': 1 },
      ...detailsQueue(planned, { status: 503, data: { detail: 'Falha temporária' } }, planned, reconciled) },
    planned.titulo)
    await clickBtn(user, 'Iniciar sessão', modal)
    await expectFoundText(/resultado da operação é incerto/, modal)
    expectDisabled(modal, 'Iniciar sessão', 'Cancelar sessão', 'Excluir sessão')
    await closeModal(user, modal)
    await openPlanning(user)
    await clickBtn(user, /Gerar pr/)
    expect(fetchMock.getPreviewRequests()).toBe(0)
    await openSessions(user, planned.titulo)
    modal = await openDetails(user, planned.titulo)
    await consultSessions(user, modal)
    await expectStatus('Em andamento', modal)
    expectTransitionRequests(fetchMock)
    await closeModal(user, modal)
    await openPlanning(user)
    await generatePreview(user) // planejamento liberado
  })

  // Seed pré-render: só a leitura na montagem bloqueia. GET 200 divergente libera (atual).
  it('recupera incerta persistida ao carregar, isola a sessão e GET 200 divergente libera', async () => {
    const planned = session({ titulo: 'Pendente ao carregar' })
    const other = session({ id: 2, titulo: 'Livre ao carregar' })
    const { fetchMock, user } = await setupAndOpen({ studySessions: [planned, other],
      ...detailsQueue(planned, planned) }, planned.titulo,
    () => sessionStorage.setItem(TRANSITIONS_KEY, JSON.stringify([
      { sessionId: 1, transition: 'iniciar', expectedStatus: 1, timestamp: Date.now() }])))
    expectDisabled(card(planned.titulo), /^Iniciar sessão /, /^Cancelar sessão /, /^Excluir sessão /)
    expectEnabled(card(other.titulo), /^Iniciar sessão /) // independência
    const modal = await openDetails(user, planned.titulo)
    await consultSessions(user, modal)
    await waitFor(() => expectStoredEmpty(TRANSITIONS_KEY))
    expectEnabled(modal, 'Iniciar sessão')
    expectTransitionRequests(fetchMock, 0)
  })

  it('edita planejada com payload exato; em andamento não edita nem exclui', async () => {
    const planned = session({ titulo: 'Editável' })
    const active = session({ id: 2, titulo: 'Ativa', situacao: 1 })
    let { fetchMock, user, modal } = await setupAndOpenDetails(
      { studySessions: [planned, active] }, planned.titulo)
    const form = await editTitle(user, modal, 'Atualizada')
    await clickBtn(user, 'Salvar alterações', form)
    await waitFor(() => expectPutRequests(fetchMock))
    const put = findRequest(fetchMock, 'PUT')
    expect(JSON.parse(put[1].body)).toEqual({ titulo: 'Atualizada', dataPlanejada: '2026-11-10',
      horaInicioPlanejada: '14:00:00', duracaoPlanejadaMinutos: 90, demandaAcademicaId: null,
      tarefaDemandaId: null, observacoes: 'Foco na membrana plasmática' })
    await closeModal(user, modal)
    modal = await openDetails(user, active.titulo)
    expect(queryBtn('Editar sessão', modal)).not.toBeInTheDocument()
    expect(queryBtn('Excluir sessão', modal)).not.toBeInTheDocument()
  })

  it('edição incerta (sem duplicar PUT) persiste payload e libera ao confirmar', async () => {
    const [studySessionUpdateGate, release] = gate()
    const planned = session({ titulo: 'Antes da edição' })
    const updated = { ...planned, titulo: 'Editada no servidor' }
    let { fetchMock, user, modal } = await setupAndOpenDetails({ studySessions: [planned],
      studySessionUpdateGate, studySessionUpdateNetworkFailures: 1,
      ...detailsQueue(planned, planned, updated) }, planned.titulo)
    let form = await editTitle(user, modal, updated.titulo)
    await clickBtn(user, 'Salvar alterações', form)
    await waitFor(() => expectPutRequests(fetchMock))
    expectDisabled(form, 'Salvando…')
    release()
    await expectFoundText(/resultado da operação é incerto/i, form)
    expect(stored(EDITS_KEY)[0]).toMatchObject({ sessionId: 1, request: { titulo: updated.titulo } })
    expectDisabled(form, 'Salvar alterações')
    expectDisabled(card(planned.titulo), /^Iniciar sessão /)
    await openPlanning(user)
    await openSessions(user, planned.titulo)
    modal = await openDetails(user, planned.titulo, 'Editar sessão de estudo')
    form = formOf(modal, 'Editar sessão de estudo')
    expect(label('Título', form)).toHaveValue(updated.titulo) // recuperação
    await consultSessions(user, form)
    expect(await findRole('button', 'Editar sessão', modal)).toBeInTheDocument()
    expectStoredEmpty(EDITS_KEY)
    expectPutRequests(fetchMock)
  })


  // MutationSyncError da transição (catch próprio): confirmada ≠ incerta, sem 2º POST.
  it('transição confirmada com sync falho informa a confirmação e atualiza sem repetir', async () => {
    const planned = session({ titulo: 'Sync da transição' })
    const { fetchMock, user, modal } = await setupAndOpenDetails({ studySessions: [planned],
      ...listQueue([planned], new TypeError('Failed to fetch'), [{ ...planned, situacao: 1 }]) }, planned.titulo)
    await clickBtn(user, 'Iniciar sessão', modal)
    await expectFoundText(/A transição foi confirmada, mas a lista não pôde ser atualizada/, modal)
    expectNoText(/resultado da operação é incerto/, modal)
    expectStoredEmpty(TRANSITIONS_KEY)
    expectDisabled(modal, 'Iniciar sessão')
    await clickBtn(user, 'Atualizar lista de sessões', modal)
    await expectStatus('Em andamento', modal)
    expectNoText(/A transição foi confirmada/, modal)
    expectTransitionRequests(fetchMock)
  })

  const editRequest = { titulo: 'Edição pendente', dataPlanejada: '2026-11-13', horaInicioPlanejada: '14:00',
    duracaoPlanejadaMinutos: 60, demandaAcademicaId: null, tarefaDemandaId: null, observacoes: null }
  const pending = {
    transicao: [TRANSITIONS_KEY, { sessionId: 1, transition: 'iniciar', expectedStatus: 1 }],
    exclusao: [DELETIONS_KEY, { sessionId: 1 }],
    edicao: [EDITS_KEY, { sessionId: 1, request: editRequest }],
  }
  it.each([['transicao', 'transitionSession', 'transição não reconciliada'],
    ['exclusao', 'deleteSession', 'exclusão não reconciliada'],
    ['edicao', 'updateSession', 'edição não reconciliada'],
    ['edicao', 'transitionSession', 'edição não reconciliada'],
    ['edicao', 'deleteSession', 'edição não reconciliada']])(
    'pendência de %s faz %s rejeitar sem adquirir lock nem mutar', async (kind, method, message) => {
      clearUncertain()
      const [key, record] = pending[kind]
      sessionStorage.setItem(key, JSON.stringify([{ ...record, timestamp: Date.now() }]))
      const ref = () => ({ current: false })
      const locks = { confirmationInProgressRef: ref(), studySessionMutationInProgressRef: ref(),
        dataMutationInProgressRef: ref(), setStudySessionMutationInProgress: vi.fn(), setDataMutationInProgress: vi.fn() }
      const { result } = renderHook(() => useStudySessionMutations({
        refresh: mockResolvedValue(undefined), invalidatePreview: vi.fn(), concurrencyLocks: locks }))
      const call = method === 'transitionSession' ? () => result.current.transitionSession(1, 'iniciar')
        : method === 'updateSession' ? () => result.current.updateSession(1, editRequest)
          : () => result.current.deleteSession(1)
      await expect(act(async () => { await call() })).rejects.toThrow(message)
      expect(locks.setStudySessionMutationInProgress).not.toHaveBeenCalled()
    })
})
