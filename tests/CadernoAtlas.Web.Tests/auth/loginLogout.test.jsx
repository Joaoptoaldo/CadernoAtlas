import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '../helpers/renderApp.jsx'
import { clearCsrfToken } from '../../../src/CadernoAtlas.Web/src/apiClient'

const usuario = { id: 'u1', email: 'teste@exemplo.com', nome: 'Usuário Teste' }

const resposta = ({ status = 200, data = null, headers = {} } = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: {
    get: (nome) => headers[nome] ?? headers[nome.toLowerCase()] ?? null,
  },
  json: async () => data,
  text: async () => (data === null ? '' : JSON.stringify(data)),
})

const naoAutenticado = () =>
  resposta({ status: 401, data: { title: 'Unauthorized' } })

// Fetch da autenticação com filas por rota; consultas
// protegidas devolvem lista vazia. Registra caminho e init
// para provar ordem, corpo e header CSRF do logout.
function setupAuthFetch({
  me = [naoAutenticado()],
  csrf = [],
  login = [],
  logout = [],
} = {}) {
  const filas = {
    '/api/auth/me': [...me],
    '/api/auth/csrf': [...csrf],
    '/api/auth/login': [...login],
    '/api/auth/logout': [...logout],
  }
  const padroes = {
    '/api/auth/me': () => resposta({ data: usuario }),
    '/api/auth/csrf': () => resposta({ data: { token: 'token-teste' } }),
    '/api/auth/login': () => resposta({ data: usuario }),
    '/api/auth/logout': () => resposta({ status: 204 }),
  }
  const calls = []
  const fetchMock = vi.fn(async (input, init = {}) => {
    const path = String(input)
    calls.push({ path, init })
    const fila = filas[path]
    if (fila) {
      const next = fila.shift() ?? padroes[path]()
      if (next instanceof Error) throw next
      return next
    }
    return resposta({ data: [] })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls }
}

const caminhos = (calls) => calls.map((call) => call.path)

async function preencherEEntrar(user, email = 'teste@exemplo.com', senha = 'segredo') {
  await user.type(screen.getByLabelText('E-mail'), email)
  await user.type(screen.getByLabelText('Senha'), senha)
  await user.click(screen.getByRole('button', { name: 'Entrar' }))
}

beforeEach(() => clearCsrfToken())
afterEach(() => {
  cleanup()
  clearCsrfToken()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('login e logout (E4.3)', () => {
  it('anônimo vê o formulário acessível, sem cadastro nem recuperação', async () => {
    setupAuthFetch()
    renderApp()

    const email = await screen.findByLabelText('E-mail')
    const senha = screen.getByLabelText('Senha')
    expect(email).toHaveAttribute('type', 'email')
    expect(email).toHaveAttribute('autocomplete', 'username')
    expect(senha).toHaveAttribute('type', 'password')
    expect(senha).toHaveAttribute('autocomplete', 'current-password')
    expect(email).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.queryByText(/cadastr|recuper|esqueci/i))
      .not.toBeInTheDocument()
    expect(document.title).toBe('Entrar · CadernoAtlas')
  })

  it('validação no cliente não chama o login', async () => {
    const user = userEvent.setup()
    const { calls } = setupAuthFetch()
    renderApp()
    await screen.findByLabelText('E-mail')

    await user.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(await screen.findByText('Informe o seu e-mail.'))
      .toBeInTheDocument()
    expect(screen.getByText('Informe a sua senha.')).toBeInTheDocument()

    await user.type(screen.getByLabelText('E-mail'), 'sem-arroba')
    await user.type(screen.getByLabelText('Senha'), 'segredo')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(await screen.findByText('Informe um e-mail válido.'))
      .toBeInTheDocument()
    expect(caminhos(calls)).toEqual(['/api/auth/me'])
  })

  it('login válido busca o CSRF antes de montar a área e mostra usuário e Sair', async () => {
    const user = userEvent.setup()
    const { calls } = setupAuthFetch()
    renderApp()
    await screen.findByLabelText('E-mail')

    await preencherEEntrar(user)

    expect(await screen.findByRole('button', { name: 'Planejamento semanal' }))
      .toBeInTheDocument()
    expect(caminhos(calls).slice(0, 3)).toEqual([
      '/api/auth/me',
      '/api/auth/login',
      '/api/auth/csrf',
    ])
    const login = calls.find((call) => call.path === '/api/auth/login')
    expect(JSON.parse(login.init.body)).toEqual({
      email: 'teste@exemplo.com',
      senha: 'segredo',
    })
    expect(login.init.headers['X-CSRF-TOKEN']).toBeUndefined()
    expect(screen.getByText('Usuário Teste · teste@exemplo.com'))
      .toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sair' })).toBeEnabled()
  })

  it('401 é genérico, limpa a senha e preserva o e-mail', async () => {
    const user = userEvent.setup()
    setupAuthFetch({
      login: [
        resposta({
          status: 401,
          data: {
            title: 'Credenciais inválidas.',
            detail: 'Conta bloqueada ate amanha.',
          },
        }),
      ],
    })
    renderApp()
    await screen.findByLabelText('E-mail')

    await preencherEEntrar(user)

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('E-mail ou senha inválidos.')
    expect(screen.queryByText(/bloqueada/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('E-mail')).toHaveValue('teste@exemplo.com')
    expect(screen.getByLabelText('Senha')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled()
  })

  it('429 com Retry-After exibe os minutos aproximados', async () => {
    const user = userEvent.setup()
    setupAuthFetch({
      login: [
        resposta({
          status: 429,
          data: { title: 'Too Many Requests' },
          headers: { 'Retry-After': '125' },
        }),
      ],
    })
    renderApp()
    await screen.findByLabelText('E-mail')

    await preencherEEntrar(user)

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('Muitas tentativas de login.')
    expect(screen.getByText(/Aguarde aproximadamente 3 minutos/))
      .toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled()
  })

  it('429 sem Retry-After válido usa a mensagem genérica', async () => {
    const user = userEvent.setup()
    setupAuthFetch({
      login: [
        resposta({
          status: 429,
          data: { title: 'Too Many Requests' },
          headers: { 'Retry-After': 'em breve' },
        }),
      ],
    })
    renderApp()
    await screen.findByLabelText('E-mail')

    await preencherEEntrar(user)

    expect(await screen.findByText(/Aguarde alguns minutos/))
      .toBeInTheDocument()
  })

  it('falha de rede no login informa a conexão e limpa a senha', async () => {
    const user = userEvent.setup()
    setupAuthFetch({ login: [new TypeError('Failed to fetch')] })
    renderApp()
    await screen.findByLabelText('E-mail')

    await preencherEEntrar(user)

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('Não foi possível conectar à API.')
    expect(screen.getByLabelText('Senha')).toHaveValue('')
  })

  it('/csrf falhando após o login é erro recuperável, não volta ao formulário', async () => {
    const user = userEvent.setup()
    setupAuthFetch({
      csrf: [resposta({ status: 500, data: { title: 'Erro interno' } })],
    })
    renderApp()
    await screen.findByLabelText('E-mail')

    await preencherEEntrar(user)

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('Não foi possível abrir o CadernoAtlas')
    expect(screen.getByText(/sessão foi confirmada/)).toBeInTheDocument()
    expect(screen.queryByLabelText('E-mail')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }))
    expect(await screen.findByRole('button', { name: 'Planejamento semanal' }))
      .toBeInTheDocument()
  })

  it('logout 204 volta ao login sem aviso, enviando o CSRF', async () => {
    const user = userEvent.setup()
    const { calls } = setupAuthFetch({ me: [resposta({ data: usuario })] })
    renderApp()
    await screen.findByRole('button', { name: 'Sair' })

    await user.click(screen.getByRole('button', { name: 'Sair' }))

    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument()
    expect(screen.queryByText(/Sua sessão expirou/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Planejamento semanal' }))
      .not.toBeInTheDocument()
    const logout = calls.find((call) => call.path === '/api/auth/logout')
    expect(logout.init.headers['X-CSRF-TOKEN']).toBe('token-teste')
  })

  it('logout 401 também encerra a sessão local, sem aviso de expiração', async () => {
    const user = userEvent.setup()
    setupAuthFetch({
      me: [resposta({ data: usuario })],
      logout: [naoAutenticado()],
    })
    renderApp()
    await screen.findByRole('button', { name: 'Sair' })

    await user.click(screen.getByRole('button', { name: 'Sair' }))

    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument()
    expect(screen.queryByText(/Sua sessão expirou/)).not.toBeInTheDocument()
  })

  it('falha de rede no logout preserva a sessão, avisa e permite repetir', async () => {
    const user = userEvent.setup()
    setupAuthFetch({
      me: [resposta({ data: usuario })],
      logout: [new TypeError('Failed to fetch')],
    })
    renderApp()
    await screen.findByRole('button', { name: 'Sair' })

    await user.click(screen.getByRole('button', { name: 'Sair' }))

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('Não foi possível sair.')
    expect(screen.getByText(/sessão foi mantida/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Planejamento semanal' }))
      .toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sair' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Sair' }))
    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument()
  })

  it('usuário sem nome mostra só o e-mail na topbar', async () => {
    setupAuthFetch({
      me: [resposta({ data: { ...usuario, nome: null } })],
    })
    renderApp()

    expect(await screen.findByText('teste@exemplo.com')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sair' })).toBeInTheDocument()
  })
})
