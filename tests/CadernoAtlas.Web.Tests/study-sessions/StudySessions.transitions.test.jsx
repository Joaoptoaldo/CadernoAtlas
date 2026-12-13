import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useStudySessionMutations } from '../../../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionMutations'
import { gate, findRequest, findRole, expectAlert, expectText, mockResolvedValue } from '../helpers/ui.js'
import {
  btn, card, clickBtn, clearUncertain, closeModal, confirmTransition, consultSessions, detailsQueue,
  editTitle, expectDisabled, expectFoundText, expectPutRequests, expectStatus, expectStoredEmpty,
  expectTransitionRequests, formOf, generatePreview, label, openDetails, openPlanning,
  openSessions, queryBtn, session, setup, setupAndOpen, setupAndOpenDetails, stored,
  EDITS_KEY, TRANSITIONS_KEY,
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
    await clickBtn(user, /^Iniciar sessão /); await expectStatus('Em andamento')
    const modal = await openDetails(user, planned.titulo)
    await clickBtn(user, 'Concluir sessão', modal); await confirmTransition(user)
    await expectStatus('Concluída', modal); expectText('0 min', modal); noActions(modal)
    expectTransitionRequests(fetchMock, 2)
  })
  it('cancela em andamento somente após confirmação', async () => {
    const target = session({ titulo: 'Cancelável ativa', situacao: 1 })
    const { fetchMock, user } = await setupAndOpen({ studySessions: [target] }, target.titulo)
    const modal = await openDetails(user, target.titulo); await clickBtn(user, 'Cancelar sessão', modal)
    await confirmTransition(user, 'Cancelar') // desistir não muta
    expectTransitionRequests(fetchMock, 0)
    await clickBtn(user, 'Cancelar sessão', modal); await confirmTransition(user)
    await expectStatus('Cancelada', modal); expectTransitionRequests(fetchMock)
  })
  it('409 definitivo não registra incerteza nem muda a situação', async () => {
    const target = session({ titulo: 'Com conflito' })
    const detail = 'Somente sessões planejadas podem ser iniciadas.'
    const { fetchMock, user } = await setupAndOpen({ studySessions: [target],
      studySessionTransitionResponses: { '1/iniciar': { status: 409, data: { detail } } } }, target.titulo)
    await clickBtn(user, /^Iniciar sessão /); await expectAlert(detail)
    expectStoredEmpty(TRANSITIONS_KEY); expectTransitionRequests(fetchMock)
  })
  it('transição pendente bloqueia confirmação sem duplicar POST e invalida prévia', async () => {
    const [studySessionTransitionGate, releaseTransition] = gate()
    const planned = session({ titulo: 'Bloqueio mútuo' })
    const { fetchMock, user } = setup({ studySessions: [planned], studySessionTransitionGate })
    await generatePreview(user); await openSessions(user, planned.titulo)
    const start = btn(/^Iniciar sessão /)
    await user.click(start); await user.click(start) // duplicidade com POST pendente
    expectTransitionRequests(fetchMock); await openPlanning(user); expectDisabled(undefined, 'Confirmar planejamento')
    releaseTransition(); await expectFoundText(/Gere uma proposta com base nas demandas/)
  })
  it('incerta bloqueia sessão e planejamento até reconciliar', async () => {
    const planned = session({ titulo: 'Incerta persistente' })
    const reconciled = { ...planned, situacao: 1, inicioRealEm: '2026-11-06T15:00:00Z' }
    let { fetchMock, user, modal } = await setupAndOpenDetails({ studySessions: [planned],
      studySessionTransitionNetworkFailures: { '1/iniciar': 1 },
      ...detailsQueue(planned, { status: 503, data: { detail: 'Falha temporária' } }, planned, reconciled) },
    planned.titulo); await clickBtn(user, 'Iniciar sessão', modal)
    await expectFoundText(/resultado da operação é incerto/, modal)
    expectDisabled(modal, 'Iniciar sessão', 'Cancelar sessão', 'Excluir sessão')
    await closeModal(user, modal); await openPlanning(user); await clickBtn(user, /Gerar pr/)
    expect(fetchMock.getPreviewRequests()).toBe(0)
    await openSessions(user, planned.titulo); modal = await openDetails(user, planned.titulo)
    await consultSessions(user, modal); await expectStatus('Em andamento', modal); expectTransitionRequests(fetchMock)
    await closeModal(user, modal); await openPlanning(user); await generatePreview(user) // liberado
  })
  // Seed pré-render: só a leitura na montagem bloqueia. GET 200 divergente libera (atual).
  it('recupera incerta persistida, isola a sessão e GET divergente libera', async () => {
    const planned = session({ titulo: 'Pendente ao carregar' })
    const other = session({ id: 2, titulo: 'Livre ao carregar' })
    const { fetchMock, user } = await setupAndOpen({ studySessions: [planned, other],
      ...detailsQueue(planned, planned) }, planned.titulo,
    () => sessionStorage.setItem(TRANSITIONS_KEY, JSON.stringify([
      { sessionId: 1, transition: 'iniciar', expectedStatus: 1, timestamp: Date.now() }])))
    expectDisabled(card(planned.titulo), /^Iniciar sessão /, /^Cancelar sessão /, /^Excluir sessão /)
    expect(btn(/^Iniciar sessão /, card(other.titulo))).toBeEnabled() // independência
    const modal = await openDetails(user, planned.titulo); await consultSessions(user, modal)
    await waitFor(() => expectStoredEmpty(TRANSITIONS_KEY)); expect(btn('Iniciar sessão', modal)).toBeEnabled()
    expectTransitionRequests(fetchMock, 0)
  })
  it('edita planejada com payload exato', async () => {
    const planned = session({ titulo: 'Editável' })
    const { fetchMock, user, modal } = await setupAndOpenDetails({ studySessions: [planned] }, planned.titulo)
    const form = await editTitle(user, modal, 'Atualizada'); await clickBtn(user, 'Salvar alterações', form)
    await waitFor(() => expectPutRequests(fetchMock))
    expect(JSON.parse(findRequest(fetchMock, 'PUT')[1].body)).toEqual({ titulo: 'Atualizada',
      dataPlanejada: '2026-11-10', horaInicioPlanejada: '14:00:00', duracaoPlanejadaMinutos: 90,
      demandaAcademicaId: null, tarefaDemandaId: null, observacoes: 'Foco na membrana plasmática' })
  })
  it('edição incerta persiste payload e libera ao confirmar, sem duplicar PUT', async () => {
    const planned = session({ titulo: 'Antes da edição' })
    const updated = { ...planned, titulo: 'Editada no servidor' }
    let { fetchMock, user, modal } = await setupAndOpenDetails({ studySessions: [planned],
      studySessionUpdateNetworkFailures: 1, ...detailsQueue(planned, planned, updated) }, planned.titulo)
    let form = await editTitle(user, modal, updated.titulo); await clickBtn(user, 'Salvar alterações', form)
    await expectFoundText(/resultado da operação é incerto/i, form)
    expect(stored(EDITS_KEY)[0]).toMatchObject({ sessionId: 1, request: { titulo: updated.titulo } })
    expectDisabled(form, 'Salvar alterações'); expectDisabled(card(planned.titulo), /^Iniciar sessão /)
    await openPlanning(user); await openSessions(user, planned.titulo)
    modal = await openDetails(user, planned.titulo, 'Editar sessão de estudo')
    form = formOf(modal, 'Editar sessão de estudo')
    expect(label('Título', form)).toHaveValue(updated.titulo) // recuperação
    await consultSessions(user, form); expect(await findRole('button', 'Editar sessão', modal)).toBeInTheDocument()
    expectStoredEmpty(EDITS_KEY); expectPutRequests(fetchMock)
  })
  const editRequest = { titulo: 'Edição pendente', dataPlanejada: '2026-11-13', horaInicioPlanejada: '14:00',
    duracaoPlanejadaMinutos: 60, demandaAcademicaId: null, tarefaDemandaId: null, observacoes: null }
  const pending = {
    transicao: [TRANSITIONS_KEY, { sessionId: 1, transition: 'iniciar', expectedStatus: 1 }],
    edicao: [EDITS_KEY, { sessionId: 1, request: editRequest }],
  }
  it.each([['transicao', 'transitionSession', 'transição não reconciliada'],
    ['edicao', 'updateSession', 'edição não reconciliada'],
    ['edicao', 'transitionSession', 'edição não reconciliada']])(
    'pendência de %s faz %s rejeitar sem adquirir lock nem mutar', async (kind, method, message) => {
      clearUncertain()
      const [key, record] = pending[kind]
      sessionStorage.setItem(key, JSON.stringify([{ ...record, timestamp: Date.now() }]))
      const ref = () => ({ current: false })
      const locks = { confirmationInProgressRef: ref(), studySessionMutationInProgressRef: ref(), dataMutationInProgressRef: ref(),
        setStudySessionMutationInProgress: vi.fn(), setDataMutationInProgress: vi.fn() }
      const { result } = renderHook(() => useStudySessionMutations({
        refresh: mockResolvedValue(undefined), invalidatePreview: vi.fn(), concurrencyLocks: locks }))
      const call = () => result.current[method](1, method === 'transitionSession' ? 'iniciar' : editRequest)
      await expect(act(async () => { await call() })).rejects.toThrow(message)
      expect(locks.setStudySessionMutationInProgress).not.toHaveBeenCalled()
    })
})
