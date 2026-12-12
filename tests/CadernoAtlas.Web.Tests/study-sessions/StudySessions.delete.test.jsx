import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { btn, card, closeModal, confirm, openDetails, openSessions, queryBtn, session, setup, stored } from './helpers.jsx'

async function deleteFromCard(user, scope) {
  await user.click(btn('Excluir', scope))
  await confirm(user, /Excluir sessão de estudo/i, 'Excluir')
}

describe('Sessões de estudo — Exclusão', () => {
  it('só exclui após confirmação (204) e remove da lista', async () => {
    const target = session({ titulo: 'Para excluir' })
    const { fetchMock, user } = setup({ studySessions: [target] })
    await openSessions(user, target.titulo)
    await user.click(btn('Excluir'))
    await confirm(user, /Excluir sessão de estudo/i, 'Cancelar')
    expect(fetchMock.getStudySessionDeleteRequests()).toBe(0)
    expect(screen.getByText(target.titulo)).toBeInTheDocument()
    await deleteFromCard(user)
    expect(await screen.findByText('Nenhuma sessão de estudo encontrada')).toBeInTheDocument()
    expect(fetchMock.getStudySessionDeleteRequests()).toBe(1)
  })

  it.each([ [204, /A exclusão foi confirmada, mas a lista não pôde ser atualizada/],
    [404, /A sessão foi excluída, mas a lista não pôde ser atualizada/],
  ])('exclusão %i com falha de sincronização bloqueia o card até atualizar, sem segundo DELETE', async (code, message) => {
    const target = session({ titulo: `Sync ${code}` })
    const { fetchMock, user } = setup({ studySessions: [target],
      studySessionDeleteResponse: { status: code, data: code === 204 ? null : { detail: 'Não encontrada.' } },
      studySessionListQueues: {
        '/api/sessoes-estudo': [{ data: [target] }, { error: new TypeError('Failed to fetch') }, { data: [] }], }, })
    await openSessions(user, target.titulo)
    await deleteFromCard(user)
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(queryBtn('Excluir')).not.toBeInTheDocument()
    expect(btn('Iniciar')).toBeDisabled()
    expect(btn('Cancelar')).toBeDisabled()
    await user.click(btn('Atualizar lista de sessões'))
    expect(await screen.findByText('Nenhuma sessão de estudo encontrada')).toBeInTheDocument()
    expect(fetchMock.getStudySessionDeleteRequests()).toBe(1)
  })

  it('DELETE 404 direto no card reconcilia a lista com sucesso, sem sync fail nem incerteza', async () => {
    const target = session({ titulo: 'Já excluída' })
    const { fetchMock, user } = setup({ studySessions: [target],
      studySessionDeleteResponse: { status: 404, data: { detail: 'Sessão de estudo não encontrada.' } },
      studySessionListQueues: { '/api/sessoes-estudo': [{ data: [target] }, { data: [] }] }, })
    await openSessions(user, target.titulo)
    await deleteFromCard(user)
    expect(await screen.findByText('Nenhuma sessão de estudo encontrada')).toBeInTheDocument()
    expect(screen.queryByText(target.titulo)).not.toBeInTheDocument()
    expect(screen.queryByText(/lista não pôde ser atualizada/)).not.toBeInTheDocument()
    expect(queryBtn('Atualizar lista de sessões')).not.toBeInTheDocument()
    expect(stored('cadernoatlas:uncertain-session-deletions')).toEqual([])
    expect(fetchMock.getStudySessionDeleteRequests()).toBe(1)
  })

  it('falha de sincronização no modal mantém o detalhe aberto até atualizar a lista', async () => {
    const target = session({ titulo: 'Modal sync' })
    const { fetchMock, user } = setup({ studySessions: [target],
      studySessionDeleteResponse: { status: 204, data: null },
      studySessionDetailsQueues: { 1: [target, { status: 404, data: { detail: 'Não encontrada.' } }] },
      studySessionListQueues: {
        '/api/sessoes-estudo': [{ data: [target] }, { error: new TypeError('Failed to fetch') }, { data: [] }], }, })
    await openSessions(user, target.titulo)
    const modal = await openDetails(user, target.titulo)
    await user.click(btn('Excluir sessão', modal))
    await confirm(user, /Excluir sessão de estudo/i, 'Excluir')
    expect((await screen.findAllByText(/A exclusão foi confirmada, mas a lista não pôde ser atualizada/)).length).toBeGreaterThan(0)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.click(btn('Atualizar lista de sessões'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(fetchMock.getStudySessionDeleteRequests()).toBe(1)
  })

  it('exclusão incerta bloqueia card e modal, persiste ao reabrir e consulta 200 libera com estado atual', async () => {
    const target = session({ titulo: 'Exclusão incerta' })
    const current = { ...target, situacao: 1 }
    const { fetchMock, user } = setup({ studySessions: [target], studySessionDeleteNetworkFailures: 1,
      studySessionDetailsQueues: { 1: [target, target, { error: new TypeError('Failed to fetch') }, current] },
      studySessionListQueues: { '/api/sessoes-estudo': [{ data: [target] }, { data: [current] }] }, })
    await openSessions(user, target.titulo)
    let modal = await openDetails(user, target.titulo)
    await user.click(btn('Excluir sessão', modal))
    await confirm(user, /Excluir sessão de estudo/i, 'Excluir')
    expect(await screen.findByText(/resultado da exclusão é incerto/)).toBeInTheDocument()
    for (const name of ['Excluir sessão', 'Iniciar sessão', 'Cancelar sessão']) {
      expect(btn(name, modal)).toBeDisabled()
    }
    await closeModal(user, modal)
    for (const name of ['Excluir', 'Iniciar', 'Cancelar']) expect(btn(name, card(target.titulo))).toBeDisabled()

    modal = await openDetails(user, target.titulo)
    expect(within(modal).getByText(/resultado da exclusão é incerto/)).toBeInTheDocument()
    await user.click(btn('Consultar sessão antes de tentar novamente', modal))
    await waitFor(() => expect(btn('Consultar sessão antes de tentar novamente', modal)).toBeEnabled())
    expect(within(modal).getByText(/resultado da exclusão é incerto/)).toBeInTheDocument()
    expect(btn('Excluir sessão', modal)).toBeDisabled()

    await user.click(btn('Consultar sessão antes de tentar novamente', modal))
    expect(await within(modal).findByText('Em andamento', { selector: '.study-session-status' })).toBeInTheDocument()
    expect(within(modal).queryByText(/resultado da exclusão é incerto/)).not.toBeInTheDocument()
    expect(within(modal).queryByText(/exclusão foi confirmada/)).not.toBeInTheDocument()
    expect(queryBtn('Excluir sessão', modal)).not.toBeInTheDocument()
    expect(btn('Concluir sessão', modal)).toBeEnabled()
    expect(fetchMock.getStudySessionDeleteRequests()).toBe(1)
  })

  it('falha real de rede não confirma exclusão; consulta 404 confirma e fecha o modal', async () => {
    const target = session({ titulo: 'Rede real' })
    const { fetchMock, user } = setup({ studySessions: [target],
      studySessionDeleteResponses: { 1: { error: new Error('Network error') } },
      studySessionDetailsQueues: { 1: [target, { status: 404, data: { detail: 'Não encontrada.' } }] },
      studySessionListQueues: { '/api/sessoes-estudo': [{ data: [target] }, { data: [] }] }, })
    await openSessions(user, target.titulo)
    const modal = await openDetails(user, target.titulo)
    await user.click(btn('Excluir sessão', modal))
    await confirm(user, /Excluir sessão de estudo/i, 'Excluir')
    expect(await screen.findByText(/resultado da exclusão é incerto/i)).toBeInTheDocument()
    expect(screen.queryByText(/A exclusão foi confirmada/)).not.toBeInTheDocument()
    expect(btn('Iniciar sessão', modal)).toBeDisabled()
    await user.click(btn('Consultar sessão antes de tentar novamente', modal))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText('Nenhuma sessão de estudo encontrada')).toBeInTheDocument()
    expect(fetchMock.getStudySessionDeleteRequests()).toBe(1)
  })

  it('falha de sincronização de uma sessão não bloqueia excluir outra', async () => {
    const first = session({ id: 1, titulo: 'Primeira sync' })
    const second = session({ id: 2, titulo: 'Segunda livre' })
    const active = session({ id: 3, titulo: 'Ativa sem exclusão', situacao: 1 })
    const { fetchMock, user } = setup({ studySessions: [first, second, active], studySessionListQueues: {
        '/api/sessoes-estudo': [
          { data: [first, second, active] }, { error: new TypeError('Failed to fetch') }, { data: [first, active] },
        ], }, })
    await openSessions(user, first.titulo)
    expect(queryBtn('Excluir', card(active.titulo))).not.toBeInTheDocument()
    await deleteFromCard(user, card(first.titulo))
    expect(await within(card(first.titulo)).findByText(/A exclusão foi confirmada/)).toBeInTheDocument()
    expect(within(card(second.titulo)).queryByText(/A exclusão foi confirmada/)).not.toBeInTheDocument()
    expect(btn('Excluir', card(second.titulo))).toBeEnabled()
    await deleteFromCard(user, card(second.titulo))
    await waitFor(() => expect(screen.queryByText(second.titulo)).not.toBeInTheDocument())
    expect(screen.getByText(first.titulo)).toBeInTheDocument()
    expect(fetchMock.getStudySessionDeleteRequests()).toBe(2)
  })

})
