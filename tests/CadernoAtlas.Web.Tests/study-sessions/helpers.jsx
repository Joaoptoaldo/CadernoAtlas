import { expect } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '../helpers/renderApp.jsx'
import { setupFetch, studySessionFixture } from '../helpers/fetchMocks.js'
import { clearAllUncertainTransitions } from '../../../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionUncertainTransitions'
import { clearAllUncertainDeletions } from '../../../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionUncertainDeletions'
import { clearAllUncertainEdits } from '../../../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionUncertainEdits'

export const session = (overrides = {}) => ({
  ...studySessionFixture, titulo: 'Sessão A', demandaAcademicaId: null, ...overrides,
})
export function clearUncertain() {
  clearAllUncertainTransitions()
  clearAllUncertainDeletions()
  clearAllUncertainEdits()
}

export function setup(options = {}, seed) {
  clearUncertain()
  seed?.()
  const fetchMock = setupFetch(options)
  const user = userEvent.setup()
  renderApp()
  return { fetchMock, user }
}

const scoped = (scope) => (scope ? within(scope) : screen)
export const btn = (name, scope) => scoped(scope).getByRole('button', { name })
export const queryBtn = (name, scope) => scoped(scope).queryByRole('button', { name })
export const status = (label, scope) =>
  scoped(scope).getByText(label, { selector: '.study-session-status' })
export const card = (title) => screen.getByText(title).closest('article')
export const stored = (key) => JSON.parse(sessionStorage.getItem(key) ?? '[]')

export async function openSessions(user, title) {
  await user.click(btn('Sessões de estudo'))
  if (title) await screen.findByText(title)
  else await screen.findByRole('heading', { name: 'Sessões de estudo', level: 2 })
}

export async function openDetails(user, title, heading = title) {
  await user.click(btn(`Ver detalhes da sessão ${title}`))
  const modal = await screen.findByRole('dialog')
  await within(modal).findByRole('heading', { name: heading })
  return modal
}

export async function closeModal(user, scope) {
  await user.click(scoped(scope).getAllByRole('button', { name: 'Fechar' })[0])
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
}
export async function confirm(user, dialogName, action = 'Confirmar') {
  const dialog = await screen.findByRole('dialog', { name: dialogName })
  await user.click(btn(action, dialog))
}
export async function editTitle(user, modal, title) {
  await user.click(btn('Editar sessão', modal))
  const form = within(modal).getByRole('heading', { name: 'Editar sessão de estudo' }).closest('form')
  await user.clear(within(form).getByLabelText('Título'))
  await user.type(within(form).getByLabelText('Título'), title)
  return form
}
