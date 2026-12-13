import { describe, expect, it } from 'vitest'
import {
  btn, clickBtn, closeModal, confirmDelete, detailsQueue, expectDeleteRequests, expectDisabled,
  expectFoundText, expectStatus, expectStoredEmpty, listQueue, openDetails, session,
  setupAndOpen, setupAndOpenDetails, DELETIONS_KEY,
} from './helpers.jsx'

describe('Sessões de estudo — Exclusão', () => {
  it('exclui após confirmação (204) e remove da lista', async () => {
    const target = session({ titulo: 'Para excluir' })
    const { fetchMock, user } = await setupAndOpen({ studySessions: [target] }, target.titulo)
    await clickBtn(user, /^Excluir sessão /); await confirmDelete(user)
    await expectFoundText('Nenhuma sessão de estudo encontrada'); expectDeleteRequests(fetchMock)
  })
  // 404 definitivo + MutationSyncError: card bloqueia até atualizar a lista.
  it('404 com sync falho bloqueia o card até atualizar, sem 2º DELETE', async () => {
    const target = session({ titulo: 'Sync 404' })
    const { fetchMock, user } = await setupAndOpen({ studySessions: [target],
      studySessionDeleteResponse: { status: 404, data: { detail: 'Não encontrada.' } },
      ...listQueue([target], new TypeError('Failed to fetch'), []) }, target.titulo)
    await clickBtn(user, /^Excluir sessão /); await confirmDelete(user)
    await expectFoundText(/A sessão foi excluída, mas a lista não pôde ser atualizada/)
    expectDisabled(undefined, /^Iniciar sessão /, /^Cancelar sessão /); expectStoredEmpty(DELETIONS_KEY)
    await clickBtn(user, /^Atualizar lista de sessões/); await expectFoundText('Nenhuma sessão de estudo encontrada')
    expectDeleteRequests(fetchMock)
  })
  it('incerta bloqueia, persiste ao reabrir; consulta 200 libera', async () => {
    const target = session({ titulo: 'Exclusão incerta' })
    const current = { ...target, situacao: 1 }
    let { fetchMock, user, modal } = await setupAndOpenDetails({ studySessions: [target],
      studySessionDeleteNetworkFailures: 1, ...detailsQueue(target, target, current),
      ...listQueue([target], [current]) }, target.titulo); await clickBtn(user, 'Excluir sessão', modal); await confirmDelete(user)
    await expectFoundText(/resultado da exclusão é incerto/)
    expectDisabled(modal, 'Excluir sessão', 'Iniciar sessão', 'Cancelar sessão'); await closeModal(user, modal)
    modal = await openDetails(user, target.titulo); await expectFoundText(/resultado da exclusão é incerto/, modal)
    await clickBtn(user, 'Consultar sessão antes de tentar novamente', modal)
    await expectStatus('Em andamento', modal); expect(btn('Concluir sessão', modal)).toBeEnabled()
    expectDeleteRequests(fetchMock)
  })
})
