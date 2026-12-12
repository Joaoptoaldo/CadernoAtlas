import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ discoveries: vi.fn(), importHook: vi.fn(), origins: vi.fn() }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-discovery/useContestDiscoveries', () => ({ useContestDiscoveries: mocks.discoveries }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-discovery/useContestImport', () => ({ useContestImport: mocks.importHook }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-discovery/useImportedContestOrigins', () => ({ useImportedContestOrigins: mocks.origins }))
import ContestDiscoveryPanel from '../../../src/CadernoAtlas.Web/src/features/contest-discovery/ContestDiscoveryPanel'
import ContestImportForm from '../../../src/CadernoAtlas.Web/src/features/contest-discovery/ContestImportForm'
import ContestDiscoveryPage from '../../../src/CadernoAtlas.Web/src/pages/ContestDiscoveryPage'
let scrollIntoView
beforeEach(() => { scrollIntoView = vi.fn()
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView }) })
afterEach(() => { cleanup(); delete HTMLElement.prototype.scrollIntoView; vi.clearAllMocks() })
const btn = (name) => screen.getByRole('button', { name })
const label = (name) => screen.getByLabelText(name)
const change = (name, value) => fireEvent.change(label(name), { target: { value } })
const click = (name) => fireEvent.click(btn(name))
const concurso = { identificadorExterno: 'prefeitura-2027', orgao: 'Prefeitura de Santa Maria', esfera: 'Municipal',
  uf: 'RS', cidade: 'Santa Maria', banca: 'Banca Exemplo', vagas: 12, cadastroReserva: true,
  salarioMinimo: 2500, salarioMaximo: 5000, taxaMinima: 80, taxaMaxima: 120, niveis: ['medio', 'superior'],
  dataInicioInscricoes: '2026-12-01', dataFimInscricoes: '2026-12-20', dataProva: '2027-03-15',
  urlOrigem: 'https://example.org/concurso', urlEditalOuPaginaOficial: 'https://example.org/edital.pdf', conferidoEm: '2026-12-10' }
const outro = { ...concurso, identificadorExterno: 'camara-2027', orgao: 'Câmara de Porto Alegre', cidade: 'Porto Alegre', banca: null, dataProva: null }
const imported = { id: 42, nome: concurso.orgao, orgao: concurso.orgao,
  origensExternas: [{ codigoFonte: 'vagalix', identificadorExterno: 'prefeitura-2027' }] }
const successData = { metadados: { fonte: 'Vagalix', urlFonte: 'https://www.vagalix.com.br/', licenca: 'CC BY 4.0',
    urlLicenca: 'https://creativecommons.org/licenses/by/4.0/', atribuicao: 'Dados disponibilizados pela Vagalix.',
    dataReferencia: '2026-12-10', atualizadoEm: '2026-12-10T10:00:00Z', totalInformado: 1 },
  pagina: 1, tamanhoPagina: 20, totalFiltrado: 21, totalPaginas: 2, concursos: [concurso] }
const success = { status: 'success', error: null, data: successData }
const withData = (data) => ({ state: { ...success, data: { ...successData, ...data } } })
describe('ContestDiscoveryPanel', () => {
  function renderPanel(overrides = {}) {
    const props = { filters: { termo: '', uf: '', banca: '', escolaridade: '' }, state: success,
      updateFilter: vi.fn(), search: vi.fn(), clearFilters: vi.fn(), goToPage: vi.fn(), retry: vi.fn(),
      selectedContest: null, importState: { status: 'idle' }, isImportSubmitting: false, isReconciling: false,
      selectionBlockReason: null, importedIdentifiers: new Set(),
      importedOriginsState: { status: 'success', concursos: [], error: null },
      onRetryImportedOrigins: vi.fn(), onSelectContest: vi.fn(), onImport: vi.fn(), onReconcile: vi.fn(),
      onCancelImport: vi.fn(), ...overrides }
    render(<ContestDiscoveryPanel {...props} />); return props
  }
  it('representativo: dados, datas/taxa, proveniência e links', () => {
    renderPanel()
    expect(screen.getByText(/R\$\s?2\.500,00 a R\$\s?5\.000,00/)).toBeInTheDocument()
    expect(screen.getByText(/R\$\s?80,00 a R\$\s?120,00/)).toBeInTheDocument()
    expect(screen.getByText('Dados disponibilizados pela Vagalix.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Abrir página de origem' })).toHaveAttribute('href', concurso.urlOrigem)
    expect(screen.getByRole('link', { name: 'Consultar edital ou página oficial' })).toHaveAttribute('href', concurso.urlEditalOuPaginaOficial)
  })
  it('ausências sem links; faixas de um só limite', () => {
    const sem = { ...concurso, orgao: 'Órgão sem dados', esfera: null, uf: null, cidade: null, banca: null,
      vagas: null, cadastroReserva: false, salarioMinimo: null, salarioMaximo: 3000, taxaMinima: null,
      taxaMaxima: null, niveis: [], dataInicioInscricoes: null, dataFimInscricoes: null, dataProva: null,
      urlOrigem: null, urlEditalOuPaginaOficial: null, conferidoEm: null }
    renderPanel(withData({ totalPaginas: 1, totalFiltrado: 1, concursos: [sem] }))
    expect(screen.getAllByText('Não informado').length).toBeGreaterThan(0)
    expect(screen.getByText(/Até R\$\s?3\.000,00/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Abrir página de origem' })).not.toBeInTheDocument()
    cleanup(); renderPanel(withData({ concursos: [{ ...concurso, salarioMaximo: null }] }))
    expect(screen.getByText(/A partir de R\$\s?2\.500,00/)).toBeInTheDocument()
  })
  it('filtros atualizam (UF maiúscula), busca envia, limpar só com filtro', () => {
    const props = renderPanel()
    for (const [field, value, expected] of [['Termo', 'IBGE', 'IBGE'], ['UF', 'rs', 'RS'],
      ['Banca', 'Cesgranrio', 'Cesgranrio'], ['Escolaridade', 'superior', 'superior']]) {
      change(field, value)
      expect(props.updateFilter).toHaveBeenCalledWith(field.toLowerCase(), expected)
    }
    click('Buscar concursos'); expect(props.search).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument()
    cleanup()
    const filtered = renderPanel({ filters: { termo: '', uf: '', banca: 'X', escolaridade: '' } })
    click('Limpar filtros'); expect(filtered.clearFilters).toHaveBeenCalledTimes(1)
  })
  it('seleciona para revisão; bloqueio desabilita e explica', () => {
    const props = renderPanel(); click('Revisar para importar')
    expect(props.onSelectContest).toHaveBeenCalledWith(concurso)
    cleanup()
    const reason = 'A importação está em andamento. Aguarde antes de selecionar outro concurso.'
    renderPanel({ selectionBlockReason: reason })
    expect(screen.getByRole('status')).toHaveTextContent(reason)
    expect(btn('Revisar para importar')).toBeDisabled()
  })
  it('paginação respeita limites e some com uma página', () => {
    const props = renderPanel()
    expect(screen.getByText('Página 1 de 2')).toBeInTheDocument()
    expect(btn('Anterior')).toBeDisabled()
    click('Próxima'); expect(props.goToPage).toHaveBeenCalledWith(2)
    cleanup(); const last = renderPanel(withData({ pagina: 2 }))
    expect(btn('Próxima')).toBeDisabled(); click('Anterior')
    expect(last.goToPage).toHaveBeenCalledWith(1)
    cleanup(); renderPanel(withData({ totalPaginas: 1, totalFiltrado: 1 }))
    expect(screen.queryByRole('navigation', { name: 'Paginação dos concursos' })).not.toBeInTheDocument()
  })
  it.each([
    [{ status: 'error', data: null, error: 'Falha de rede.' }, 'Não foi possível consultar os concursos', true],
    [{ status: 'unavailable', data: null, error: 'Fonte desabilitada.' }, 'Catálogo externo indisponível', true],
  ])('estado %s com retry quando aplicável', (state, text, retryable) => {
    const props = renderPanel({ state })
    expect(screen.getByText(text)).toBeInTheDocument()
    if (retryable) { expect(screen.getByText(state.error)).toBeInTheDocument()
      click('Tentar novamente'); expect(props.retry).toHaveBeenCalledTimes(1) }
  })
})
describe('ContestImportForm', () => {
  function renderForm(overrides = {}) {
    const props = { concurso, state: { status: 'idle' }, isSubmitting: false, isReconciling: false,
      onImport: vi.fn().mockResolvedValue(imported), onReconcile: vi.fn().mockResolvedValue(null),
      onCancel: vi.fn(), ...overrides }
    render(<ContestImportForm {...props} />); return props
  }
  it('sugere campos, mostra referência e não importa automaticamente', () => {
    const props = renderForm()
    expect(label('Nome do concurso')).toHaveValue(concurso.orgao)
    expect(label('Data da prova (opcional)')).toHaveValue('2027-03-15')
    expect(props.onImport).not.toHaveBeenCalled()
  })
  it('valida nome/órgão 2–150 antes de enviar', async () => {
    const props = renderForm()
    change('Nome do concurso', ' '); change('Órgão', 'A'); click('Confirmar importação')
    expect(await screen.findByText('O nome deve possuir entre 2 e 150 caracteres.')).toBeInTheDocument()
    expect(screen.getByText('O órgão deve possuir entre 2 e 150 caracteres.')).toBeInTheDocument()
    expect(props.onImport).not.toHaveBeenCalled()
  })
  it('envia revisados normalizados; opcionais vazios viram null', async () => {
    const props = renderForm()
    change('Nome do concurso', ' Revisado '); change('Número do edital (opcional)', ' Edital 01/2027 ')
    change('Data de publicação (opcional)', '2026-12-20'); click('Confirmar importação')
    await waitFor(() => expect(props.onImport).toHaveBeenCalledWith('prefeitura-2027', {
      nome: 'Revisado', orgao: concurso.orgao, banca: 'Banca Exemplo', numeroEdital: 'Edital 01/2027',
      dataPublicacao: '2026-12-20', dataProva: '2027-03-15' }))
    cleanup()
    const empty = renderForm({ concurso: { ...concurso, banca: null, dataProva: null } })
    click('Confirmar importação')
    await waitFor(() => expect(empty.onImport).toHaveBeenCalledWith('prefeitura-2027', {
      nome: concurso.orgao, orgao: concurso.orgao, banca: null, numeroEdital: null,
      dataPublicacao: null, dataProva: null }))
  })
  it('erro de validação preserva campos editáveis; estado de outro concurso é filtrado', () => {
    renderForm({ state: { status: 'validation-error', identificadorExterno: 'prefeitura-2027', message: 'Dados inválidos.' } })
    expect(screen.getByRole('alert')).toHaveTextContent('Dados inválidos.')
    expect(label('Nome do concurso')).toHaveValue(concurso.orgao)
    expect(btn('Confirmar importação')).toBeEnabled()
    change('Nome do concurso', 'Revisado'); expect(label('Nome do concurso')).toHaveValue('Revisado')
    cleanup()
    renderForm({ state: { status: 'validation-error', identificadorExterno: 'camara-2027', message: 'Erro de outro concurso.' } })
    expect(screen.queryByText('Erro de outro concurso.')).not.toBeInTheDocument()
    expect(label('Nome do concurso')).toHaveValue(concurso.orgao)
  })
  it('incerto bloqueia e reconcilia sem reenviar', async () => {
    const props = renderForm({ state: { status: 'uncertain', identificadorExterno: 'prefeitura-2027',
      message: 'Não confirmada.', reconciliationSource: 'unknown' } })
    expect(label('Nome do concurso')).toBeDisabled()
    expect(btn('Confirmar importação')).toBeDisabled()
    click('Consultar novamente')
    await waitFor(() => expect(props.onReconcile).toHaveBeenCalledTimes(1))
    expect(props.onImport).not.toHaveBeenCalled()
  })
  it.each([
    ['already-imported', 'Este concurso já estava importado.'],
    ['success', 'Concurso importado com sucesso.'],
    ['reconciled', 'Cadastro localizado na base interna. A consulta confirmou o vínculo com a origem externa.'],
  ])('resultado %s distingue a origem', (status, text) => {
    renderForm({ state: { status, concurso: imported } })
    expect(screen.getByRole('status')).toHaveTextContent(text)
    if (status === 'reconciled') expect(screen.getByRole('status')).not.toHaveTextContent('importado com sucesso')
    expect(screen.queryByLabelText('Nome do concurso')).not.toBeInTheDocument()
  })
})
describe('ContestDiscoveryPage', () => {
  const discovery = { filters: { termo: '', uf: '', banca: '', escolaridade: '' },
    state: { status: 'success', error: null, data: { ...successData, totalFiltrado: 2, totalPaginas: 1, concursos: [concurso, outro] } },
    updateFilter: vi.fn(), search: vi.fn(), clearFilters: vi.fn(), goToPage: vi.fn(), retry: vi.fn() }
  const makeImport = (o = {}) => ({ state: { status: 'idle' }, isSubmitting: false, isReconciling: false,
    importContest: vi.fn().mockResolvedValue(null), reconcile: vi.fn().mockResolvedValue(null),
    dismissRecoverableState: vi.fn(), ...o })
  const makeOrigins = (o = {}) => ({ state: { status: 'success', concursos: [], error: null },
    importedIdentifiers: new Set(), retry: vi.fn(), registerImported: vi.fn(), ...o })
  function renderPage(importState = makeImport(), origins = makeOrigins()) {
    mocks.discoveries.mockReturnValue(discovery); mocks.importHook.mockReturnValue(importState)
    mocks.origins.mockReturnValue(origins)
    return { importState, origins, ...render(<ContestDiscoveryPage active />) }
  }
  const review = () => screen.getAllByRole('button', { name: 'Revisar para importar' })
  it('cancelar limpa 404 e permite revisar de novo', () => {
    let importState
    importState = makeImport({ state: { status: 'not-found', identificadorExterno: 'camara-2027', message: 'Não encontrado.' },
      dismissRecoverableState: vi.fn(() => { importState.state = { status: 'idle' } }) })
    renderPage(importState); fireEvent.click(review()[1])
    expect(screen.getByRole('alert')).toHaveTextContent('Não encontrado.')
    click('Voltar'); fireEvent.click(review()[1])
    expect(label('Nome do concurso')).toHaveValue(outro.orgao)
    expect(screen.queryByText('Não encontrado.')).not.toBeInTheDocument()
    expect(importState.dismissRecoverableState).toHaveBeenCalledWith('camara-2027')
  })
  it('submete id externo + revisados e registra na lista interna', async () => {
    const origins = makeOrigins()
    const importState = makeImport({ importContest: vi.fn().mockResolvedValue(imported) })
    renderPage(importState, origins); fireEvent.click(review()[0])
    change('Nome do concurso', ' Revisado '); click('Confirmar importação')
    await waitFor(() => expect(importState.importContest).toHaveBeenCalledWith('prefeitura-2027', {
      nome: 'Revisado', orgao: concurso.orgao, banca: 'Banca Exemplo', numeroEdital: null,
      dataPublicacao: null, dataProva: '2027-03-15' }))
    await waitFor(() => expect(origins.registerImported).toHaveBeenCalledWith(imported))
  })
  it('incerto reconcilia sem novo POST', async () => {
    const importState = makeImport(); const { rerender } = renderPage(importState)
    fireEvent.click(review()[1])
    importState.state = { status: 'uncertain', identificadorExterno: 'camara-2027', message: 'x', reconciliationSource: 'unknown' }
    rerender(<ContestDiscoveryPage active />); click('Consultar novamente')
    await waitFor(() => expect(importState.reconcile).toHaveBeenCalledTimes(1))
    expect(importState.importContest).not.toHaveBeenCalled()
  })
  it.each([
    [{ isSubmitting: true }, 'A importação está em andamento. Aguarde antes de selecionar outro concurso.'],
    [{ isReconciling: true }, 'A consulta de reconciliação está em andamento. Aguarde antes de selecionar outro concurso.'],
    [{ state: { status: 'uncertain', identificadorExterno: 'prefeitura-2027', message: 'x', reconciliationSource: 'unknown' } },
      'A importação ainda precisa ser esclarecida. Consulte novamente antes de selecionar outro concurso.'],
    [{ state: { status: 'conflict', identificadorExterno: 'prefeitura-2027', message: 'x' } },
      'A importação ainda precisa ser esclarecida. Consulte novamente antes de selecionar outro concurso.'],
  ])('bloqueia selecionar outro: %o', (overrides, reason) => {
    renderPage(makeImport(overrides))
    expect(screen.getByRole('status')).toHaveTextContent(reason)
    expect(review()[1]).toBeDisabled()
  })
  it('oculta revisão inacabada na verificação pendente/falha; preserva confirmação concluída', () => {
    const importState = makeImport(); const origins = makeOrigins()
    const { rerender } = renderPage(importState, origins)
    fireEvent.click(review()[0]); expect(label('Nome do concurso')).toBeInTheDocument()
    origins.state = { status: 'loading', concursos: null, error: null }
    rerender(<ContestDiscoveryPage active />)
    expect(screen.queryByLabelText('Nome do concurso')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirmar importação' })).not.toBeInTheDocument()
    origins.state = { status: 'error', concursos: null, error: 'Falha ao consultar.' }
    rerender(<ContestDiscoveryPage active />)
    expect(screen.queryByLabelText('Nome do concurso')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Falha ao consultar.')
    importState.state = { status: 'success', concurso: imported }
    origins.state = { status: 'success', concursos: [imported], error: null }
    origins.importedIdentifiers = new Set(['prefeitura-2027'])
    rerender(<ContestDiscoveryPage active />)
    expect(screen.getByText('Concurso importado com sucesso.')).toBeInTheDocument()
  })
  it('já importado: marcador sem ação; verificação pendente/falha bloqueia', () => {
    renderPage(makeImport(), makeOrigins({ importedIdentifiers: new Set(['prefeitura-2027']) }))
    const card = screen.getByText(concurso.orgao).closest('article')
    expect(within(card).getByRole('status')).toHaveTextContent('Já importado')
    expect(within(card).queryByRole('button', { name: 'Revisar para importar' })).not.toBeInTheDocument()
    cleanup()
    renderPage(makeImport(), makeOrigins({ state: { status: 'loading', concursos: null, error: null } }))
    expect(screen.getByText('Verificando os concursos já cadastrados...')).toBeInTheDocument()
    expect(review().every((b) => b.disabled)).toBe(true)
    cleanup()
    const origins = makeOrigins({ state: { status: 'error', concursos: null, error: 'Falha ao consultar.' } })
    renderPage(makeImport(), origins)
    expect(screen.getByRole('alert')).toHaveTextContent('Falha ao consultar.')
    expect(review().every((b) => b.disabled)).toBe(true)
    click('Tentar verificar novamente'); expect(origins.retry).toHaveBeenCalledTimes(1)
  })
})
