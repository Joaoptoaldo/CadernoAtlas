import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CadernosPage from '../../../src/CadernoAtlas.Web/src/pages/CadernosPage'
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
    const forced = intercept?.({ method, path, body, counts, applyCreate, applyDelete })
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
      return json(anotacoes.filter((a) => a.secaoCadernoId === secaoId)
        .map(({ conteudoMarkdown, ...resumo }) => resumo))
    }
    if (anotacaoMatch && method === 'GET') {
      const found = anotacoes.find((a) => a.id === Number(anotacaoMatch[3])
        && a.secaoCadernoId === Number(anotacaoMatch[2]))
      return found ? json(found) : json({ title: 'Anotação não encontrada.' }, 404)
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
    const content = await screen.findByText(/espaços preservados/)
    expect(content.textContent).toContain('# Funções afins\n\n  espaços preservados')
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
    await screen.findByText(/Há alterações não salvas no formulário de seção/)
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
