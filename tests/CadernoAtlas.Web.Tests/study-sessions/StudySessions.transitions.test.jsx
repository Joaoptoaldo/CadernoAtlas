import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import {
  btn, card, closeModal, confirm, editTitle, openDetails, openSessions, queryBtn, session, setup, status, stored,
} from './helpers.jsx'

const TRANSITIONS_KEY = 'cadernoatlas:uncertain-session-transitions'
const EDITS_KEY = 'cadernoatlas:uncertain-session-edits'

describe('Sessões de estudo — Transições e edição', () => {
  it('inicia sessão planejada e conclui preservando duração real zero', async () => {
    const planned = session({ titulo: 'Para iniciar' })
    const { fetchMock, user } = setup({ studySessions: [planned] })
    await openSessions(user, planned.titulo)
    await user.click(btn('Iniciar'))
    expect(await screen.findByText('Em andamento', { selector: '.study-session-status' })).toBeInTheDocument()
    expect(queryBtn('Iniciar')).not.toBeInTheDocument()

    const modal = await openDetails(user, planned.titulo)
    await user.click(btn('Concluir sessão', modal))
    await confirm(user, /Confirmar transição/i)
    expect(await within(modal).findByText('Concluída', { selector: '.study-session-status' })).toBeInTheDocument()
    expect(within(modal).getByText('0 min')).toBeInTheDocument()
    expect(queryBtn('Concluir sessão', modal)).not.toBeInTheDocument()
    expect(fetchMock.getStudySessionTransitionRequests()).toBe(2)
  })

  it.each([0, 1])('cancela sessão na situação %i somente após confirmação', async (situacao) => {
    const target = session({ titulo: `Cancelável ${situacao}`, situacao })
    const { fetchMock, user } = setup({ studySessions: [target] })
    await openSessions(user, target.titulo)
    const modal = await openDetails(user, target.titulo)
    await user.click(btn('Cancelar sessão', modal))
    await confirm(user, /Confirmar transição/i, 'Cancelar')
    expect(fetchMock.getStudySessionTransitionRequests()).toBe(0)
    await user.click(btn('Cancelar sessão', modal))
    await confirm(user, /Confirmar transição/i)
    expect(await within(modal).findByText('Cancelada', { selector: '.study-session-status' })).toBeInTheDocument()
    expect(fetchMock.getStudySessionTransitionRequests()).toBe(1)
  })

  it.each([2, 3])('situação final %i não oferece transições nem edição', async (situacao) => {
    const target = session({ id: situacao, titulo: `Final ${situacao}`, situacao })
    const { user } = setup({ studySessions: [target] })
    await openSessions(user, target.titulo)
    const modal = await openDetails(user, target.titulo)
    for (const name of ['Iniciar sessão', 'Concluir sessão', 'Cancelar sessão', 'Editar sessão']) {
      expect(queryBtn(name, modal)).not.toBeInTheDocument()
    }
  })

  it.each([ [404, 'Sessão não encontrada.'], [409, 'Somente sessões planejadas podem ser iniciadas.'],
  ])('erro definitivo %i na transição não registra incerteza nem muda a situação', async (code, detail) => {
    const target = session({ titulo: 'Com conflito' })
    const { fetchMock, user } = setup({ studySessions: [target],
      studySessionTransitionResponses: { '1/iniciar': { status: code, data: { detail } } }, })
    await openSessions(user, target.titulo)
    await user.click(btn('Iniciar'))
    expect(await screen.findByRole('alert')).toHaveTextContent(detail)
    expect(status('Planejada')).toBeInTheDocument()
    expect(queryBtn('Consultar sessões antes de tentar novamente')).not.toBeInTheDocument()
    expect(stored(TRANSITIONS_KEY)).toEqual([])
    expect(fetchMock.getStudySessionTransitionRequests()).toBe(1)
  })

  it.each([ ['confirma o estado esperado e libera', 1, []],
    ['retorna estado divergente e mantém a incerteza', 0, [expect.objectContaining({ sessionId: 1 })]],
  ])('falha de rede com reconciliação automática que %s, sem repetir o POST', async (_label, situacao, pending) => {
    const planned = session({ titulo: 'Incerta reconciliada' })
    const { fetchMock, user } = setup({ studySessions: [planned],
      studySessionTransitionNetworkFailures: { '1/iniciar': 1 },
      studySessionReconciliationDetails: { 1: { ...planned, situacao } }, })
    await openSessions(user, planned.titulo)
    await user.click(btn('Iniciar'))
    await waitFor(() => expect(stored(TRANSITIONS_KEY)).toEqual(pending))
    expect(status(situacao === 1 ? 'Em andamento' : 'Planejada')).toBeInTheDocument()
    if (situacao === 0) expect(btn('Iniciar')).toBeDisabled()
    expect(fetchMock.getStudySessionTransitionRequests()).toBe(1)
  })

  it('impede submissão duplicada enquanto a transição está pendente', async () => {
    let release
    const gate = new Promise((resolve) => { release = resolve })
    const planned = session({ titulo: 'Sem duplicação' })
    const { fetchMock, user } = setup({ studySessions: [planned], studySessionTransitionGate: gate })
    await openSessions(user, planned.titulo)
    const start = btn('Iniciar')
    await user.click(start)
    await user.click(start)
    expect(fetchMock.getStudySessionTransitionRequests()).toBe(1)
    release()
    expect(await screen.findByText('Em andamento', { selector: '.study-session-status' })).toBeInTheDocument()
  })

  it('planejamento e transição se bloqueiam mutuamente e transição confirmada invalida a prévia', async () => {
    let releaseTransition
    let releaseConfirmation
    const planned = session({ titulo: 'Bloqueio mútuo' })
    const { fetchMock, user } = setup({ studySessions: [planned],
      studySessionTransitionGate: new Promise((resolve) => { releaseTransition = resolve }),
      confirmationGate: new Promise((resolve) => { releaseConfirmation = resolve }), })
    await user.click(btn(/Gerar pr/))
    await screen.findByText('Revisar anatomia')
    await openSessions(user, planned.titulo)
    await user.click(btn('Iniciar'))
    await user.click(btn('Planejamento semanal'))
    expect(btn('Confirmar planejamento')).toBeDisabled()
    expect(fetchMock.getConfirmationPostRequests()).toBe(0)
    releaseTransition()
    expect(await screen.findByText(/Gere uma proposta com base nas demandas/)).toBeInTheDocument()

    await user.click(btn(/Gerar pr/))
    await screen.findByText('Revisar anatomia')
    await user.click(btn('Confirmar planejamento'))
    await waitFor(() => expect(fetchMock.getConfirmationPostRequests()).toBe(1))
    await openSessions(user, planned.titulo)
    await user.click(btn('Concluir'))
    await confirm(user, /Confirmar transição/i)
    expect(await screen.findByRole('alert')).toHaveTextContent(/operação de planejamento/)
    expect(fetchMock.getStudySessionTransitionRequests()).toBe(1)
    releaseConfirmation()
    expect(await screen.findByText('Planejamento confirmado')).toBeInTheDocument()
  })

  it('transição confirmada com falha ao atualizar a lista preserva MutationSyncError', async () => {
    const planned = session({ titulo: 'Sync da transição' })
    const { fetchMock, user } = setup({ studySessions: [planned], studySessionReconcileFailures: 1 })
    await openSessions(user, planned.titulo)
    const modal = await openDetails(user, planned.titulo)
    await user.click(btn('Iniciar sessão', modal))
    expect(await screen.findByText(/A transição foi confirmada, mas a lista não pôde ser atualizada/)).toBeInTheDocument()
    expect(btn('Tentar novamente')).toBeInTheDocument()
    expect(fetchMock.getStudySessionTransitionRequests()).toBe(1)
  })

  it('transição incerta persiste, bloqueia sessão e planejamento até reconciliação explícita', async () => {
    const planned = session({ titulo: 'Incerta persistente' })
    const reconciled = { ...planned, situacao: 1, inicioRealEm: '2026-11-06T15:00:00Z' }
    const { fetchMock, user } = setup({ studySessions: [planned],
      studySessionTransitionNetworkFailures: { '1/iniciar': 1 }, studySessionDetailsQueues: {
        1: [planned, { status: 503, data: { detail: 'Falha temporária' } }, planned, reconciled], }, })
    await user.click(btn(/Gerar pr/))
    await screen.findByText('Revisar anatomia')
    await openSessions(user, planned.titulo)
    let modal = await openDetails(user, planned.titulo)
    await user.click(btn('Iniciar sessão', modal))
    expect(await within(modal).findByText(/resultado da operação é incerto/)).toBeInTheDocument()
    for (const name of ['Iniciar sessão', 'Cancelar sessão', 'Excluir sessão']) {
      expect(btn(name, modal)).toBeDisabled()
    }
    expect(fetchMock.getStudySessionTransitionRequests()).toBe(1)

    await closeModal(user, modal)
    for (const name of ['Iniciar', 'Cancelar', 'Excluir']) expect(btn(name, card(planned.titulo))).toBeDisabled()
    await user.click(btn('Planejamento semanal'))
    const previews = fetchMock.getPreviewRequests()
    await user.click(btn(/Gerar pr/))
    expect(fetchMock.getPreviewRequests()).toBe(previews)
    expect(fetchMock.getConfirmationPostRequests()).toBe(0)

    await openSessions(user, planned.titulo)
    modal = await openDetails(user, planned.titulo)
    expect(within(modal).getByText(/resultado da operação é incerto/)).toBeInTheDocument()
    await user.click(btn('Consultar sessões antes de tentar novamente', modal))
    expect(await within(modal).findByText('Em andamento', { selector: '.study-session-status' })).toBeInTheDocument()
    expect(within(modal).queryByText(/resultado da operação é incerto/)).not.toBeInTheDocument()
    expect(btn('Concluir sessão', modal)).toBeEnabled()
    expect(fetchMock.getStudySessionTransitionRequests()).toBe(1)

    await closeModal(user, modal)
    await user.click(btn('Planejamento semanal'))
    await user.click(btn(/Gerar pr/))
    await screen.findByText('Revisar anatomia')
    await user.click(btn('Confirmar planejamento'))
    expect(await screen.findByText('Planejamento confirmado')).toBeInTheDocument()
    expect(fetchMock.getConfirmationPostRequests()).toBe(1)
    expect(fetchMock.getStudySessionTransitionRequests()).toBe(1)
  })

  // Semeia o sessionStorage antes do render (sem gerar incerteza na sessão): só a
  // leitura na montagem pode produzir os bloqueios. Fixa o comportamento atual da
  // consulta explícita: falha mantém a pendência; qualquer GET 200 libera, mesmo
  // divergente do estado esperado (aqui, ainda Planejada após iniciar incerto).
  it('recupera transição incerta persistida ao carregar; consulta que falha mantém e GET 200 divergente libera', async () => {
    const planned = session({ titulo: 'Pendente ao carregar' })
    const other = session({ id: 2, titulo: 'Livre ao carregar' })
    const { fetchMock, user } = setup({ studySessions: [planned, other],
      studySessionDetailsQueues: { 1: [planned, { status: 503, data: { detail: 'Falha temporária' } }, planned] },
    }, () => sessionStorage.setItem(TRANSITIONS_KEY, JSON.stringify([
      { sessionId: 1, transition: 'iniciar', expectedStatus: 1, timestamp: Date.now() },
    ])))
    await user.click(btn(/Gerar pr/))
    expect(fetchMock.getPreviewRequests()).toBe(0)
    expect(fetchMock.getConfirmationPostRequests()).toBe(0)
    expect(screen.queryByText('Revisar anatomia')).not.toBeInTheDocument()

    await openSessions(user, planned.titulo)
    for (const name of ['Iniciar', 'Cancelar', 'Excluir']) {
      expect(btn(name, card(planned.titulo))).toBeDisabled()
      expect(btn(name, card(other.titulo))).toBeEnabled()
    }
    const modal = await openDetails(user, planned.titulo)
    expect(within(modal).getByText(/resultado da operação é incerto/)).toBeInTheDocument()
    for (const name of ['Iniciar sessão', 'Cancelar sessão', 'Excluir sessão']) {
      expect(btn(name, modal)).toBeDisabled()
    }
    expect(fetchMock.getStudySessionTransitionRequests()).toBe(0)

    await user.click(btn('Consultar sessões antes de tentar novamente', modal))
    expect(await within(modal).findByText(/Falha temporária/)).toBeInTheDocument()
    await waitFor(() => expect(btn('Consultar sessões antes de tentar novamente', modal)).toBeEnabled())
    expect(within(modal).getByText(/resultado da operação é incerto/)).toBeInTheDocument()
    expect(btn('Iniciar sessão', modal)).toBeDisabled()
    expect(stored(TRANSITIONS_KEY)).toHaveLength(1)

    await user.click(btn('Consultar sessões antes de tentar novamente', modal))
    await waitFor(() => expect(stored(TRANSITIONS_KEY)).toEqual([]))
    expect(within(modal).queryByText(/resultado da operação é incerto/)).not.toBeInTheDocument()
    expect(within(modal).getByText('Planejada', { selector: '.study-session-status' })).toBeInTheDocument()
    expect(btn('Iniciar sessão', modal)).toBeEnabled()
    expect(fetchMock.getStudySessionTransitionRequests()).toBe(0)
  })

  it('edita sessão planejada com payload completo e não oferece edição em andamento', async () => {
    const planned = session({ titulo: 'Editável' })
    const active = session({ id: 2, titulo: 'Ativa', situacao: 1 })
    const { fetchMock, user } = setup({ studySessions: [planned, active] })
    await openSessions(user, planned.titulo)
    let modal = await openDetails(user, planned.titulo)
    const form = await editTitle(user, modal, 'Atualizada')
    await user.click(btn('Salvar alterações', form))
    await waitFor(() => expect(fetchMock.getStudySessionPutRequests()).toBe(1))
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
    expect(JSON.parse(put[1].body)).toMatchObject({ titulo: 'Atualizada', demandaAcademicaId: null })
    expect(await within(modal).findByRole('button', { name: 'Editar sessão' })).toBeInTheDocument()
    await closeModal(user, modal)

    modal = await openDetails(user, active.titulo)
    expect(queryBtn('Editar sessão', modal)).not.toBeInTheDocument()
    expect(within(modal).getByText(/não podem ser editadas/)).toBeInTheDocument()
  })

  it('edição incerta persiste payload, isola a sessão e só libera com consulta que confirma', async () => {
    const planned = session({ titulo: 'Antes da edição' })
    const other = session({ id: 2, titulo: 'Independente' })
    const updated = { ...planned, titulo: 'Editada no servidor' }
    const { fetchMock, user } = setup({ studySessions: [planned, other], studySessionUpdateNetworkFailures: 1,
      studySessionDetailsQueues: { 1: [planned, planned, { error: new TypeError('Failed to fetch') }, planned, updated] },
    })
    await openSessions(user, planned.titulo)
    let modal = await openDetails(user, planned.titulo)
    let form = await editTitle(user, modal, updated.titulo)
    await user.click(btn('Salvar alterações', form))
    expect(await within(form).findByText(/resultado da operação é incerto/i)).toBeInTheDocument()
    expect(stored(EDITS_KEY)).toHaveLength(1)
    expect(stored(EDITS_KEY)[0]).toMatchObject({ sessionId: 1, request: { titulo: updated.titulo } })
    expect(btn('Salvar alterações', form)).toBeDisabled()
    for (const name of ['Iniciar', 'Cancelar', 'Excluir']) {
      expect(btn(name, card(planned.titulo))).toBeDisabled()
      expect(btn(name, card(other.titulo))).toBeEnabled()
    }
    await user.click(btn('Planejamento semanal'))
    await openSessions(user, planned.titulo)
    modal = await openDetails(user, planned.titulo, 'Editar sessão de estudo')
    form = within(modal).getByRole('heading', { name: 'Editar sessão de estudo' }).closest('form')
    expect(within(form).getByLabelText('Título')).toHaveValue(updated.titulo)
    expect(btn('Salvar alterações', form)).toBeDisabled()

    await user.click(btn('Consultar sessões antes de tentar novamente', form))
    expect(await within(form).findByText(/Não foi possível consultar as sessões/i)).toBeInTheDocument()
    expect(stored(EDITS_KEY)).toHaveLength(1)
    await user.click(btn('Consultar sessões antes de tentar novamente', form))
    expect(await within(form).findByText(/dados atuais são diferentes dos enviados/i)).toBeInTheDocument()
    expect(within(form).getByLabelText('Título')).toHaveValue(updated.titulo)
    expect(stored(EDITS_KEY)).toHaveLength(1)

    await user.click(btn('Consultar sessões antes de tentar novamente', form))
    expect(await within(modal).findByRole('button', { name: 'Editar sessão' })).toBeInTheDocument()
    expect(within(modal).getByRole('heading', { name: updated.titulo })).toBeInTheDocument()
    expect(stored(EDITS_KEY)).toEqual([])
    expect(fetchMock.getStudySessionPutRequests()).toBe(1)
  })

  it('não permite segunda edição enquanto o PUT está pendente', async () => {
    let release
    const gate = new Promise((resolve) => { release = resolve })
    const planned = session({ titulo: 'PUT pendente' })
    const { fetchMock, user } = setup({
      studySessions: [planned], studySessionUpdateGate: gate, studySessionUpdateNetworkFailures: 1, })
    await openSessions(user, planned.titulo)
    const modal = await openDetails(user, planned.titulo)
    const form = await editTitle(user, modal, 'Primeira edição')
    await user.click(btn('Salvar alterações', form))
    await waitFor(() => expect(fetchMock.getStudySessionPutRequests()).toBe(1))
    expect(btn('Salvando…', form)).toBeDisabled()
    release()
    expect(await within(form).findByText(/resultado da operação é incerto/i)).toBeInTheDocument()
    expect(fetchMock.getStudySessionPutRequests()).toBe(1)
  })
})
