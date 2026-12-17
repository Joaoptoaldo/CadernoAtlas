import { expect } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '../helpers/renderApp.jsx'
import { buttons, label } from '../helpers/ui.js'
import { setupFetch, studySessionFixture } from '../helpers/fetchMocks.js'
import { clearAllUncertainTransitions } from '../../../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionUncertainTransitions'
import { clearAllUncertainDeletions } from '../../../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionUncertainDeletions'
import { clearAllUncertainEdits } from '../../../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionUncertainEdits'
export { label }
const key = (suffix) => `cadernoatlas:uncertain-session-${suffix}`
export const TRANSITIONS_KEY = key('transitions')
export const DELETIONS_KEY = key('deletions')
export const EDITS_KEY = key('edits')
export const session = (overrides = {}) => ({ ...studySessionFixture, titulo: 'Sessão A', demandaAcademicaId: null, ...overrides })
export function clearUncertain() { clearAllUncertainTransitions(); clearAllUncertainDeletions(); clearAllUncertainEdits() }
export function setup(options = {}, seed) {
  clearUncertain(); seed?.()
  const fetchMock = setupFetch(options); const user = userEvent.setup(); renderApp()
  return { fetchMock, user }
}
const scoped = (scope) => (scope ? within(scope) : screen)
export const btn = (name, scope) => scoped(scope).getByRole('button', { name })
export const clickBtn = async (user, name, scope) =>
  user.click(await scoped(scope).findByRole('button', { name }))
export const queryBtn = (name, scope) => scoped(scope).queryByRole('button', { name })
export const card = (title) => screen.getByText(title).closest('article')
export const stored = (key) => JSON.parse(sessionStorage.getItem(key) ?? '[]')
export const expectStoredEmpty = (key) => expect(stored(key)).toEqual([])
export function expectDisabled(scope, ...names) { for (const name of names) expect(btn(name, scope)).toBeDisabled() }
export async function openSessions(user, title) {
  await clickBtn(user, 'Sessões de estudo')
  await (title ? screen.findByText(title) : screen.findByRole('heading', { name: 'Sessões de estudo', level: 2 }))
}
export async function setupAndOpen(options, title, seed) {
  const result = setup(options, seed); await openSessions(result.user, title); return result
}
export async function openDetails(user, title, heading = title) {
  await clickBtn(user, `Ver detalhes da sessão ${title}`)
  const modal = await screen.findByRole('dialog'); await within(modal).findByRole('heading', { name: heading })
  return modal
}
export async function setupAndOpenDetails(options, title) {
  const result = await setupAndOpen(options, title)
  return { ...result, modal: await openDetails(result.user, title) }
}
export async function closeModal(user, scope) {
  await user.click(buttons('Fechar', scope)[0])
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
}
const confirm = async (user, dialogName, action = 'Confirmar') =>
  clickBtn(user, action, await screen.findByRole('dialog', { name: dialogName }))
export const confirmTransition = (user, action) => confirm(user, /Confirmar transição/i, action)
export const confirmDelete = (user, action = 'Excluir') => confirm(user, /Excluir sessão de estudo/i, action)
export const consultSessions = (user, scope) => clickBtn(user, 'Consultar sessões antes de tentar novamente', scope)
export const formOf = (scope, name) => scoped(scope).getByRole('heading', { name }).closest('form')
export async function editTitle(user, modal, title) {
  await clickBtn(user, 'Editar sessão', modal)
  const form = formOf(modal, 'Editar sessão de estudo')
  await user.clear(label('Título', form)); await user.type(label('Título', form), title)
  return form
}
export const expectFoundText = async (text, scope) => expect(await scoped(scope).findByText(text)).toBeInTheDocument()
export const expectStatus = async (text, scope) =>
  expect(await scoped(scope).findByText(text, { selector: '.study-session-status' })).toBeInTheDocument()
export const openPlanning = (user) => clickBtn(user, 'Planejamento semanal')
export async function generatePreview(user) { await clickBtn(user, /Gerar pr/); await screen.findByText('Revisar anatomia') }
const requests = (kind) => (fetchMock, count = 1) => expect(fetchMock[`getStudySession${kind}Requests`]()).toBe(count)
export const expectTransitionRequests = requests('Transition')
export const expectDeleteRequests = requests('Delete')
export const expectPutRequests = requests('Put')
export const detailsQueue = (...items) => ({ studySessionDetailsQueues: { 1: items } })
export const listQueue = (...items) => ({
  studySessionListQueue: items.map((item) => (item instanceof Error ? { error: item } : { data: item })),
})
