import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setupFetch } from '../helpers/fetchMocks.js'
import { renderApp } from '../helpers/renderApp.jsx'
import { click, set as change, expectText, expectNoText, role, queryRole } from '../helpers/ui.js'

// Integração App + página + hooks reais, com fetch simulado. As
// rotas de cadernos usam um servidor em memória; as demais rotas
// da aplicação usam o mock compartilhado.
const matematica = { id: 1, titulo: 'Matemática', descricao: 'Funções', criadoEm: '2026-12-01T10:00:00Z' }
const historia = { id: 2, titulo: 'História', descricao: null, criadoEm: '2026-12-02T10:00:00Z' }
const tituloLabel = 'Título do caderno de estudo'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

function setupCadernosApi({ initial = [], intercept } = {}) {
  const baseFetch = setupFetch()
  let data = [...initial]
  const counts = {}
  const json = (payload, status = 200) => ({
    ok: status >= 200 && status < 300, status, json: async () => payload,
  })
  const sorted = () => [...data].sort((a, b) => a.titulo.localeCompare(b.titulo))

  const fetchMock = vi.fn(async (input, init = {}) => {
    const path = String(input)
    if (!path.startsWith('/api/cadernos')) return baseFetch(input, init)

    const method = init.method ?? 'GET'
    const body = init.body ? JSON.parse(init.body) : null
    const key = `${method} ${path}`
    counts[key] = (counts[key] ?? 0) + 1

    const applyCreate = () => {
      const created = { id: Math.max(0, ...data.map((c) => c.id)) + 1, ...body, criadoEm: '2026-12-03T10:00:00Z' }
      data = [...data, created]
      return created
    }
    const applyUpdate = (id) => {
      data = data.map((c) => (c.id === id ? { ...c, ...body } : c))
      return data.find((c) => c.id === id)
    }
    const applyDelete = (id) => { data = data.filter((c) => c.id !== id) }

    const special = intercept?.({ method, path, body, counts, applyCreate, applyUpdate, applyDelete })
    if (special === 'network') throw new TypeError('Failed to fetch')
    if (special) return json(special.data, special.status)

    const id = Number(path.match(/^\/api\/cadernos\/(\d+)$/)?.[1])
    if (method === 'GET' && path === '/api/cadernos') return json(sorted())
    if (method === 'GET') {
      const found = data.find((c) => c.id === id)
      return found ? json(found) : json({ title: 'Não encontrado.' }, 404)
    }
    if (method === 'POST') return json(applyCreate(), 201)
    if (method === 'PUT') {
      return data.some((c) => c.id === id)
        ? json(applyUpdate(id))
        : json({ title: 'Não encontrado.' }, 404)
    }
    if (method === 'DELETE') {
      if (!data.some((c) => c.id === id)) return json({ title: 'Não encontrado.' }, 404)
      applyDelete(id)
      return json(null, 204)
    }
    return json({ title: 'Rota não configurada.' }, 404)
  })

  vi.stubGlobal('fetch', fetchMock)
  return { counts, data: () => data }
}

async function openCadernos() {
  renderApp()
  click('Cadernos de estudo')
  await screen.findByRole('heading', { name: 'Cadernos cadastrados' })
}

function confirmModal(title, confirmLabel) {
  fireEvent.click(within(role('dialog', title)).getByRole('button', { name: confirmLabel }))
}

describe('integração cadernos de estudo (App, hooks reais)', () => {
  it('CRUD completo pela navegação principal, preservando a seção ao navegar', async () => {
    const { counts } = setupCadernosApi({ initial: [historia] })
    await openCadernos()
    await screen.findByText('História')

    click('Cadastrar caderno')
    change(tituloLabel, 'Matemática')
    change('Descrição (opcional)', 'Funções')
    click('Cadastrar caderno de estudo')
    await screen.findByText('Caderno de estudo cadastrado.')
    await screen.findByText('Funções')
    expect(counts['POST /api/cadernos']).toBe(1)

    click('Editar caderno Matemática (ID 3)')
    change(tituloLabel, 'Matemática II')
    click('Salvar alterações')
    await screen.findByText('Matemática II')
    expect(counts['PUT /api/cadernos/3']).toBe(1)

    click('Planejamento semanal')
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Cadernos de estudo', hidden: true })).not.toBeVisible())
    click('Cadernos de estudo')
    await screen.findByText('Matemática II')

    click('Excluir caderno Matemática II (ID 3)')
    confirmModal('Excluir caderno de estudo', 'Excluir caderno')
    await screen.findByText('Caderno de estudo excluído.')
    await waitFor(() => expectNoText('Matemática II'))
    expect(counts['DELETE /api/cadernos/3']).toBe(1)
  })

  it('POST incerto aplicado: navegar preserva pendência, reconcilia e aceita sem repetir POST', async () => {
    const { counts } = setupCadernosApi({
      intercept: ({ method, applyCreate }) => {
        if (method === 'POST') { applyCreate(); return 'network' }
        return undefined
      },
    })
    await openCadernos()
    await screen.findByText('Nenhum caderno de estudo cadastrado')
    click('Cadastrar caderno')
    change(tituloLabel, 'Matemática')
    click('Cadastrar caderno de estudo')
    await screen.findByText(/Não foi possível confirmar o resultado do cadastro/)

    click('Planejamento semanal')
    click('Cadernos de estudo')
    await screen.findByText(/Não foi possível confirmar o resultado do cadastro/)

    click('Consultar antes de decidir')
    await screen.findByText('Registro encontrado')
    click('Usar este cadastro existente')
    confirmModal('Usar cadastro existente', 'Usar este cadastro')
    await screen.findByText(/Você optou por utilizar o registro existente/)
    expect(queryRole('form', /cadastro de caderno/)).not.toBeInTheDocument()
    expect(counts['POST /api/cadernos']).toBe(1)
  })

  it('PUT incerto não aplicado: reconcilia divergência e reaplica com um novo PUT', async () => {
    let putAttempts = 0
    const { counts } = setupCadernosApi({
      initial: [matematica],
      intercept: ({ method }) => {
        if (method === 'PUT') { putAttempts += 1; if (putAttempts === 1) return 'network' }
        return undefined
      },
    })
    await openCadernos()
    await screen.findByText('Matemática')
    click('Editar caderno Matemática (ID 1)')
    change(tituloLabel, 'Matemática II')
    click('Salvar alterações')
    await screen.findByText(/Não foi possível confirmar o resultado da edição/)
    click('Consultar antes de decidir')
    await screen.findByText(/Dados atuais do servidor:/)
    click('Reaplicar minhas alterações')
    confirmModal('Reaplicar alterações', 'Reaplicar alterações')
    await screen.findByText('Alterações reaplicadas ao caderno de estudo.')
    await waitFor(() => expectText('Matemática II'))
    expect(counts['PUT /api/cadernos/1']).toBe(2)
    expect(counts['GET /api/cadernos/1']).toBe(2) // reconciliação + reconfirmação
  })

  it('DELETE incerto não aplicado: reconcilia existência e exclui novamente uma vez', async () => {
    let deleteAttempts = 0
    const { counts } = setupCadernosApi({
      initial: [matematica],
      intercept: ({ method }) => {
        if (method === 'DELETE') { deleteAttempts += 1; if (deleteAttempts === 1) return 'network' }
        return undefined
      },
    })
    await openCadernos()
    await screen.findByText('Matemática')
    click('Excluir caderno Matemática (ID 1)')
    confirmModal('Excluir caderno de estudo', 'Excluir caderno')
    await screen.findByText('Resultado da exclusão ainda não confirmado')
    expectText('Matemática')
    click('Consultar antes de decidir')
    await screen.findByText(/Dados atuais do servidor:/)
    click('Excluir novamente')
    confirmModal('Excluir novamente', 'Excluir novamente')
    await screen.findByText('Caderno de estudo excluído.')
    await waitFor(() => expectNoText('Matemática'))
    expect(counts['DELETE /api/cadernos/1']).toBe(2)
    expect(counts['GET /api/cadernos/1']).toBe(2)
  })

  it('falha de atualização após POST confirmado não repete o cadastro', async () => {
    let listFailures = 0
    const { counts } = setupCadernosApi({
      intercept: ({ method, path }) => {
        if (method === 'POST') listFailures = 2
        if (method === 'GET' && path === '/api/cadernos' && listFailures > 0) {
          listFailures -= 1
          return { status: 503, data: { detail: 'Lista indisponível.' } }
        }
        return undefined
      },
    })
    await openCadernos()
    await screen.findByText('Nenhum caderno de estudo cadastrado')
    click('Cadastrar caderno')
    change(tituloLabel, 'Matemática')
    click('Cadastrar caderno de estudo')
    await screen.findByText('Operação realizada, lista não atualizada')
    expect(queryRole('form', /cadastro de caderno/)).not.toBeInTheDocument()
    await screen.findByText('A lista pode estar desatualizada')
    click('Atualizar lista')
    await screen.findByText('Matemática')
    await waitFor(() => expectNoText('Operação realizada, lista não atualizada'))
    expect(counts['POST /api/cadernos']).toBe(1)
  })
})
