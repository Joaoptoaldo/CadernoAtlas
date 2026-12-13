import { expect, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
const q = (scope) => (scope ? within(scope) : screen)
export const [role, queryRole, findRole] =
  ['getByRole', 'queryByRole', 'findByRole'].map((m) => (r, name, scope) => q(scope)[m](r, { name }))
export const buttons = (name, scope) => q(scope).getAllByRole('button', { name })
export const btn = (name, scope) => role('button', name, scope)
export const click = (name, scope) => fireEvent.click(btn(name, scope))
export const dialogClick = (title, button) => click(button, role('dialog', title))
export const clickFirstButton = (name) => fireEvent.click(buttons(name)[0])
export const set = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
export const label = (name, scope) => q(scope).getByLabelText(name)
export const [goPlanning, goDemands, consultDemands, consultTasks] = [
  'Planejamento semanal', 'Demandas acadêmicas',
  'Consultar demandas antes de tentar novamente',
  'Consultar tarefas antes de tentar novamente',
].map((name) => () => click(name))
export const [expectBtnDisabled, expectBtnEnabled] =
  ['toBeDisabled', 'toBeEnabled'].map((m) => (name) => expect(btn(name))[m]())
export const expectCalledOnce = (mock) => expect(mock).toHaveBeenCalledTimes(1)
export const expectNotCalled = (mock) => expect(mock).not.toHaveBeenCalled()
export const expectText = (text, scope) => expect(q(scope).getByText(text)).toBeInTheDocument()
export const expectNoText = (text, scope) =>
  expect(q(scope).queryByText(text)).not.toBeInTheDocument()
export const findText = (text, scope) => q(scope).findByText(text)
export const findTaskHeading = (name) => screen.findByRole('heading', { name, level: 4 })
export const expectNoRole = (r, name, scope) =>
  expect(queryRole(r, name, scope)).not.toBeInTheDocument()
export const expectRoleText = (r, text, scope) =>
  expect(q(scope).getByRole(r)).toHaveTextContent(text)
export const waitCalledWith = (mock, ...args) =>
  waitFor(() => expect(mock).toHaveBeenCalledWith(...args))
export const findRequest = (fetchMock, method, url) => fetchMock.mock.calls
  .findLast(([path, init]) => init?.method === method && (!url || path === url))
export const requestBody = (fetchMock, method, url) =>
  JSON.parse(findRequest(fetchMock, method, url)[1].body)
export const expectAlert = async (text) => {
  const matches = (el) =>
    (text instanceof RegExp ? text.test(el.textContent) : el.textContent.includes(text))
  await waitFor(() => expect(screen.getAllByRole('alert').some(matches)).toBe(true))
}
export const gate = () => {
  let release; return [new Promise((resolve) => { release = resolve }), (value) => release(value)]
}
export async function runHookAction(action) {
  let outcome; await act(async () => {
    outcome = await action().then((value) => ({ value }), (error) => ({ error }))
  }); return outcome
}
export const hookState = (result) => result.current.state
export const clickDisabled = (name) => {
  const button = btn(name); expect(button).toBeDisabled(); button.disabled = false; fireEvent.click(button)
}; const previewTitle = 'Revisar anatomia'
export async function previewFixture(title = previewTitle) {
  click('Gerar prévia'); await screen.findByText(title)
}
export const expectPreview = () => screen.getByText(previewTitle)
export const expectNoPreview = () => expectNoText(previewTitle)
export const [noConfirm, noReconcile] = [
  'Confirmar planejamento', 'Consultar demandas antes de tentar novamente',
].map((name) => () => expect(queryRole('button', name)).not.toBeInTheDocument())
export const [mockResolvedValue, mockRejectedValue] =
  ['mockResolvedValue', 'mockRejectedValue'].map((m) => (value) => vi.fn()[m](value))
export const contestPayload = (overrides = {}) => ({
  nome: 'Concurso', orgao: 'Órgão', banca: 'Banca', numeroEdital: null,
  dataPublicacao: null, dataProva: '2027-03-15', ...overrides,
})
