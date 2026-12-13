import { expect, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'

export const btn = (name) => screen.getByRole('button', { name })
export const click = (name) => fireEvent.click(btn(name))
export const set = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
export const goPlanning = () => click('Planejamento semanal')
export const goDemands = () => click('Demandas acadêmicas')
export const consultDemands = () => click('Consultar demandas antes de tentar novamente')
export const consultTasks = () => click('Consultar tarefas antes de tentar novamente')
export const expectBtnDisabled = (name) => expect(btn(name)).toBeDisabled()
export const expectBtnEnabled = (name) => expect(btn(name)).toBeEnabled()
export const expectCalledOnce = (mock) => expect(mock).toHaveBeenCalledTimes(1)
export const expectNotCalled = (mock) => expect(mock).not.toHaveBeenCalled()
export const expectText = (text, scope) =>
  expect((scope ? within(scope) : screen).getByText(text)).toBeInTheDocument()
export const expectNoText = (text, scope) =>
  expect((scope ? within(scope) : screen).queryByText(text)).not.toBeInTheDocument()
export const findTaskHeading = (name) => screen.findByRole('heading', { name, level: 4 })
export const findText = (text, scope) => (scope ? within(scope) : screen).findByText(text)
export const label = (name, scope) => (scope ? within(scope) : screen).getByLabelText(name)
export const expectNoRole = (role, name, scope) =>
  expect((scope ? within(scope) : screen).queryByRole(role, { name })).not.toBeInTheDocument()
export const buttons = (name, scope) => (scope ? within(scope) : screen).getAllByRole('button', { name })
export const clickFirstButton = (name) => fireEvent.click(buttons(name)[0])
export const findRole = (role, name, scope) => (scope ? within(scope) : screen).findByRole(role, { name })
export const role = (roleName, name, scope) => (scope ? within(scope) : screen).getByRole(roleName, { name })
export const queryRole = (roleName, name, scope) => (scope ? within(scope) : screen).queryByRole(roleName, { name })
export const waitCalledWith = (mock, ...args) => waitFor(() => expect(mock).toHaveBeenCalledWith(...args))
export const expectRoleText = (role, text, scope) =>
  expect((scope ? within(scope) : screen).getByRole(role)).toHaveTextContent(text)
// Última requisição com o método (e URL, se dada) e seu corpo JSON.
export const findRequest = (fetchMock, method, url) => fetchMock.mock.calls
  .findLast(([path, init]) => init?.method === method && (!url || path === url))
export const requestBody = (fetchMock, method, url) =>
  JSON.parse(findRequest(fetchMock, method, url)[1].body)
// Espera um role=alert cujo texto casa com o esperado (não o primeiro da tela).
export const expectAlert = async (text) => {
  const matches = (el) => (text instanceof RegExp ? text.test(el.textContent) : el.textContent.includes(text))
  await waitFor(() => expect(screen.getAllByRole('alert').some(matches)).toBe(true))
}
export const gate = () => {
  let release
  const promise = new Promise((resolve) => { release = resolve })
  return [promise, (value) => release(value)]
}
// Executa ação de hook capturando valor/erro (nunca repete a mutação).
export async function runHookAction(action) {
  let outcome
  await act(async () => { outcome = await action().then((value) => ({ value }), (error) => ({ error })) })
  return outcome
}
export const hookState = (result) => result.current.state
// Reabilita à mão um botão desabilitado: prova o guard do handler, não só o disabled.
export const clickDisabled = (name) => {
  const button = btn(name)
  expect(button).toBeDisabled()
  button.disabled = false
  fireEvent.click(button)
}
const previewTitle = 'Revisar anatomia'
// Gera a prévia e espera o título da fixture do fetchMocks (parametrizável).
export async function previewFixture(previewFixtureTitle = previewTitle) {
  click('Gerar prévia')
  await screen.findByText(previewFixtureTitle)
}
export const expectPreview = () => screen.getByText(previewTitle)
export const expectNoPreview = () => expectNoText(previewTitle)
const noButton = (name) => expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
export const noConfirm = () => noButton('Confirmar planejamento')
export const noReconcile = () => noButton('Consultar demandas antes de tentar novamente')
export const mockResolvedValue = (value) => vi.fn().mockResolvedValue(value)
export const mockRejectedValue = (error) => vi.fn().mockRejectedValue(error)
// Payload de cadastro/importação de concurso; sobrescreva só o que o caso exercita.
export const contestPayload = (overrides = {}) => ({
  nome: 'Concurso', orgao: 'Órgão', banca: 'Banca', numeroEdital: null,
  dataPublicacao: null, dataProva: '2027-03-15', ...overrides,
})
