import { expect } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '../helpers/renderApp.jsx'
import { buttons, label } from '../helpers/ui.js'
export { label }
import { setupFetch, studySessionFixture } from '../helpers/fetchMocks.js'
import { clearAllUncertainTransitions } from '../../../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionUncertainTransitions'
import { clearAllUncertainDeletions } from '../../../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionUncertainDeletions'
import { clearAllUncertainEdits } from '../../../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionUncertainEdits'

export const TRANSITIONS_KEY = 'cadernoatlas:uncertain-session-transitions'
export const DELETIONS_KEY = 'cadernoatlas:uncertain-session-deletions'
export const EDITS_KEY = 'cadernoatlas:uncertain-session-edits'
export const session = (overrides = {}) => ({
  ...studySessionFixture, titulo: 'Sessão A', demandaAcademicaId: null, ...overrides,
})
export function clearUncertain() {
  clearAllUncertainTransitions(); clearAllUncertainDeletions(); clearAllUncertainEdits()
}
export function setup(options = {}, seed) {
  clearUncertain(); seed?.()
  const fetchMock = setupFetch(options); const user = userEvent.setup(); renderApp()
  return { fetchMock, user }
}

const scoped = (scope) => (scope ? within(scope) : screen)
export const btn = (name, scope) => scoped(scope).getByRole('button', { name })
export const clickBtn = (user, name, scope) => user.click(btn(name, scope))
export const queryBtn = (name, scope) => scoped(scope).queryByRole('button', { name })
export const card = (title) => screen.getByText(title).closest('article')
export const stored = (key) => JSON.parse(sessionStorage.getItem(key) ?? '[]')
export function expectDisabled(scope, ...names) {
  for (const name of names) expect(btn(name, scope)).toBeDisabled()
}
export function expectEnabled(scope, ...names) {
  for (const name of names) expect(btn(name, scope)).toBeEnabled()
}

export async function openSessions(user, title) {
  await clickBtn(user, 'Sessões de estudo')
  if (title) await screen.findByText(title)
  else await screen.findByRole('heading', { name: 'Sessões de estudo', level: 2 })
}
export async function setupAndOpen(options, title, seed) {
  const setupResult = setup(options, seed)
  await openSessions(setupResult.user, title)
  return setupResult
}
export async function setupAndOpenDetails(options, title) {
  const setupResult = await setupAndOpen(options, title)
  const modal = await openDetails(setupResult.user, title)
  return { ...setupResult, modal }
}
export async function openDetails(user, title, heading = title) {
  await clickBtn(user, `Ver detalhes da sessão ${title}`)
  const modal = await screen.findByRole('dialog')
  await within(modal).findByRole('heading', { name: heading })
  return modal
}
export async function closeModal(user, scope) {
  await user.click(buttons('Fechar', scope)[0])
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
}
export async function confirm(user, dialogName, action = 'Confirmar') {
  const dialog = await screen.findByRole('dialog', { name: dialogName })
  await clickBtn(user, action, dialog)
}
export const consultSessions = (user, scope) =>
  clickBtn(user, 'Consultar sessões antes de tentar novamente', scope)
export async function editTitle(user, modal, title) {
  await clickBtn(user, 'Editar sessão', modal)
  const form = formOf(modal, 'Editar sessão de estudo')
  await user.clear(label('Título', form))
  await user.type(label('Título', form), title)
  return form
}

export const formOf = (scope, name) =>
  scoped(scope).getByRole('heading', { name }).closest('form')
export async function expectFoundText(text, scope) {
  expect(await scoped(scope).findByText(text)).toBeInTheDocument()
}
export async function expectStatus(label, scope) {
  expect(await scoped(scope).findByText(label, { selector: '.study-session-status' }))
    .toBeInTheDocument()
}
export const confirmTransition = (user, action) => confirm(user, /Confirmar transição/i, action)
export const openPlanning = (user) => clickBtn(user, 'Planejamento semanal')
export async function generatePreview(user) {
  await clickBtn(user, /Gerar pr/)
  await screen.findByText('Revisar anatomia')
}
export const expectStoredEmpty = (key) => expect(stored(key)).toEqual([])
export const expectTransitionRequests = (fetchMock, count = 1) =>
  expect(fetchMock.getStudySessionTransitionRequests()).toBe(count)
export const expectDeleteRequests = (fetchMock, count = 1) =>
  expect(fetchMock.getStudySessionDeleteRequests()).toBe(count)
export const confirmDelete = (user, action = 'Excluir') =>
  confirm(user, /Excluir sessão de estudo/i, action)
export const detailsQueue = (...items) => ({ studySessionDetailsQueues: { 1: items } })
export const listQueue = (...items) => ({
  studySessionListQueue: items.map((item) => (item instanceof Error ? { error: item } : { data: item })),
})
export const expectPutRequests = (fetchMock, count = 1) =>
  expect(fetchMock.getStudySessionPutRequests()).toBe(count)
