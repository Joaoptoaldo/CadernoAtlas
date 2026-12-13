import { renderApp } from './renderApp.jsx'
import { setupFetch } from './fetchMocks.js'
import { previewFixture } from './ui.js'

export function mountApp(options) {
  const fetchMock = setupFetch(options)
  renderApp()
  return fetchMock
}
export async function mountAppWithPreview(options) {
  const fetchMock = mountApp(options)
  await previewFixture()
  return fetchMock
}
