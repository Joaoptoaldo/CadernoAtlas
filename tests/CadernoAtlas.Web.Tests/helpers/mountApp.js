import { screen } from '@testing-library/react'
import { renderApp } from './renderApp.jsx'
import { setupFetch } from './fetchMocks.js'
import { previewFixture } from './ui.js'
// A guarda de sessão (E4.2) só monta a área autenticada depois
// de /me e /csrf: montar o App nos testes aguarda a navegação.
export async function mountApp(options) {
  const fetchMock = setupFetch(options); renderApp()
  await screen.findByRole('button', { name: 'Planejamento semanal' })
  return fetchMock
}
export async function mountAppWithPreview(options) {
  const fetchMock = await mountApp(options); await previewFixture(); return fetchMock
}
