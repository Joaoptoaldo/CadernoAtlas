import { cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setupFetch } from '../helpers/fetchMocks.js'
import { renderApp } from '../helpers/renderApp.jsx'
import { click, set as change, expectNoText, queryRole, dialogClick }
  from '../helpers/ui.js'
// Integração App + página + hooks reais, com fetch simulado. As rotas de
// cadernos usam um servidor em memória; as demais, o mock compartilhado.
const historia = { id: 2, titulo: 'História', descricao: null, criadoEm: '2026-12-02T10:00:00Z' }; const tituloLabel = 'Título do caderno de estudo'
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() }); function setupCadernosApi({ initial = [], intercept } = {}) {
  const baseFetch = setupFetch(); let data = [...initial]; const counts = {}; const json = (payload, status = 200) =>
    ({ ok: status >= 200 && status < 300, status, json: async () => payload }); const fetchMock = vi.fn(async (input, init = {}) => {
    const path = String(input); if (!path.startsWith('/api/cadernos')) return baseFetch(input, init)
    const method = init.method ?? 'GET'; const body = init.body ? JSON.parse(init.body) : null
    const key = `${method} ${path}`; counts[key] = (counts[key] ?? 0) + 1; const applyCreate = () => {
      const created = { id: Math.max(0, ...data.map((c) => c.id)) + 1, ...body,
        criadoEm: '2026-12-03T10:00:00Z' }; data = [...data, created]; return created
    }; if (intercept?.({ method, path, body, counts, applyCreate }) === 'network') throw new TypeError('Failed to fetch')
    const id = Number(path.match(/^\/api\/cadernos\/(\d+)$/)?.[1]); const found = data.find((c) => c.id === id)
    if (method === 'GET' && path === '/api/cadernos') return json(data)
    if (method === 'GET') return found ? json(found) : json({ title: 'Não encontrado.' }, 404)
    if (method === 'POST') return json(applyCreate(), 201); if (method === 'PUT') {
      if (!found) return json({ title: 'Não encontrado.' }, 404); data = data.map((c) => (c.id === id ? { ...c, ...body } : c))
      return json(data.find((c) => c.id === id))
    }; if (method === 'DELETE') {
      if (!found) return json({ title: 'Não encontrado.' }, 404); data = data.filter((c) => c.id !== id); return json(null, 204)
    }; return json({ title: 'Rota não configurada.' }, 404)
  }); vi.stubGlobal('fetch', fetchMock); return { counts }
} async function openCadernos() {
  renderApp(); await screen.findByRole('button', { name: 'Cadernos de estudo' }); click('Cadernos de estudo'); await screen.findByRole('heading', { name: 'Cadernos cadastrados' })
}
// Intercepta a 1ª chamada do método com falha de rede (resultado incerto).
const failFirst = (method, applyFirst) => {
  let attempts = 0; return (ctx) => {
    if (ctx.method !== method || ++attempts > 1) return undefined; applyFirst?.(ctx); return 'network'
  }
}
describe('integração cadernos de estudo (App, hooks reais)', () => {
  it('CRUD completo pela navegação principal, preservando a seção ao navegar', async () => {
    const { counts } = setupCadernosApi({ initial: [historia] }); await openCadernos(); await screen.findByText('História')
    click('Cadastrar caderno'); change(tituloLabel, 'Matemática'); change('Descrição (opcional)', 'Funções'); click('Cadastrar caderno de estudo')
    await screen.findByText('Caderno de estudo cadastrado.'); await screen.findByText('Funções')
    expect(counts['POST /api/cadernos']).toBe(1); click('Editar caderno Matemática (ID 3)'); change(tituloLabel, 'Matemática II')
    click('Salvar alterações'); await screen.findByText('Matemática II'); expect(counts['PUT /api/cadernos/3']).toBe(1)
    click('Excluir caderno Matemática II (ID 3)'); dialogClick('Excluir caderno de estudo', 'Excluir caderno')
    await screen.findByText('Caderno de estudo excluído.'); await waitFor(() => expectNoText('Matemática II'))
    expect(counts['DELETE /api/cadernos/3']).toBe(1)
  })
  it('POST incerto aplicado: navegar preserva pendência, reconcilia e aceita sem repetir POST', async () => {
    const { counts } = setupCadernosApi(
      { intercept: failFirst('POST', ({ applyCreate }) => applyCreate()) })
    await openCadernos(); await screen.findByText('Nenhum caderno de estudo cadastrado')
    click('Cadastrar caderno'); change(tituloLabel, 'Matemática'); click('Cadastrar caderno de estudo')
    await screen.findByText(/Não foi possível confirmar o resultado do cadastro/); click('Planejamento semanal'); click('Cadernos de estudo')
    await screen.findByText(/Não foi possível confirmar o resultado do cadastro/)
    click('Consultar antes de decidir'); await screen.findByText('Registro encontrado'); click('Usar este cadastro existente')
    dialogClick('Usar cadastro existente', 'Usar este cadastro'); await screen.findByText(/Você optou por utilizar o registro existente/)
    expect(queryRole('form', /cadastro de caderno/)).not.toBeInTheDocument(); expect(counts['POST /api/cadernos']).toBe(1)
  })
})
