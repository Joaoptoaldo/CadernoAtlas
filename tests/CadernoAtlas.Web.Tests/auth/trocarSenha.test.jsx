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

// Sessão já autenticada na abertura; a fila controla as
// respostas de POST /api/auth/trocar-senha. Consultas
// protegidas devolvem lista vazia.
function setupFetch({ trocar = [] } = {}) {
  const fila = [...trocar]
  const calls = []
  const fetchMock = vi.fn(async (input, init = {}) => {
    const path = String(input)
    calls.push({ path, init })
    if (path === '/api/auth/me') return resposta({ data: usuario })
    if (path === '/api/auth/csrf') {
      return resposta({ data: { token: 'token-teste' } })
    }
    if (path === '/api/auth/trocar-senha') {
      const next = fila.shift() ?? resposta({ status: 204 })
      if (next instanceof Error) throw next
      return next
    }
    return resposta({ data: [] })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls }
}

const chamadasTroca = (calls) =>
  calls.filter((call) => call.path === '/api/auth/trocar-senha')

async function abrirModal(user) {
  const botao = await screen.findByRole('button', {
    name: 'Trocar senha',
  })
  await user.click(botao)
  return botao
}

async function preencher(
  user,
  atual = 'Senha-Atual-123!',
  nova = 'Senha-Nova-456!',
  confirmacao = nova,
) {
  await user.type(screen.getByLabelText('Senha atual'), atual)
  await user.type(screen.getByLabelText('Nova senha'), nova)
  await user.type(
    screen.getByLabelText('Confirmar nova senha'),
    confirmacao,
  )
}

beforeEach(() => clearCsrfToken())
afterEach(() => {
  cleanup()
  clearCsrfToken()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('troca da própria senha (A2)', () => {
  it('abre pelo botão da topbar com foco na senha atual e cancela restaurando o foco', async () => {
    const user = userEvent.setup()
    setupFetch()
    renderApp()

    const botao = await abrirModal(user)

    expect(
      screen.getByRole('dialog', { name: 'Trocar senha' }),
    ).toBeInTheDocument()
    const atual = screen.getByLabelText('Senha atual')
    expect(atual).toHaveAttribute('type', 'password')
    expect(atual).toHaveAttribute('autocomplete', 'current-password')
    expect(screen.getByLabelText('Nova senha'))
      .toHaveAttribute('autocomplete', 'new-password')
    expect(screen.getByLabelText('Confirmar nova senha'))
      .toHaveAttribute('autocomplete', 'new-password')
    expect(atual).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(botao).toHaveFocus()
  })

  it('validação no cliente não chama a API', async () => {
    const user = userEvent.setup()
    const { calls } = setupFetch()
    renderApp()
    await abrirModal(user)

    await user.click(screen.getByRole('button', { name: 'Alterar senha' }))
    expect(await screen.findByText('Informe a senha atual.'))
      .toBeInTheDocument()
    expect(screen.getByText('Informe a nova senha.')).toBeInTheDocument()
    expect(screen.getByText('Confirme a nova senha.')).toBeInTheDocument()

    await preencher(user, 'Senha-Atual-123!', 'Senha-Nova-456!', 'Outra-789!')
    await user.click(screen.getByRole('button', { name: 'Alterar senha' }))
    expect(
      await screen.findByText(
        'A confirmação não confere com a nova senha.',
      ),
    ).toBeInTheDocument()
    expect(chamadasTroca(calls)).toEqual([])
  })

  it('nova igual à atual é barrada no cliente', async () => {
    const user = userEvent.setup()
    const { calls } = setupFetch()
    renderApp()
    await abrirModal(user)

    await preencher(
      user,
      'Senha-Atual-123!',
      'Senha-Atual-123!',
      'Senha-Atual-123!',
    )
    await user.click(screen.getByRole('button', { name: 'Alterar senha' }))

    expect(
      await screen.findByText(
        'A nova senha deve ser diferente da atual.',
      ),
    ).toBeInTheDocument()
    expect(chamadasTroca(calls)).toEqual([])
  })

  it('sucesso envia corpo exato com CSRF, limpa as senhas e mantém a sessão', async () => {
    const user = userEvent.setup()
    const { calls } = setupFetch()
    renderApp()
    await abrirModal(user)

    await preencher(user)
    await user.click(screen.getByRole('button', { name: 'Alterar senha' }))

    expect(await screen.findByText('Senha alterada.'))
      .toBeInTheDocument()
    const [chamada] = chamadasTroca(calls)
    expect(JSON.parse(chamada.init.body)).toEqual({
      senhaAtual: 'Senha-Atual-123!',
      senhaNova: 'Senha-Nova-456!',
    })
    expect(chamada.init.headers['X-CSRF-TOKEN']).toBe('token-teste')
    expect(screen.queryByLabelText('Senha atual')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Concluir' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // Sessão continua ativa, sem voltar ao login.
    expect(screen.getByRole('button', { name: 'Sair' })).toBeEnabled()
    expect(screen.queryByLabelText('E-mail')).not.toBeInTheDocument()
  })

  it('400 da API exibe a mensagem, limpa as senhas e mantém o diálogo', async () => {
    const user = userEvent.setup()
    setupFetch({
      trocar: [
        resposta({
          status: 400,
          data: {
            title: 'Não foi possível trocar a senha.',
            detail: 'A senha atual está incorreta.',
          },
        }),
      ],
    })
    renderApp()
    await abrirModal(user)

    await preencher(user, 'Senha-Errada-123!')
    await user.click(screen.getByRole('button', { name: 'Alterar senha' }))

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('A senha atual está incorreta.')
    expect(screen.getByLabelText('Senha atual')).toHaveValue('')
    expect(screen.getByLabelText('Nova senha')).toHaveValue('')
    expect(screen.getByLabelText('Confirmar nova senha')).toHaveValue('')
    expect(
      screen.getByRole('button', { name: 'Alterar senha' }),
    ).toBeEnabled()
  })

  it('429 exibe a espera aproximada, limpa as senhas e mantém a sessão', async () => {
    const user = userEvent.setup()
    setupFetch({
      trocar: [
        resposta({
          status: 429,
          data: {
            title: 'Muitas tentativas de troca de senha.',
            detail: 'Aguarde alguns minutos e tente novamente.',
            status: 429,
          },
          headers: { 'Retry-After': '125' },
        }),
      ],
    })
    renderApp()
    await abrirModal(user)

    await preencher(user)
    await user.click(screen.getByRole('button', { name: 'Alterar senha' }))

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('Muitas tentativas de troca de senha.')
    expect(screen.getByRole('alert'))
      .toHaveTextContent('Aguarde aproximadamente 3 minutos')
    expect(screen.getByLabelText('Senha atual')).toHaveValue('')
    expect(screen.getByLabelText('Nova senha')).toHaveValue('')
    expect(screen.getByLabelText('Confirmar nova senha')).toHaveValue('')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByLabelText('E-mail')).not.toBeInTheDocument()
  })

  it('429 sem Retry-After válido usa a mensagem genérica', async () => {
    const user = userEvent.setup()
    setupFetch({
      trocar: [
        resposta({
          status: 429,
          data: { title: 'Too Many Requests', status: 429 },
          headers: { 'Retry-After': 'em breve' },
        }),
      ],
    })
    renderApp()
    await abrirModal(user)

    await preencher(user)
    await user.click(screen.getByRole('button', { name: 'Alterar senha' }))

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('Aguarde alguns minutos e tente novamente.')
    expect(screen.getByLabelText('Senha atual')).toHaveValue('')
  })

  it('falha de rede informa a conexão e limpa as senhas', async () => {
    const user = userEvent.setup()
    setupFetch({ trocar: [new TypeError('Failed to fetch')] })
    renderApp()
    await abrirModal(user)

    await preencher(user)
    await user.click(screen.getByRole('button', { name: 'Alterar senha' }))

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('Não foi possível conectar à API.')
    expect(screen.getByLabelText('Senha atual')).toHaveValue('')
    expect(screen.getByLabelText('Nova senha')).toHaveValue('')
  })

  it('401 na troca encerra a sessão e volta ao login com aviso', async () => {
    const user = userEvent.setup()
    setupFetch({
      trocar: [
        resposta({ status: 401, data: { title: 'Unauthorized' } }),
      ],
    })
    renderApp()
    await abrirModal(user)

    await preencher(user)
    await user.click(screen.getByRole('button', { name: 'Alterar senha' }))

    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument()
    expect(
      screen.getByText('Sua sessão expirou. Entre novamente.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
