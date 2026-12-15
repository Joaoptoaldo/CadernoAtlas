import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CadernosPage from '../../../src/CadernoAtlas.Web/src/pages/CadernosPage'
import AnotacaoMarkdown from '../../../src/CadernoAtlas.Web/src/features/study-notebooks/AnotacaoMarkdown'
import { MarkdownManager } from '../../../src/CadernoAtlas.Web/node_modules/@tiptap/markdown/dist/index.js'
import { btn, click, dialogClick, expectNoText, expectText, gate, set as change } from '../helpers/ui.js'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const caderno = { id: 1, titulo: 'Matemática', descricao: 'Funções', criadoEm: '2026-12-01T10:00:00Z' }
const cadernoHistoria = { id: 2, titulo: 'História', descricao: null, criadoEm: '2026-12-01T10:00:00Z' }
const secaoAlgebra = { id: 10, cadernoId: 1, titulo: 'Álgebra', criadoEm: '2026-12-01T10:00:00Z',
  atualizadoEm: '2026-12-01T10:00:00Z', quantidadeAnotacoes: 1 }
const secaoGeo = { id: 11, cadernoId: 1, titulo: 'Geometria', criadoEm: '2026-12-01T10:00:00Z',
  atualizadoEm: '2026-12-01T10:00:00Z', quantidadeAnotacoes: 0 }
const anotacao = { id: 100, cadernoId: 1, secaoCadernoId: 10, titulo: 'Funções afins',
  criadoEm: '2026-12-01T10:00:00Z', atualizadoEm: '2026-12-02T10:00:00Z',
  conteudoMarkdown: '# Funções afins\n\n  espaços preservados\n- item' }

// Servidor em memória das rotas de cadernos/seções/anotações.
// intercept(ctx) pode retornar 'network' (falha sem resposta),
// { status, data } (resposta forçada) ou undefined (fluxo normal).
function setupApi({ cadernos = [caderno], secoes = [secaoAlgebra, secaoGeo], anotacoes = [anotacao], intercept } = {}) {
  let secoesData = [...secoes]
  let anotacoesData = [...anotacoes]
  const counts = {}
  const json = (payload, status = 200) =>
    ({ ok: status >= 200 && status < 300, status, json: async () => payload })
  const fetchMock = vi.fn(async (input, init = {}) => {
    const path = String(input)
    const method = init.method ?? 'GET'
    const body = init.body ? JSON.parse(init.body) : null
    const key = `${method} ${path}`
    counts[key] = (counts[key] ?? 0) + 1
    const applyCreate = () => {
      const created = { id: Math.max(0, ...secoesData.map((s) => s.id)) + 1, cadernoId: 1,
        titulo: body.titulo, criadoEm: '2026-12-03T10:00:00Z',
        atualizadoEm: '2026-12-03T10:00:00Z', quantidadeAnotacoes: 0 }
      secoesData = [...secoesData, created]
      return created
    }
    const applyDelete = (id) => {
      secoesData = secoesData.filter((secao) => secao.id !== id)
    }
    const applyCreateAnotacao = () => {
      const created = { id: Math.max(0, ...anotacoesData.map((a) => a.id)) + 1,
        cadernoId: 1, secaoCadernoId: Number(path.split('/')[5]),
        titulo: body.titulo, conteudoMarkdown: body.conteudoMarkdown,
        criadoEm: '2026-12-03T10:00:00Z', atualizadoEm: '2026-12-03T10:00:00Z' }
      anotacoesData = [...anotacoesData, created]
      return created
    }
    const applyDeleteAnotacao = (id) => {
      anotacoesData = anotacoesData.filter((a) => a.id !== id)
    }
    const forced = intercept?.({ method, path, body, counts, applyCreate, applyDelete, applyCreateAnotacao, applyDeleteAnotacao })
    if (forced === 'network') throw new TypeError('Failed to fetch')
    if (forced && typeof forced.then === 'function') return forced
    if (forced) return json(forced.data, forced.status)

    if (method === 'GET' && path === '/api/cadernos') return json(cadernos)
    const secoesMatch = path.match(/^\/api\/cadernos\/(\d+)\/secoes$/)
    const secaoMatch = path.match(/^\/api\/cadernos\/(\d+)\/secoes\/(\d+)$/)
    const anotacoesMatch = path.match(/^\/api\/cadernos\/(\d+)\/secoes\/(\d+)\/anotacoes$/)
    const anotacaoMatch = path.match(/^\/api\/cadernos\/(\d+)\/secoes\/(\d+)\/anotacoes\/(\d+)$/)
    const findSecao = (id) => secoesData.find((s) => s.id === id)

    if (secoesMatch && method === 'GET') return json(secoesData)
    if (secoesMatch && method === 'POST') {
      if (!body?.titulo || body.titulo.trim().length < 2) {
        return json({ errors: { Titulo: ['Título inválido.'] } }, 400)
      }
      return json(applyCreate(), 201)
    }
    if (secaoMatch && method === 'GET') {
      const found = findSecao(Number(secaoMatch[2]))
      return found ? json(found) : json({ title: 'Seção não encontrada.' }, 404)
    }
    if (secaoMatch && method === 'PUT') {
      const id = Number(secaoMatch[2])
      if (!findSecao(id)) return json({ title: 'Seção não encontrada.' }, 404)
      secoesData = secoesData.map((s) => (s.id === id ? { ...s, titulo: body.titulo } : s))
      return json(findSecao(id))
    }
    if (secaoMatch && method === 'DELETE') {
      const id = Number(secaoMatch[2])
      if (!findSecao(id)) return json({ title: 'Seção não encontrada.' }, 404)
      secoesData = secoesData.filter((s) => s.id !== id)
      return json(null, 204)
    }
    if (anotacoesMatch && method === 'GET') {
      const secaoId = Number(anotacoesMatch[2])
      if (!findSecao(secaoId)) return json({ title: 'Seção não encontrada.' }, 404)
      return json(anotacoesData.filter((a) => a.secaoCadernoId === secaoId)
        .map(({ conteudoMarkdown, ...resumo }) => resumo))
    }
    if (anotacoesMatch && method === 'POST') {
      if (!findSecao(Number(anotacoesMatch[2]))) return json({ title: 'Seção não encontrada.' }, 404)
      return json(applyCreateAnotacao(), 201)
    }
    if (anotacaoMatch && method === 'GET') {
      const found = anotacoesData.find((a) => a.id === Number(anotacaoMatch[3])
        && a.secaoCadernoId === Number(anotacaoMatch[2]))
      return found ? json(found) : json({ title: 'Anotação não encontrada.' }, 404)
    }
    if (anotacaoMatch && method === 'PUT') {
      const id = Number(anotacaoMatch[3])
      const found = anotacoesData.find((a) => a.id === id
        && a.secaoCadernoId === Number(anotacaoMatch[2]))
      if (!found) return json({ title: 'Anotação não encontrada.' }, 404)
      anotacoesData = anotacoesData.map((a) => (a.id === id
        ? { ...a, titulo: body.titulo, conteudoMarkdown: body.conteudoMarkdown } : a))
      return json(anotacoesData.find((a) => a.id === id))
    }
    if (anotacaoMatch && method === 'DELETE') {
      const id = Number(anotacaoMatch[3])
      if (!anotacoesData.some((a) => a.id === id)) {
        return json({ title: 'Anotação não encontrada.' }, 404)
      }
      applyDeleteAnotacao(id)
      return json(null, 204)
    }
    return json({ title: 'Rota não configurada.' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { counts }
}

async function actRelease(release) {
  await act(async () => { release() })
}

async function openWorkspace() {
  render(<CadernosPage active />)
  await screen.findByText('Matemática')
  click('Abrir conteúdo do caderno Matemática (ID 1)')
  await screen.findByRole('heading', { name: 'Seções' })
}

describe('workspace de conteúdo dos cadernos (página e hooks reais)', () => {
  it('abre conteúdo, navega seção → anotação em leitura e volta preservando contexto', async () => {
    const { counts } = setupApi()
    await openWorkspace()
    await screen.findByText('Álgebra')
    expectText('1 anotação')
    click('Abrir seção Álgebra (ID 10)')
    await screen.findByText('Funções afins')
    expect(counts['GET /api/cadernos/1/secoes/10/anotacoes/100']).toBeUndefined()
    click('Abrir anotação Funções afins (ID 100)')
    // Leitura formatada: o título Markdown vira heading, sem o '#'.
    await screen.findByRole('heading', { name: 'Funções afins', level: 1 })
    await screen.findByText(/espaços preservados/)
    click('Voltar aos cadernos')
    await screen.findByRole('heading', { name: 'Cadernos cadastrados' })
    click('Abrir conteúdo do caderno Matemática (ID 1)')
    await screen.findByText(/espaços preservados/)
    expect(screen.getByRole('button', { name: 'Abrir seção Álgebra (ID 10)' }))
      .toHaveAttribute('aria-pressed', 'true')
  })

  it('CRUD de seções com confirmação de cascata e quantidade', async () => {
    const { counts } = setupApi()
    await openWorkspace()
    await screen.findByText('Geometria')
    click('Cadastrar seção')
    change('Título da seção', 'Trigonometria')
    click('Cadastrar nova seção')
    await screen.findByText('Seção cadastrada.')
    await screen.findByText('Trigonometria')
    expect(counts['POST /api/cadernos/1/secoes']).toBe(1)
    click('Renomear seção Geometria (ID 11)')
    change('Título da seção', 'Geometria plana')
    click('Salvar alterações')
    await screen.findByText('Geometria plana')
    expect(counts['PUT /api/cadernos/1/secoes/11']).toBe(1)
    click('Excluir seção Álgebra (ID 10)')
    expect(screen.getByRole('dialog', { name: 'Excluir seção' }))
      .toHaveTextContent(/Todas as anotações desta seção também serão excluídas \(1 anotação\)/)
    dialogClick('Excluir seção', 'Excluir seção')
    await screen.findByText('Seção excluída.')
    await waitFor(() => expectNoText('Álgebra'))
    expect(counts['DELETE /api/cadernos/1/secoes/10']).toBe(1)
  })

  it('validação local e 400 da API não criam seção', async () => {
    const { counts } = setupApi({
      intercept: ({ method, path }) => (method === 'POST' && path.endsWith('/secoes')
        ? { status: 400, data: { errors: { Titulo: ['Título rejeitado pela API.'] } } }
        : undefined),
    })
    await openWorkspace()
    await screen.findByText('Álgebra')
    click('Cadastrar seção')
    change('Título da seção', 'A')
    click('Cadastrar nova seção')
    expectText(/no mínimo 2 e no máximo 150/)
    expect(counts['POST /api/cadernos/1/secoes']).toBeUndefined()
    change('Título da seção', 'Nova seção')
    click('Cadastrar nova seção')
    await screen.findByText('Título rejeitado pela API.')
    expect(counts['POST /api/cadernos/1/secoes']).toBe(1)
  })

  it('POST incerto aplicado: reconcilia sem repetir e aceita por decisão explícita', async () => {
    let attempts = 0
    const { counts } = setupApi({
      intercept: ({ method, path, applyCreate }) => {
        if (method !== 'POST' || !path.endsWith('/secoes') || ++attempts > 1) return undefined
        applyCreate()
        return 'network'
      },
    })
    await openWorkspace()
    await screen.findByText('Álgebra')
    click('Cadastrar seção')
    change('Título da seção', 'Probabilidade')
    click('Cadastrar nova seção')
    await screen.findByText(/Não foi possível confirmar o resultado do cadastro/)
    click('Consultar antes de decidir')
    await screen.findByText('Registro encontrado')
    click('Usar este cadastro existente')
    dialogClick('Usar cadastro existente', 'Usar este cadastro')
    await screen.findByText(/Você optou por utilizar o registro existente/)
    await screen.findByText('Probabilidade')
    // Correspondência aceita já vem selecionada, como cadastro confirmado.
    expect(btn('Abrir seção Probabilidade (ID 12)'))
      .toHaveAttribute('aria-pressed', 'true')
    expect(counts['POST /api/cadernos/1/secoes']).toBe(1)
  })

  it('mutação confirmada com lista indisponível gera aviso de sincronização sem repetir', async () => {
    let listCalls = 0
    const { counts } = setupApi({
      intercept: ({ method, path }) => {
        if (method === 'GET' && path === '/api/cadernos/1/secoes' && ++listCalls > 2) {
          return { status: 503, data: { detail: 'Lista indisponível.' } }
        }
        return undefined
      },
    })
    await openWorkspace()
    await screen.findByText('Álgebra')
    click('Cadastrar seção')
    change('Título da seção', 'Estatística')
    click('Cadastrar nova seção')
    await screen.findByText('Operação realizada, lista não atualizada')
    expect(counts['POST /api/cadernos/1/secoes']).toBe(1)
  })

  it('404 ao consultar anotações de seção removida mostra erro contextualizado', async () => {
    setupApi({
      intercept: ({ method, path }) => (method === 'GET' && path.endsWith('/anotacoes')
        ? { status: 404, data: { title: 'Seção não encontrada.' } }
        : undefined),
    })
    await openWorkspace()
    await screen.findByText('Álgebra')
    click('Abrir seção Álgebra (ID 10)')
    await screen.findByText('Não foi possível carregar as anotações')
    expectText('Seção não encontrada.')
  })

  it('estados vazios de seções e anotações', async () => {
    setupApi({ secoes: [secaoGeo], anotacoes: [] })
    await openWorkspace()
    await screen.findByText('Geometria')
    expectText('Nenhuma seção selecionada')
    click('Abrir seção Geometria (ID 11)')
    await screen.findByText('Nenhuma anotação nesta seção')
  })

  it('operação de seção em envio trava abrir outro e editar/excluir o aberto (B1)', async () => {
    const [pending, release] = gate()
    setupApi({
      cadernos: [caderno, cadernoHistoria],
      intercept: ({ method, path, applyCreate }) => {
        if (method !== 'POST' || !path.endsWith('/secoes')) return undefined
        const created = applyCreate()
        return pending.then(() => ({
          ok: true, status: 201, json: async () => created,
        }))
      },
    })
    await openWorkspace()
    await screen.findByText('Álgebra')
    click('Cadastrar seção')
    change('Título da seção', 'Probabilidade')
    click('Cadastrar nova seção')
    // POST ainda em voo: voltar não pode liberar troca nem exclusão do aberto.
    click('Voltar aos cadernos')
    await screen.findByRole('heading', { name: 'Cadernos cadastrados' })
    expect(btn('Abrir conteúdo do caderno História (ID 2)')).toBeDisabled()
    expect(btn('Editar caderno Matemática (ID 1)')).toBeDisabled()
    expect(btn('Excluir caderno Matemática (ID 1)')).toBeDisabled()
    expect(btn('Abrir conteúdo do caderno Matemática (ID 1)')).toBeEnabled()
    await actRelease(release)
    await waitFor(() =>
      expect(btn('Abrir conteúdo do caderno História (ID 2)')).toBeEnabled())
    expect(btn('Excluir caderno Matemática (ID 1)')).toBeEnabled()
  })

  it('incerteza de seção trava a listagem e reabrir o mesmo preserva o acompanhamento (B1)', async () => {
    setupApi({
      cadernos: [caderno, cadernoHistoria],
      intercept: ({ method, path }) => (method === 'POST' && path.endsWith('/secoes')
        ? 'network'
        : undefined),
    })
    await openWorkspace()
    await screen.findByText('Álgebra')
    click('Cadastrar seção')
    change('Título da seção', 'Probabilidade')
    click('Cadastrar nova seção')
    await screen.findByText(/Não foi possível confirmar o resultado do cadastro/)
    click('Voltar aos cadernos')
    await screen.findByRole('heading', { name: 'Cadernos cadastrados' })
    expect(btn('Abrir conteúdo do caderno História (ID 2)')).toBeDisabled()
    expect(btn('Editar caderno Matemática (ID 1)')).toBeDisabled()
    expect(btn('Excluir caderno Matemática (ID 1)')).toBeDisabled()
    click('Abrir conteúdo do caderno Matemática (ID 1)')
    await screen.findByText(/Não foi possível confirmar o resultado do cadastro/)
  })

  it('modal de exclusão fica aberto com busy até assentar e o foco vai ao título (I2/I3)', async () => {
    const [pending, release] = gate()
    setupApi({
      intercept: ({ method, path }) => {
        if (method !== 'DELETE' || !path.endsWith('/secoes/11')) return undefined
        return pending.then(() => ({ ok: true, status: 204, json: async () => null }))
      },
    })
    await openWorkspace()
    await screen.findByText('Geometria')
    click('Excluir seção Geometria (ID 11)')
    dialogClick('Excluir seção', 'Excluir seção')
    // Durante o DELETE o modal continua aberto, processando e sem cancelar.
    const dialog = screen.getByRole('dialog', { name: 'Excluir seção' })
    expect(dialog).toHaveTextContent('Processando…')
    expect(btn('Cancelar', dialog)).toBeDisabled()
    await actRelease(release)
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Excluir seção' })).not.toBeInTheDocument())
    await waitFor(() =>
      expect(document.activeElement?.id).toBe('study-notebooks-workspace-title'))
  })

  it('foco ao fechar formulário e ao voltar à listagem (I3)', async () => {
    setupApi()
    await openWorkspace()
    await screen.findByText('Álgebra')
    click('Cadastrar seção')
    click('Cancelar')
    expect(document.activeElement?.id).toBe('study-notebooks-workspace-title')
    click('Voltar aos cadernos')
    await waitFor(() =>
      expect(document.activeElement?.id).toBe('study-notebooks-panel-title'))
  })

  it('excluir seção selecionada com refresh falho limpa a seleção, sem consultar a removida (I4)', async () => {
    let deleted = false
    const { counts } = setupApi({
      intercept: ({ method, path }) => {
        if (method === 'DELETE' && path.endsWith('/secoes/10')) deleted = true
        if (deleted && method === 'GET' && path === '/api/cadernos/1/secoes') {
          return { status: 503, data: { detail: 'Lista indisponível.' } }
        }
        return undefined
      },
    })
    await openWorkspace()
    await screen.findByText('Álgebra')
    click('Abrir seção Álgebra (ID 10)')
    await screen.findByText('Funções afins')
    const anotacoesCalls = counts['GET /api/cadernos/1/secoes/10/anotacoes']
    click('Excluir seção Álgebra (ID 10)')
    dialogClick('Excluir seção', 'Excluir seção')
    await screen.findByText('Operação realizada, lista não atualizada')
    await screen.findByText('Nenhuma seção selecionada')
    expect(counts['GET /api/cadernos/1/secoes/10/anotacoes']).toBe(anotacoesCalls)
    expect(counts['DELETE /api/cadernos/1/secoes/10']).toBe(1)
  })

  it('reconciliação de cadastro com caderno removido resolve como não encontrado (I5)', async () => {
    let postAttempted = false
    setupApi({
      intercept: ({ method, path }) => {
        if (method === 'POST' && path.endsWith('/secoes')) {
          postAttempted = true
          return 'network'
        }
        if (postAttempted && method === 'GET' && path === '/api/cadernos/1/secoes') {
          return { status: 404, data: { title: 'Caderno não encontrado.' } }
        }
        return undefined
      },
    })
    await openWorkspace()
    await screen.findByText('Álgebra')
    click('Cadastrar seção')
    change('Título da seção', 'Probabilidade')
    click('Cadastrar nova seção')
    await screen.findByText(/Não foi possível confirmar o resultado do cadastro/)
    click('Consultar antes de decidir')
    await screen.findByText(/O caderno de estudo não foi encontrado/)
    expect(screen.queryByRole('button', { name: 'Consultar antes de decidir' }))
      .not.toBeInTheDocument()
  })

  it('reconciliação confirma exclusão de outra seção e preserva a seleção atual', async () => {
    setupApi({
      intercept: ({ method, path, applyDelete }) => {
        // DELETE aplicado no servidor, mas a resposta se perde.
        if (method === 'DELETE' && path.endsWith('/secoes/11')) {
          applyDelete(11)
          return 'network'
        }
        return undefined
      },
    })
    await openWorkspace()
    await screen.findByText('Geometria')
    click('Abrir seção Álgebra (ID 10)')
    await screen.findByText('Funções afins')
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText(/espaços preservados/)
    click('Excluir seção Geometria (ID 11)')
    dialogClick('Excluir seção', 'Excluir seção')
    await screen.findByText(/Resultado da exclusão ainda não confirmado/)
    click('Consultar antes de decidir')
    await screen.findByText(/Exclusão confirmada: a seção não existe mais/)
    await waitFor(() => expectNoText('Geometria'))
    // Álgebra continua selecionada, com o detalhe da anotação visível.
    expect(screen.getByRole('button', { name: 'Abrir seção Álgebra (ID 10)' }))
      .toHaveAttribute('aria-pressed', 'true')
    expectText(/espaços preservados/)
  })

  it('excluir normalmente a seção selecionada limpa seleção e detalhe', async () => {
    setupApi()
    await openWorkspace()
    await screen.findByText('Álgebra')
    click('Abrir seção Álgebra (ID 10)')
    await screen.findByText('Funções afins')
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText(/espaços preservados/)
    click('Excluir seção Álgebra (ID 10)')
    dialogClick('Excluir seção', 'Excluir seção')
    await screen.findByText('Seção excluída.')
    await screen.findByText('Nenhuma seção selecionada')
    expectNoText(/espaços preservados/)
    expect(screen.getByRole('button', { name: 'Abrir seção Geometria (ID 11)' }))
      .toHaveAttribute('aria-pressed', 'false')
  })

  it('manter seção selecionada com consulta 404 confirma exclusão e limpa a seleção', async () => {
    let individualGets = 0
    setupApi({
      intercept: ({ method, path }) => {
        // DELETE sem resposta e sem aplicar: a seção ainda existe na
        // reconciliação, mas some antes da decisão de manter.
        if (method === 'DELETE' && path.endsWith('/secoes/10')) return 'network'
        if (method === 'GET' && path === '/api/cadernos/1/secoes/10'
          && ++individualGets > 1) {
          return { status: 404, data: { title: 'Seção não encontrada.' } }
        }
        // Lista indisponível após a decisão: a limpeza não pode
        // depender do refresh remover a seção da lista.
        if (individualGets > 1 && method === 'GET'
          && path === '/api/cadernos/1/secoes') {
          return { status: 503, data: { detail: 'Lista indisponível.' } }
        }
        return undefined
      },
    })
    await openWorkspace()
    await screen.findByText('Álgebra')
    click('Abrir seção Álgebra (ID 10)')
    await screen.findByText('Funções afins')
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText(/espaços preservados/)
    click('Excluir seção Álgebra (ID 10)')
    dialogClick('Excluir seção', 'Excluir seção')
    await screen.findByText(/Resultado da exclusão ainda não confirmado/)
    click('Consultar antes de decidir')
    await screen.findByText(/A seção ainda existe/)
    click('Manter seção')
    dialogClick('Manter seção', 'Manter seção')
    // Exclusão confirmada, mas a lista não sincronizou.
    await screen.findByText('Operação realizada, lista não atualizada')
    await screen.findByText('Nenhuma seção selecionada')
    expectNoText(/espaços preservados/)
  })

  it('detalhe preservado com aviso de desatualizado ao reabrir com 5xx; tentar novamente recupera', async () => {
    let detailFails = false
    setupApi({
      intercept: ({ method, path }) => (detailFails && method === 'GET'
        && path.endsWith('/anotacoes/100')
        ? { status: 503, data: { detail: 'Detalhe indisponível.' } }
        : undefined),
    })
    const { rerender } = render(<CadernosPage active />)
    await screen.findByText('Matemática')
    click('Abrir conteúdo do caderno Matemática (ID 1)')
    await screen.findByText('Álgebra')
    click('Abrir seção Álgebra (ID 10)')
    await screen.findByText('Funções afins')
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText(/espaços preservados/)
    // Workspace desativado e reaberto com a consulta do detalhe falhando.
    rerender(<CadernosPage active={false} />)
    detailFails = true
    rerender(<CadernosPage active />)
    await screen.findByText('A anotação pode estar desatualizada')
    expectText('Detalhe indisponível.')
    expectText(/espaços preservados/)
    detailFails = false
    click('Tentar novamente')
    await waitFor(() => expectNoText('A anotação pode estar desatualizada'))
    expectText(/espaços preservados/)
  })

  it('formulário de seção alterado trava abrir outro caderno; salvar ou cancelar libera', async () => {
    setupApi({ cadernos: [caderno, cadernoHistoria] })
    await openWorkspace()
    await screen.findByText('Álgebra')
    // Formulário intocado não bloqueia a troca.
    click('Cadastrar seção')
    click('Voltar aos cadernos')
    await screen.findByRole('heading', { name: 'Cadernos cadastrados' })
    expect(btn('Abrir conteúdo do caderno História (ID 2)')).toBeEnabled()
    click('Abrir conteúdo do caderno Matemática (ID 1)')
    await screen.findByLabelText('Título da seção')
    // Com rascunho, outro caderno trava e o aviso aparece na listagem.
    change('Título da seção', 'Probabilidade')
    click('Voltar aos cadernos')
    await screen.findByText(/Há alterações não salvas no formulário/)
    expect(btn('Abrir conteúdo do caderno História (ID 2)')).toBeDisabled()
    expect(btn('Editar caderno Matemática (ID 1)')).toBeDisabled()
    expect(btn('Excluir caderno Matemática (ID 1)')).toBeDisabled()
    // Reabrir o mesmo caderno preserva o rascunho; cancelar libera.
    click('Abrir conteúdo do caderno Matemática (ID 1)')
    expect(screen.getByLabelText('Título da seção')).toHaveValue('Probabilidade')
    click('Cancelar')
    click('Voltar aos cadernos')
    await waitFor(() =>
      expect(btn('Abrir conteúdo do caderno História (ID 2)')).toBeEnabled())
    // Salvar também libera a navegação.
    click('Abrir conteúdo do caderno Matemática (ID 1)')
    await screen.findByText('Álgebra')
    click('Cadastrar seção')
    change('Título da seção', 'Probabilidade')
    click('Cadastrar nova seção')
    await screen.findByText('Seção cadastrada.')
    click('Voltar aos cadernos')
    await waitFor(() =>
      expect(btn('Abrir conteúdo do caderno História (ID 2)')).toBeEnabled())
  })
})

describe('anotações e editor Markdown (Entrega 3)', () => {
  async function openSecao() {
    await openWorkspace()
    await screen.findByText('Álgebra')
    click('Abrir seção Álgebra (ID 10)')
    await screen.findByText('Funções afins')
  }

  it('botão de cadastrar anotação visível desabilitado sem seção e habilita ao selecionar', async () => {
    setupApi()
    await openWorkspace()
    await screen.findByText('Álgebra')
    // Sem seção selecionada a ação existe, desabilitada, com a dica.
    expect(btn('Cadastrar anotação')).toBeDisabled()
    expectText('Selecione uma seção para cadastrar anotações.')
    expectText(/Clique no título de uma seção/)
    click('Abrir seção Álgebra (ID 10)')
    await screen.findByText('Funções afins')
    await waitFor(() => expect(btn('Cadastrar anotação')).toBeEnabled())
  })

  it('cadastrar seção seleciona a nova e libera cadastrar anotação sem clique intermediário', async () => {
    setupApi()
    await openWorkspace()
    await screen.findByText('Álgebra')
    click('Cadastrar seção')
    change('Título da seção', 'Trigonometria')
    click('Cadastrar nova seção')
    await screen.findByText('Seção cadastrada.')
    expect(await screen.findByRole('button', { name: 'Abrir seção Trigonometria (ID 12)' }))
      .toHaveAttribute('aria-pressed', 'true')
    await screen.findByText('Nenhuma anotação nesta seção')
    await waitFor(() => expect(btn('Cadastrar anotação')).toBeEnabled())
  })

  it('edição intocada fecha ao trocar de seção sem enviar PUT para a seção nova (M1)', async () => {
    const { counts } = setupApi()
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText(/espaços preservados/)
    click('Editar anotação Funções afins (ID 100)')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/)).toBeInTheDocument()
    // Sem digitar nada, trocar de seção fecha o formulário em vez
    // de mantê-lo mirando a seção nova com o ID antigo.
    click('Abrir seção Geometria (ID 11)')
    await screen.findByText('Nenhuma anotação nesta seção')
    expect(screen.queryByLabelText(/Conteúdo (em Markdown|da anotação)/)).toBeNull()
    expect(counts['PUT /api/cadernos/1/secoes/11/anotacoes/100']).toBeUndefined()
    expect(counts['PUT /api/cadernos/1/secoes/10/anotacoes/100']).toBeUndefined()
  })

  it('cria anotação preservando o Markdown exatamente e seleciona a criada', async () => {
    const bodies = []
    const { counts } = setupApi({
      intercept: ({ method, path, body }) => {
        if (method === 'POST' && path.endsWith('/anotacoes')) bodies.push(body)
      },
    })
    await openSecao()
    click('Cadastrar anotação')
    change('Título da anotação', '  Limites  ')
    change(/Conteúdo (em Markdown|da anotação)/, '  # Limites\n\n\tcódigo  \n')
    click('Cadastrar nova anotação')
    await screen.findByText('Anotação cadastrada.')
    expect(bodies).toEqual([
      { titulo: 'Limites', conteudoMarkdown: '  # Limites\n\n\tcódigo  \n' },
    ])
    expect(counts['POST /api/cadernos/1/secoes/10/anotacoes']).toBe(1)
    // Criada selecionada: detalhe consultado sob demanda.
    await screen.findByText(/código/)
    expect(btn('Abrir anotação Limites (ID 101)'))
      .toHaveAttribute('aria-pressed', 'true')
  })

  it('valida título e conteúdo em code points sem enviar', async () => {
    const { counts } = setupApi()
    await openSecao()
    click('Cadastrar anotação')
    change('Título da anotação', '😀')
    change(/Conteúdo (em Markdown|da anotação)/, '   ')
    click('Cadastrar nova anotação')
    await screen.findByText(/mínimo 2 e no máximo 150/)
    expectText(/não pode ficar vazio/)
    expect(counts['POST /api/cadernos/1/secoes/10/anotacoes']).toBeUndefined()
    // Dois emojis = 2 code points: título válido.
    change('Título da anotação', '😀😀')
    change(/Conteúdo (em Markdown|da anotação)/, 'texto')
    click('Cadastrar nova anotação')
    await screen.findByText('Anotação cadastrada.')
  })

  it('edita e exclui a anotação selecionada com confirmação', async () => {
    const { counts } = setupApi()
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText(/espaços preservados/)
    click('Editar anotação Funções afins (ID 100)')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/))
      .toHaveValue('# Funções afins\n\n  espaços preservados\n- item')
    change(/Conteúdo (em Markdown|da anotação)/, '# Novo\n\n  mantém espaços  ')
    click('Salvar alterações')
    await screen.findByText('Anotação atualizada.')
    expect((await screen.findAllByText(/mantém espaços/)).length).toBeGreaterThan(0)
    expect(counts['PUT /api/cadernos/1/secoes/10/anotacoes/100']).toBe(1)
    click('Excluir anotação Funções afins (ID 100)')
    dialogClick('Excluir anotação', 'Excluir anotação')
    await screen.findByText('Anotação excluída.')
    await screen.findByText('Nenhuma anotação nesta seção')
    expect(counts['DELETE /api/cadernos/1/secoes/10/anotacoes/100']).toBe(1)
  })

  it('rascunho trava trocar de seção/anotação e cancelar pede confirmação', async () => {
    setupApi()
    await openSecao()
    click('Cadastrar anotação')
    change(/Conteúdo (em Markdown|da anotação)/, '# Rascunho')
    click('Abrir seção Geometria (ID 11)')
    await screen.findByText(/alterações não salvas na anotação/)
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/)).toHaveValue('# Rascunho')
    click('Abrir anotação Funções afins (ID 100)')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/)).toHaveValue('# Rascunho')
    click('Cancelar')
    dialogClick('Descartar alterações', 'Descartar alterações')
    await waitFor(() =>
      expect(screen.queryByLabelText(/Conteúdo (em Markdown|da anotação)/)).toBeNull())
    click('Abrir seção Geometria (ID 11)')
    await screen.findByText('Nenhuma anotação nesta seção')
  })

  it('criação incerta não repete o POST e aceita correspondência explícita', async () => {
    const { counts } = setupApi({
      intercept: ({ method, path, applyCreateAnotacao }) => {
        if (method === 'POST' && path.endsWith('/anotacoes')) {
          applyCreateAnotacao()
          return 'network'
        }
      },
    })
    await openSecao()
    click('Cadastrar anotação')
    change('Título da anotação', 'Limites')
    change(/Conteúdo (em Markdown|da anotação)/, '# Limites')
    click('Cadastrar nova anotação')
    await screen.findByText(/não confirmado/)
    expect(counts['POST /api/cadernos/1/secoes/10/anotacoes']).toBe(1)
    click('Consultar antes de decidir')
    await screen.findByText('Registro encontrado')
    click('Usar este cadastro existente')
    dialogClick('Usar cadastro existente', 'Usar este cadastro')
    await screen.findByText(/optou por utilizar o registro existente/)
    expect(counts['POST /api/cadernos/1/secoes/10/anotacoes']).toBe(1)
    await waitFor(() =>
      expect(btn('Abrir anotação Limites (ID 101)'))
        .toHaveAttribute('aria-pressed', 'true'))
  })

  it('exclusão incerta consulta antes de excluir novamente', async () => {
    let deleteAttempts = 0
    const { counts } = setupApi({
      intercept: ({ method, path }) => {
        if (method === 'DELETE' && path.endsWith('/anotacoes/100')) {
          deleteAttempts += 1
          if (deleteAttempts === 1) return 'network'
        }
      },
    })
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText(/espaços preservados/)
    click('Excluir anotação Funções afins (ID 100)')
    dialogClick('Excluir anotação', 'Excluir anotação')
    await screen.findByText(/Resultado da exclusão ainda não confirmado/)
    expect(counts['DELETE /api/cadernos/1/secoes/10/anotacoes/100']).toBe(1)
    click('Consultar antes de decidir')
    await screen.findByText(/ainda existe/)
    click('Excluir novamente')
    dialogClick('Excluir novamente', 'Excluir novamente')
    await screen.findByText('Anotação excluída.')
    expect(counts['DELETE /api/cadernos/1/secoes/10/anotacoes/100']).toBe(2)
  })

  it('edição com 404 e lista indisponível invalida a seleção sem depender do refresh', async () => {
    let putAttempted = false
    setupApi({
      intercept: ({ method, path }) => {
        if (method === 'PUT' && path.endsWith('/anotacoes/100')) {
          putAttempted = true
          return { status: 404, data: { title: 'Anotação não encontrada.' } }
        }
        // Refresh posterior falha: a lista preserva os dados
        // anteriores, mas a anotação não pode seguir selecionada.
        if (putAttempted && method === 'GET' && path.endsWith('/anotacoes')) {
          return { status: 503, data: { detail: 'Lista indisponível.' } }
        }
        return undefined
      },
    })
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText(/espaços preservados/)
    click('Editar anotação Funções afins (ID 100)')
    change(/Conteúdo (em Markdown|da anotação)/, '# Alterado')
    click('Salvar alterações')
    await screen.findByText(/A anotação, a seção ou o caderno não foi encontrado/)
    await screen.findByText('A lista de anotações pode estar desatualizada')
    expect(btn('Abrir anotação Funções afins (ID 100)'))
      .toHaveAttribute('aria-pressed', 'false')
    expectNoText(/espaços preservados/)
    expect(screen.queryByLabelText(/Conteúdo (em Markdown|da anotação)/)).toBeNull()
  })

  it('edição incerta com consulta individual 404 invalida a seleção na reconciliação', async () => {
    let putAttempted = false
    setupApi({
      intercept: ({ method, path }) => {
        if (method === 'PUT' && path.endsWith('/anotacoes/100')) {
          putAttempted = true
          return 'network'
        }
        if (putAttempted && method === 'GET' && path.endsWith('/anotacoes/100')) {
          return { status: 404, data: { title: 'Anotação não encontrada.' } }
        }
        if (putAttempted && method === 'GET' && path.endsWith('/anotacoes')) {
          return { status: 503, data: { detail: 'Lista indisponível.' } }
        }
        return undefined
      },
    })
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText(/espaços preservados/)
    click('Editar anotação Funções afins (ID 100)')
    change(/Conteúdo (em Markdown|da anotação)/, '# Alterado')
    click('Salvar alterações')
    await screen.findByText(/não confirmado/)
    click('Consultar antes de decidir')
    await screen.findByText(/A anotação, a seção ou o caderno não foi encontrado/)
    expect(btn('Abrir anotação Funções afins (ID 100)'))
      .toHaveAttribute('aria-pressed', 'false')
    expectNoText(/espaços preservados/)
    expect(screen.queryByLabelText(/Conteúdo (em Markdown|da anotação)/)).toBeNull()
  })

  it('validação Unicode do formulário segue o .NET e preserva o Markdown exato', async () => {
    const bodies = []
    const { counts } = setupApi({
      intercept: ({ method, path, body }) => {
        if (method === 'POST' && path.endsWith('/anotacoes')) bodies.push(body)
      },
    })
    await openSecao()
    click('Cadastrar anotação')
    // U+0085 é espaço no .NET: conteúdo só com ele é vazio, mesmo
    // o trim() do JavaScript não o removendo.
    change('Título da anotação', '\u0085Limites\u0085')
    change(/Conteúdo (em Markdown|da anotação)/, '\u0085\u00A0')
    click('Cadastrar nova anotação')
    await screen.findByText(/não pode ficar vazio/)
    expect(counts['POST /api/cadernos/1/secoes/10/anotacoes']).toBeUndefined()
    // U+FEFF não é espaço no .NET: não é aparado do título nem
    // torna o conteúdo vazio; espaços, tab e quebra são exatos.
    change('Título da anotação', '\uFEFFLimites')
    change(/Conteúdo (em Markdown|da anotação)/, '\uFEFF  # Limites\n\n\tcódigo  \n')
    click('Cadastrar nova anotação')
    await screen.findByText('Anotação cadastrada.')
    expect(bodies).toEqual([{ titulo: '\uFEFFLimites',
      conteudoMarkdown: '\uFEFF  # Limites\n\n\tcódigo  \n' }])
  })
})

describe('pré-visualização Markdown das anotações', () => {
  it('renderiza títulos, ênfases, listas, tarefas, tabela, código e links', () => {
    const { container } = render(<AnotacaoMarkdown conteudoMarkdown={[
      '# Título', '', 'Texto com **negrito** e *itálico*.', '',
      '- item um', '- [x] tarefa feita', '- [ ] tarefa pendente', '',
      '1. primeiro', '2. segundo', '', '> citação', '',
      '| Coluna | Valor |', '| --- | --- |', '| a | 1 |', '',
      '```js', 'const x = 1', '```', '',
      '[site](https://example.com) e `codigo`',
    ].join('\n')} />)
    expect(screen.getByRole('heading', { name: 'Título', level: 1 })).toBeTruthy()
    expect(container.querySelector('strong')?.textContent).toBe('negrito')
    expect(container.querySelector('em')?.textContent).toBe('itálico')
    expect(screen.getByText('item um')).toBeTruthy()
    const tarefas = container.querySelectorAll('input[type="checkbox"]')
    expect(tarefas).toHaveLength(2)
    expect(tarefas[0].checked).toBe(true)
    expect(tarefas[1].checked).toBe(false)
    expect(screen.getByText('primeiro')).toBeTruthy()
    expect(container.querySelector('blockquote')?.textContent).toContain('citação')
    expect(screen.getByRole('table')).toBeTruthy()
    expect(screen.getByText('Coluna')).toBeTruthy()
    expect(container.querySelector('pre code')?.textContent).toContain('const x = 1')
    const link = screen.getByRole('link', { name: 'site' })
    expect(link).toHaveAttribute('href', 'https://example.com')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('não interpreta HTML arbitrário nem protocolos perigosos', () => {
    const { container } = render(<AnotacaoMarkdown conteudoMarkdown={[
      '<script>alert(1)</script>', '',
      '<img src=x onerror=alert(1)>', '',
      '[clique](javascript:alert(1))', '',
      '[dados](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
    ].join('\n')} />)
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    for (const link of container.querySelectorAll('a')) {
      expect(link.getAttribute('href') ?? '').not.toMatch(/^(javascript|data):/i)
    }
  })

  it('alterna editor visual/Markdown preservando rascunho e envia Markdown exato', async () => {
    const bodies = []
    const { counts } = setupApi({ intercept: ({ method, path, body }) => {
      if (method === 'POST' && path.endsWith('/anotacoes')) bodies.push(body)
    } })
    await openWorkspace()
    click('Abrir seção Álgebra (ID 10)')
    await screen.findByText('Funções afins')
    click('Cadastrar anotação')
    change('Título da anotação', 'Resumo')
    const markdown = '# Resumo\n\n- **ponto**  \n'
    click('Editar Markdown diretamente')
    change(/Conteúdo (em Markdown|da anotação)/, markdown)
    const antes = { ...counts }
    click('Editor visual do conteúdo')
    await screen.findByRole('heading', { name: 'Resumo', level: 1 })
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/)).toHaveValue(markdown)
    click('Editar Markdown diretamente')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/)).toHaveValue(markdown)
    click('Editor visual do conteúdo')
    click('Editar Markdown diretamente')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/)).toHaveValue(markdown)
    expect(counts).toEqual(antes)
    click('Cadastrar nova anotação')
    await screen.findByText('Anotação cadastrada.')
    expect(bodies).toEqual([{ titulo: 'Resumo', conteudoMarkdown: markdown }])
  })
})

describe('editor visual de anotações (Tiptap)', () => {
  async function openSecao() {
    await openWorkspace()
    click('Abrir seção Álgebra (ID 10)')
    await screen.findByText('Funções afins')
  }

  it('abre anotação antiga no editor visual sem marcar rascunho nem regenerar o Markdown', async () => {
    const bodies = []
    setupApi({ intercept: ({ method, path, body }) => {
      if (method === 'PUT') bodies.push(body)
    } })
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText(/espaços preservados/)
    click('Editar anotação Funções afins (ID 100)')
    // Editor visual é o padrão e mostra o conteúdo formatado.
    expect(screen.getByLabelText('Editor visual do conteúdo'))
      .toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('toolbar', { name: 'Formatação do conteúdo' }))
      .toBeInTheDocument()
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/))
      .toHaveValue('# Funções afins\n\n  espaços preservados\n- item')
    // Alternar sem editar não altera o Markdown original.
    click('Editar Markdown diretamente')
    click('Editor visual do conteúdo')
    click('Editar Markdown diretamente')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/))
      .toHaveValue('# Funções afins\n\n  espaços preservados\n- item')
    // Salvar sem alterações envia o Markdown exatamente como estava.
    click('Salvar alterações')
    await screen.findByText('Anotação atualizada.')
    expect(bodies).toEqual([{ titulo: 'Funções afins',
      conteudoMarkdown: '# Funções afins\n\n  espaços preservados\n- item' }])
  })

  it('aplica formatação visual e persiste Markdown equivalente', async () => {
    const user = userEvent.setup()
    const bodies = []
    setupApi({ intercept: ({ method, path, body }) => {
      if (method === 'POST' && path.endsWith('/anotacoes')) bodies.push(body)
    } })
    await openSecao()
    click('Cadastrar anotação')
    change('Título da anotação', 'Visual')
    const editor = screen.getByLabelText('Editor visual do conteúdo da anotação')
    await user.click(editor)
    await user.type(editor, 'abc')
    const range = document.createRange()
    range.selectNodeContents(editor)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    await user.click(btn('Negrito'))
    click('Editar Markdown diretamente')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/).value)
      .toContain('**abc**')
    click('Cadastrar nova anotação')
    await screen.findByText('Anotação cadastrada.')
    expect(bodies[0].conteudoMarkdown).toContain('**abc**')
  })

  it('insere tabela e lista de tarefas pela barra e gera Markdown GFM', async () => {
    const user = userEvent.setup()
    setupApi()
    await openSecao()
    click('Cadastrar anotação')
    change('Título da anotação', 'Tabela')
    const editor = screen.getByLabelText('Editor visual do conteúdo da anotação')
    await user.click(editor)
    click('Inserir tabela')
    click('Editar Markdown diretamente')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/).value).toContain('|')
    click('Editor visual do conteúdo')
    expect(editor.querySelector('table')).not.toBeNull()
  })

  it('conteúdo GFM existente abre formatado e HTML arbitrário não executa', async () => {
    const gfm = { ...anotacao, conteudoMarkdown:
      '# T\n\n- [x] feita\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n<script>alert(1)</script>' }
    setupApi({ anotacoes: [gfm] })
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText('feita')
    click('Editar anotação Funções afins (ID 100)')
    const editor = screen.getByLabelText('Editor visual do conteúdo da anotação')
    expect(editor.querySelector('table')).not.toBeNull()
    expect(editor.querySelector('script')).toBeNull()
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/).value)
      .toContain('<script>alert(1)</script>')
  })

  it('Markdown incompleto não perde conteúdo ao alternar', async () => {
    setupApi()
    await openSecao()
    click('Cadastrar anotação')
    change('Título da anotação', 'Incompleto')
    change(/Conteúdo (em Markdown|da anotação)/, '**sem fechar e [link](')
    click('Editor visual do conteúdo')
    click('Editar Markdown diretamente')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/))
      .toHaveValue('**sem fechar e [link](')
  })
  it('imagem em Markdown preserva URL, alt e título ao editar no visual; URL perigosa não renderiza (I1)', async () => {
    const user = userEvent.setup()
    const conteudo = '![diagrama](https://example.com/a.png "Titulo")\n\n'
      + 'Texto ![alt](https://example.com/b.png) fim e `&copy;` em código\n\n'
      + '![perigosa](javascript:alert(1))'
    const bodies = []
    setupApi({ anotacoes: [{ ...anotacao, conteudoMarkdown: conteudo }],
      intercept: ({ method, body }) => { if (method === 'PUT') bodies.push(body) } })
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText(/Texto/)
    click('Editar anotação Funções afins (ID 100)')
    const editor = screen.getByLabelText('Editor visual do conteúdo da anotação')
    // Separadores do ProseMirror (átomo inline nas bordas) não são imagens do conteúdo.
    const imagens = editor.querySelectorAll('img:not(.ProseMirror-separator)')
    expect(imagens).toHaveLength(3)
    expect(imagens[0]).toHaveAttribute('src', 'https://example.com/a.png')
    expect(imagens[0]).toHaveAttribute('alt', 'diagrama')
    expect(imagens[0]).toHaveAttribute('title', 'Titulo')
    expect(imagens[1]).toHaveAttribute('src', 'https://example.com/b.png')
    // Protocolo perigoso não vai para o DOM, mas fica no Markdown.
    expect(imagens[2]).not.toHaveAttribute('src')
    // Entidade só dentro de código não gera aviso de conversão.
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
    // Digitar dentro do parágrafo da imagem inline (não só em
    // outro parágrafo) não pode lançar erro nem perder a imagem.
    await user.click(editor)
    const fim = [...editor.querySelectorAll('p')]
      .flatMap((p) => [...p.childNodes])
      .find((node) => node.textContent?.includes('fim'))
    const range = document.createRange()
    range.setStart(fim, fim.textContent.indexOf('fim') + 3)
    range.collapse(true)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))
    await user.keyboard(' editado')
    click('Editar Markdown diretamente')
    const markdown = screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/).value
    expect(markdown).toContain('![diagrama](https://example.com/a.png "Titulo")')
    expect(markdown).toContain('Texto ![alt](https://example.com/b.png) fim editado')
    expect(markdown).toContain('![perigosa](javascript:alert(1))')
    click('Salvar alterações')
    await screen.findByText('Anotação atualizada.')
    expect(bodies[0].conteudoMarkdown)
      .toContain('![diagrama](https://example.com/a.png "Titulo")')
  })

  it('imagem inline em citação e lista é editável; imagem final sozinha e aviso de imagem com link (I1-residual)', async () => {
    const user = userEvent.setup()
    const conteudo = '> Citacao ![alt](https://example.com/c.png) fim\n\n'
      + '- item ![alt2](https://example.com/d.png) fim\n\n'
      + '[![vinculada](https://example.com/e.png)](https://example.com) depois\n\n'
      + '![final](https://example.com/f.png)'
    setupApi({ anotacoes: [{ ...anotacao, conteudoMarkdown: conteudo }] })
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText(/Citacao/)
    click('Editar anotação Funções afins (ID 100)')
    const editor = screen.getByLabelText('Editor visual do conteúdo da anotação')
    // Imagem dentro de link perde o link ao regenerar: aviso antes.
    expect(screen.getByRole('note'))
      .toHaveTextContent(/imagem dentro de link/)
    expect(editor.querySelectorAll('img:not(.ProseMirror-separator)')).toHaveLength(4)
    const digitarApos = async (trecho, texto) => {
      const node = [...editor.querySelectorAll('p, li')]
        .flatMap((el) => [...el.childNodes])
        .find((n) => n.nodeType === 3 && n.textContent?.includes(trecho))
      const range = document.createRange()
      range.setStart(node, node.textContent.indexOf(trecho) + trecho.length)
      range.collapse(true)
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      document.dispatchEvent(new Event('selectionchange'))
      await user.keyboard(texto)
    }
    await user.click(editor)
    await digitarApos('Citacao', ' editada')
    await digitarApos('item', ' editado')
    // Digitar depois da imagem sozinha no fim do documento.
    const imagens = editor.querySelectorAll('img:not(.ProseMirror-separator)')
    const range = document.createRange()
    range.setStartAfter(imagens[imagens.length - 1])
    range.collapse(true)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))
    await user.keyboard(' apos a final')
    click('Editar Markdown diretamente')
    const markdown = screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/).value
    expect(markdown).toContain('> Citacao editada ![alt](https://example.com/c.png) fim')
    expect(markdown).toContain('- item editado ![alt2](https://example.com/d.png) fim')
    expect(markdown).toContain('![vinculada](https://example.com/e.png) depois')
    expect(markdown).toContain('![final](https://example.com/f.png) apos a final')
  })

  it('avisa antes de editar no visual conteúdo com nota de rodapé, entidade e subscrito (I1)', async () => {
    const conteudo = 'Texto [^1] &copy; H~2~O\n\n[^1]: nota'
    setupApi({ anotacoes: [{ ...anotacao, conteudoMarkdown: conteudo }] })
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText(/Texto/)
    click('Editar anotação Funções afins (ID 100)')
    const aviso = screen.getByRole('note')
    expect(aviso).toHaveTextContent(/nota de rodapé/)
    expect(aviso).toHaveTextContent(/entidade HTML/)
    expect(aviso).toHaveTextContent(/subscrito/)
    expect(aviso).toHaveTextContent(/modo Markdown/)
    // No modo Markdown o conteúdo continua exato e sem aviso.
    click('Editar Markdown diretamente')
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/)).toHaveValue(conteudo)
    click('Editor visual do conteúdo')
    expect(screen.getByRole('note')).toBeInTheDocument()
    click('Editar Markdown diretamente')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/)).toHaveValue(conteudo)
  })

  it('toolbar reflete cursor e seleção sem digitar (I2)', async () => {
    const user = userEvent.setup()
    setupApi()
    await openSecao()
    click('Cadastrar anotação')
    change('Título da anotação', 'Toolbar')
    click('Editar Markdown diretamente')
    change(/Conteúdo (em Markdown|da anotação)/, '# Titulo\n\nTexto **negrito** fim')
    click('Editor visual do conteúdo')
    const editor = screen.getByLabelText('Editor visual do conteúdo da anotação')
    await user.click(editor)
    const moverCursor = (node, offset) => {
      const range = document.createRange()
      range.setStart(node, offset)
      range.collapse(true)
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      document.dispatchEvent(new Event('selectionchange'))
    }
    moverCursor(editor.querySelector('strong').firstChild, 2)
    await waitFor(() => expect(btn('Negrito'))
      .toHaveAttribute('aria-pressed', 'true'))
    expect(screen.getByLabelText('Estilo do parágrafo')).toHaveValue('p')
    moverCursor(editor.querySelector('h1').firstChild, 2)
    await waitFor(() => expect(screen.getByLabelText('Estilo do parágrafo'))
      .toHaveValue('h1'))
    expect(btn('Negrito')).toHaveAttribute('aria-pressed', 'false')
    // Sincronização vinda do Markdown limpa o histórico (I3).
    expect(btn('Desfazer')).toBeDisabled()
    expect(btn('Refazer')).toBeDisabled()
  })

  it('desfazer não atravessa a sincronização entre modos (I3)', async () => {
    const user = userEvent.setup()
    setupApi({ anotacoes: [{ ...anotacao, conteudoMarkdown: 'Original' }] })
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText('Original')
    click('Editar anotação Funções afins (ID 100)')
    const editor = screen.getByLabelText('Editor visual do conteúdo da anotação')
    await user.click(editor)
    await user.type(editor, 'editado ')
    click('Editar Markdown diretamente')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/).value)
      .toContain('editado')
    change(/Conteúdo (em Markdown|da anotação)/, 'Editado no modo Markdown')
    click('Editor visual do conteúdo')
    // Fronteira de histórico: nada para desfazer/refazer.
    expect(btn('Desfazer')).toBeDisabled()
    expect(btn('Refazer')).toBeDisabled()
    click('Editar Markdown diretamente')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/))
      .toHaveValue('Editado no modo Markdown')
    // Edição nova no visual desfaz só até o conteúdo sincronizado.
    click('Editor visual do conteúdo')
    await user.click(editor)
    await user.type(editor, '!')
    expect(btn('Desfazer')).toBeEnabled()
    click('Desfazer')
    click('Editar Markdown diretamente')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/))
      .toHaveValue('Editado no modo Markdown')
  })

  it('HTML inline e em bloco bloqueia o visual e preserva o Markdown original', async () => {
    const conteudo = 'Texto <span class="x">inline</span>\n\n<div>\nbloco\n</div>'
    const bodies = []
    const { counts } = setupApi({ anotacoes: [{ ...anotacao, conteudoMarkdown: conteudo }],
      intercept: ({ method, body }) => { if (method === 'PUT') bodies.push(body) } })
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText(/Texto/)
    click('Editar anotação Funções afins (ID 100)')
    // Edição visual bloqueada, com explicação; original acessível
    // e exato no modo Markdown.
    expect(btn('Editor visual do conteúdo')).toBeDisabled()
    expect(screen.getByRole('note')).toHaveTextContent(/HTML arbitrário/)
    expect(screen.getByRole('note')).toHaveTextContent(/bloqueada/)
    expect(screen.getByText('Conteúdo em Markdown')).toBeInTheDocument()
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/))
      .toHaveValue(conteudo)
    click('Editor visual do conteúdo')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/))
      .toHaveValue(conteudo)
    // Salvar sem tocar envia o Markdown original integralmente.
    click('Salvar alterações')
    await screen.findByText('Anotação atualizada.')
    expect(bodies).toEqual([{ titulo: 'Funções afins', conteudoMarkdown: conteudo }])
    expect(counts['PUT /api/cadernos/1/secoes/10/anotacoes/100']).toBe(1)
  })

  it('HTML em código, matemática e autolink não bloqueiam; digitar HTML no Markdown bloqueia', async () => {
    const conteudo = '```html\n<div>codigo</div>\n```\n\n`<span>inline</span>`'
      + ' e a < b e <https://example.com> e <nome@example.com>\n\n'
      + '    <p>indentado</p>'
    setupApi({ anotacoes: [{ ...anotacao, conteudoMarkdown: conteudo }] })
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText(/codigo/)
    click('Editar anotação Funções afins (ID 100)')
    expect(btn('Editor visual do conteúdo')).toBeEnabled()
    expect(screen.queryByText(/HTML arbitrário/)).not.toBeInTheDocument()
    // Rótulo do campo acompanha o modo ativo.
    expect(screen.getByText('Conteúdo da anotação')).toBeInTheDocument()
    click('Editar Markdown diretamente')
    expect(screen.getByText('Conteúdo em Markdown')).toBeInTheDocument()
    // Digitar HTML no modo Markdown bloqueia voltar ao visual;
    // remover o HTML libera de novo.
    change(/Conteúdo (em Markdown|da anotação)/, '<p>oi</p>')
    expect(btn('Editor visual do conteúdo')).toBeDisabled()
    expect(screen.getByRole('note')).toHaveTextContent(/HTML arbitrário/)
    change(/Conteúdo (em Markdown|da anotação)/, 'sem html')
    expect(btn('Editor visual do conteúdo')).toBeEnabled()
  })

  it('falha de serialização bloqueia salvar e recupera sem nova requisição', async () => {
    const user = userEvent.setup()
    const bodies = []
    const { counts } = setupApi({ anotacoes: [{ ...anotacao, conteudoMarkdown: 'Original' }],
      intercept: ({ method, body }) => { if (method === 'PUT') bodies.push(body) } })
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText('Original')
    click('Editar anotação Funções afins (ID 100)')
    const editor = screen.getByLabelText('Editor visual do conteúdo da anotação')
    const serializeOriginal = MarkdownManager.prototype.serialize
    let falhar = true
    vi.spyOn(MarkdownManager.prototype, 'serialize')
      .mockImplementation(function (...args) {
        if (falhar) throw new Error('falha simulada de serialização')
        return serializeOriginal.apply(this, args)
      })
    await user.click(editor)
    await user.type(editor, 'editado ')
    // Mensagem clara, rascunho visual mantido e salvar bloqueado:
    // nada é gravado com o conteúdo anterior.
    expect(await screen.findByText(/Não foi possível converter a edição visual/))
      .toBeInTheDocument()
    expect(editor.textContent).toContain('editado')
    expect(btn('Salvar alterações')).toBeDisabled()
    click('Salvar alterações')
    expect(counts['PUT /api/cadernos/1/secoes/10/anotacoes/100']).toBeUndefined()
    // Descartar a edição visual restaura o Markdown anterior e
    // libera o salvamento, também sem requisição. O botão fica
    // dentro do alerta que desmonta: o foco volta ao editor, sem
    // cair no body (A3).
    const antesDescartar = { ...counts }
    await user.click(btn('Descartar edição visual'))
    await waitFor(() =>
      expect(screen.queryByText(/Não foi possível converter a edição visual/))
        .not.toBeInTheDocument())
    expect(counts).toEqual(antesDescartar)
    expect(editor).toHaveFocus()
    expect(editor.textContent).toContain('Original')
    expect(editor.textContent).not.toContain('editado')
    expect(btn('Salvar alterações')).toBeEnabled()
    // Nova edição com nova falha: recuperação local, sem
    // requisição, serializando de novo incorpora a edição.
    await user.click(editor)
    await user.type(editor, 'editado ')
    expect(await screen.findByText(/Não foi possível converter a edição visual/))
      .toBeInTheDocument()
    const antes = { ...counts }
    falhar = false
    await user.click(btn('Tentar converter novamente'))
    await waitFor(() =>
      expect(screen.queryByText(/Não foi possível converter a edição visual/))
        .not.toBeInTheDocument())
    expect(counts).toEqual(antes)
    // Recuperação bem-sucedida: foco de volta ao editor visual
    // que continua visível, sem recomeçar do topo (A3).
    expect(editor).toHaveFocus()
    expect(btn('Salvar alterações')).toBeEnabled()
    click('Editar Markdown diretamente')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/).value)
      .toContain('editado')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/).value)
      .toContain('Original')
    click('Salvar alterações')
    await screen.findByText('Anotação atualizada.')
    expect(bodies[0].conteudoMarkdown).toContain('editado')
    expect(bodies[0].conteudoMarkdown).toContain('Original')
  })

  it('HTML em continuação indentada bloqueia o visual; bloco indentado de código não', async () => {
    setupApi({ anotacoes: [{ ...anotacao, conteudoMarkdown: 'sem html' }] })
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText('sem html')
    click('Editar anotação Funções afins (ID 100)')
    click('Editar Markdown diretamente')
    // Continuação indentada de lista, parágrafo e citação não é
    // bloco de código: o HTML ali seria descartado ao regenerar.
    for (const conteudo of [
      '- item\n\n    <div>x</div>',
      '1. item\n\n    <span>x</span>',
      'texto\n    <div>x</div> fim',
      '> citação\n    <span>x</span>',
    ]) {
      change(/Conteúdo (em Markdown|da anotação)/, conteudo)
      expect(btn('Editor visual do conteúdo')).toBeDisabled()
      expect(screen.getByRole('note')).toHaveTextContent(/HTML arbitrário/)
      expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/))
        .toHaveValue(conteudo)
    }
    // Bloco indentado após linha em branco, fora de continuação,
    // é código e continua liberado.
    change(/Conteúdo (em Markdown|da anotação)/,
      'texto\n\n    <div>codigo</div>')
    expect(btn('Editor visual do conteúdo')).toBeEnabled()
    expect(screen.queryByText(/HTML arbitrário/)).not.toBeInTheDocument()
  })

  it('tags desconhecidas e personalizadas bloqueiam; autolink, e-mail e escapadas não', async () => {
    const bodies = []
    setupApi({ anotacoes: [{ ...anotacao, conteudoMarkdown: 'sem html' }],
      intercept: ({ method, body }) => { if (method === 'PUT') bodies.push(body) } })
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText('sem html')
    click('Editar anotação Funções afins (ID 100)')
    click('Editar Markdown diretamente')
    // Qualquer nome de tag conta, conhecido ou não, inclusive
    // autocontida, fechamento solto e atributo com > entre aspas;
    // barras em quantidade par não escapam a tag.
    for (const conteudo of [
      '<font color="red">texto</font>',
      '<marquee>texto</marquee>',
      '<widget>conteúdo</widget>',
      '<meu-componente>conteúdo</meu-componente>',
      '<div title="2 > 1">texto</div>',
      "<div title='2 > 1'>texto</div>",
      '<widget />',
      '</widget>',
      '\\\\<div>texto</div>',
    ]) {
      change(/Conteúdo (em Markdown|da anotação)/, conteudo)
      expect(btn('Editor visual do conteúdo')).toBeDisabled()
      expect(screen.getByRole('note')).toHaveTextContent(/HTML arbitrário/)
      expect(screen.getByRole('note')).toHaveTextContent(/bloqueada/)
      expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/))
        .toHaveValue(conteudo)
    }
    // Markdown comum não bloqueia: autolink, e-mail, comparação,
    // tag escapada (barras em quantidade ímpar) e HTML em código
    // em linha, cercado por tils ou indentado.
    for (const conteudo of [
      '<https://example.com>',
      '<nome@example.com>',
      'a < b',
      '\\<div>texto\\</div>',
      '\\\\\\<div>texto\\\\\\</div>',
      '`<font>codigo</font>`',
      '~~~html\n<font>codigo</font>\n~~~',
      'texto\n\n    <font>codigo</font>',
    ]) {
      change(/Conteúdo (em Markdown|da anotação)/, conteudo)
      expect(btn('Editor visual do conteúdo')).toBeEnabled()
      expect(screen.queryByText(/HTML arbitrário/)).not.toBeInTheDocument()
    }
    // Remover o HTML libera o visual; com HTML, salvar sem editar
    // no visual preserva o Markdown exatamente no payload.
    const conteudo = '<font color="red">texto</font>'
    change(/Conteúdo (em Markdown|da anotação)/, conteudo)
    expect(btn('Editor visual do conteúdo')).toBeDisabled()
    change(/Conteúdo (em Markdown|da anotação)/, 'sem html')
    expect(btn('Editor visual do conteúdo')).toBeEnabled()
    change(/Conteúdo (em Markdown|da anotação)/, conteudo)
    click('Salvar alterações')
    await screen.findByText('Anotação atualizada.')
    expect(bodies).toEqual([{ titulo: 'Funções afins', conteudoMarkdown: conteudo }])
  })

  it('erro de serialização bloqueia trocar de modo até recuperar', async () => {
    const user = userEvent.setup()
    setupApi({ anotacoes: [{ ...anotacao, conteudoMarkdown: 'Original' }] })
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText('Original')
    click('Editar anotação Funções afins (ID 100)')
    const editor = screen.getByLabelText('Editor visual do conteúdo da anotação')
    const serializeOriginal = MarkdownManager.prototype.serialize
    let falhar = true
    vi.spyOn(MarkdownManager.prototype, 'serialize')
      .mockImplementation(function (...args) {
        if (falhar) throw new Error('falha simulada de serialização')
        return serializeOriginal.apply(this, args)
      })
    await user.click(editor)
    await user.type(editor, 'editado ')
    expect(await screen.findByText(/Não foi possível converter a edição visual/))
      .toBeInTheDocument()
    // Troca de modo e edição do textarea bloqueadas até recuperar
    // ou descartar, para a sincronização não sobrescrever o
    // rascunho; cancelar continua possível.
    expect(btn('Editor visual do conteúdo')).toBeDisabled()
    expect(btn('Editar Markdown diretamente')).toBeDisabled()
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/))
      .toBeDisabled()
    expect(btn('Cancelar')).toBeEnabled()
    click('Editar Markdown diretamente')
    expect(editor.textContent).toContain('editado')
    expect(screen.getByText(/Não foi possível converter a edição visual/))
      .toBeInTheDocument()
    falhar = false
    await user.click(btn('Tentar converter novamente'))
    await waitFor(() =>
      expect(screen.queryByText(/Não foi possível converter a edição visual/))
        .not.toBeInTheDocument())
    expect(editor).toHaveFocus()
    expect(btn('Editar Markdown diretamente')).toBeEnabled()
    click('Editar Markdown diretamente')
    expect(screen.getByLabelText(/Conteúdo (em Markdown|da anotação)/).value)
      .toContain('editado')
  })

  it('nova tentativa de serialização com falha mantém alerta, rascunho e foco; recuperação posterior foca o editor', async () => {
    const user = userEvent.setup()
    const { counts } = setupApi({ anotacoes: [{ ...anotacao, conteudoMarkdown: 'Original' }] })
    await openSecao()
    click('Abrir anotação Funções afins (ID 100)')
    await screen.findByText('Original')
    click('Editar anotação Funções afins (ID 100)')
    const editor = screen.getByLabelText('Editor visual do conteúdo da anotação')
    const serializeOriginal = MarkdownManager.prototype.serialize
    let falhar = true
    vi.spyOn(MarkdownManager.prototype, 'serialize')
      .mockImplementation(function (...args) {
        if (falhar) throw new Error('falha simulada de serialização')
        return serializeOriginal.apply(this, args)
      })
    await user.click(editor)
    await user.type(editor, 'editado ')
    expect(await screen.findByText(/Não foi possível converter a edição visual/))
      .toBeInTheDocument()
    // Nova tentativa ainda falhando: alerta continua acessível,
    // rascunho preservado, salvar/alternar bloqueados, foco
    // determinístico no botão de tentar (o alerta não desmonta)
    // e nenhuma requisição à API.
    const antes = { ...counts }
    await user.click(btn('Tentar converter novamente'))
    expect(screen.getByRole('alert'))
      .toHaveTextContent(/Não foi possível converter a edição visual/)
    expect(editor.textContent).toContain('editado')
    expect(editor.textContent).toContain('Original')
    expect(btn('Tentar converter novamente')).toHaveFocus()
    expect(btn('Descartar edição visual')).toBeEnabled()
    expect(btn('Salvar alterações')).toBeDisabled()
    expect(btn('Editar Markdown diretamente')).toBeDisabled()
    expect(counts).toEqual(antes)
    // Recuperação posterior: alerta some, edição incorporada,
    // foco retorna ao editor e segue sem requisição.
    falhar = false
    await user.click(btn('Tentar converter novamente'))
    await waitFor(() =>
      expect(screen.queryByText(/Não foi possível converter a edição visual/))
        .not.toBeInTheDocument())
    expect(editor).toHaveFocus()
    expect(editor.textContent).toContain('editado')
    expect(btn('Salvar alterações')).toBeEnabled()
    expect(counts).toEqual(antes)
  })
})
