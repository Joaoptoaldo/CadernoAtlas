import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '../helpers/renderApp.jsx'
import { apiGet, clearCsrfToken } from '../../../src/CadernoAtlas.Web/src/apiClient'

const usuario = { id: 'u1', email: 'teste@exemplo.com', nome: 'Usuário Teste' }

const json = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => data,
  text: async () => JSON.stringify(data),
})

// Fetch mínimo da guarda: /me e /csrf configuráveis por fila;
// qualquer consulta protegida devolve lista vazia e fica
// registrada para provar que nada dispara antes da autenticação.
function setupAuthFetch({ me = [], csrf = [], meGate } = {}) {
  const meQueue = [...me]
  const csrfQueue = [...csrf]
  const calls = []
  const fetchMock = vi.fn(async (input, init = {}) => {
    const path = String(input)
    calls.push(path)
    if (path === '/api/auth/me') {
      if (meGate) await meGate
      const next = meQueue.shift() ?? json(usuario)
      if (next instanceof Error) throw next
      return next
    }
    if (path === '/api/auth/csrf') {
      const next = csrfQueue.shift() ?? json({ token: 'token-teste' })
      if (next instanceof Error) throw next
      return next
    }
    if (path === '/api/expirada') return json({ title: 'Unauthorized' }, 401)
    return json([])
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls }
}

const protectedCalls = (calls) =>
  calls.filter((path) => !path.startsWith('/api/auth/'))

beforeEach(() => clearCsrfToken())
afterEach(() => {
  cleanup()
  clearCsrfToken()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('guarda de sessão (E4.2/E4.3)', () => {
  it('carregando: não monta páginas nem dispara consultas protegidas', async () => {
    let release
    const meGate = new Promise((resolve) => { release = resolve })
    const { calls } = setupAuthFetch({ meGate })
    renderApp()

    expect(await screen.findByRole('status'))
      .toHaveTextContent('Verificando a sua sessão...')
    expect(screen.queryByRole('button', { name: 'Planejamento semanal' }))
      .not.toBeInTheDocument()
    expect(protectedCalls(calls)).toEqual([])

    await act(async () => release())
    expect(await screen.findByRole('button', { name: 'Planejamento semanal' }))
      .toBeInTheDocument()
  })

  it('anônimo (401 no /me): só a tela de login, sem /csrf e sem dados', async () => {
    const { calls } = setupAuthFetch({
      me: [json({ title: 'Unauthorized' }, 401)],
    })
    renderApp()

    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument()
    expect(screen.getByLabelText('Senha')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument()
    expect(screen.queryByText(/Sua sessão expirou/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Planejamento semanal' }))
      .not.toBeInTheDocument()
    expect(calls).toEqual(['/api/auth/me'])
    expect(document.title).toBe('Entrar · CadernoAtlas')
  })

  it('autenticado: /me e /csrf antes de qualquer consulta protegida', async () => {
    const { calls } = setupAuthFetch()
    renderApp()

    expect(await screen.findByRole('button', { name: 'Planejamento semanal' }))
      .toBeInTheDocument()
    expect(calls.slice(0, 2)).toEqual(['/api/auth/me', '/api/auth/csrf'])
    expect(protectedCalls(calls).length).toBeGreaterThan(0)
  })

  it('/csrf falhando com sessão confirmada: erro recuperável, retry entra', async () => {
    const user = userEvent.setup()
    const { calls } = setupAuthFetch({
      csrf: [json({ title: 'Erro interno' }, 500)],
    })
    renderApp()

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('Não foi possível abrir o CadernoAtlas')
    expect(screen.getByText(/sessão foi confirmada/)).toBeInTheDocument()
    expect(screen.queryByLabelText('E-mail')).not.toBeInTheDocument()
    expect(protectedCalls(calls)).toEqual([])

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }))
    expect(await screen.findByRole('button', { name: 'Planejamento semanal' }))
      .toBeInTheDocument()
  })

  it('erro de rede no /me: erro recuperável, não anônimo; retry entra', async () => {
    const user = userEvent.setup()
    setupAuthFetch({ me: [new TypeError('Failed to fetch')] })
    renderApp()

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('Não foi possível verificar a sua sessão')
    expect(screen.queryByLabelText('E-mail')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }))
    expect(await screen.findByRole('button', { name: 'Planejamento semanal' }))
      .toBeInTheDocument()
  })

  it('/csrf 401 após /me: volta ao anônimo com aviso de sessão expirada', async () => {
    setupAuthFetch({ csrf: [json({ title: 'Unauthorized' }, 401)] })
    renderApp()

    expect(await screen.findByText(/Sua sessão expirou\. Entre novamente\./))
      .toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Planejamento semanal' }))
      .not.toBeInTheDocument()
  })

  it('401 em operação protegida no meio do uso: anônimo com aviso, área desmonta', async () => {
    setupAuthFetch()
    renderApp()
    expect(await screen.findByRole('button', { name: 'Planejamento semanal' }))
      .toBeInTheDocument()

    await act(async () => {
      await expect(apiGet('/api/expirada')).rejects.toMatchObject({ status: 401 })
    })

    expect(await screen.findByText(/Sua sessão expirou\. Entre novamente\./))
      .toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Planejamento semanal' }))
      .not.toBeInTheDocument()
  })
})
