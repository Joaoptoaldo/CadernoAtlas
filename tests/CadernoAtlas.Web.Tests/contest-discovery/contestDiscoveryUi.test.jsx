import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ discoveries: vi.fn(), importHook: vi.fn(), origins: vi.fn() }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-discovery/useContestDiscoveries', () => ({ useContestDiscoveries: mocks.discoveries }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-discovery/useContestImport', () => ({ useContestImport: mocks.importHook }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-discovery/useImportedContestOrigins', () => ({ useImportedContestOrigins: mocks.origins }))
import ContestDiscoveryPage from '../../../src/CadernoAtlas.Web/src/pages/ContestDiscoveryPage'
import { click, set as change, label, expectCalledOnce, expectNotCalled, expectNoText, expectBtnDisabled, expectText, expectRoleText, expectBtnEnabled, expectNoRole, buttons, findText, role, waitCalledWith, contestPayload, mockResolvedValue } from '../helpers/ui.js'

beforeEach(() => Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() }))
afterEach(() => { cleanup(); delete HTMLElement.prototype.scrollIntoView; vi.clearAllMocks() })
const nome = 'Nome do concurso'
const prefId = 'pref-2027'
const camId = 'cam-2027'
const confirmar = 'Confirmar importação'

const concurso = { identificadorExterno: prefId, orgao: 'Prefeitura', banca: 'Banca',
  vagas: 12,
  niveis: ['medio'], dataProva: '2027-03-15', urlOrigem: 'https://example.org/origem',
  urlEditalOuPaginaOficial: 'https://example.org/edital.pdf' }
// Sem banca/data/links.
const outro = { ...concurso, identificadorExterno: camId, orgao: 'Câmara', banca: null,
  dataProva: null,
  urlOrigem: null, urlEditalOuPaginaOficial: null }
const imported = { id: 42, nome: concurso.orgao, orgao: concurso.orgao,
  origensExternas: [{ codigoFonte: 'vagalix', identificadorExterno: prefId }] }
const data = { metadados: { fonte: 'Vagalix', licenca: 'CC BY 4.0', atribuicao: 'Dados da Vagalix.' },
  pagina: 1, tamanhoPagina: 20, totalFiltrado: 21, totalPaginas: 2, concursos: [concurso, outro] }

// Hooks mockados com padrões de sucesso; cada teste sobrescreve só o que exercita.
function renderPage(partials = {}) {
  cleanup()
  const discovery = { filters: { termo: '', uf: '', banca: '', escolaridade: '' },
    state: { status: 'success', error: null, data }, updateFilter: vi.fn(), search: vi.fn(),
    clearFilters: vi.fn(), goToPage: vi.fn(), retry: vi.fn(), ...partials.discovery }
  const importState = { state: { status: 'idle' }, isSubmitting: false, isReconciling: false,
    importContest: mockResolvedValue(null), reconcile: mockResolvedValue(null),
    dismissRecoverableState: vi.fn(), ...partials.importState }
  const origins = { state: { status: 'success', concursos: [], error: null }, importedIdentifiers: new Set(),
    retry: vi.fn(), registerImported: vi.fn(), ...partials.origins }
  mocks.discoveries.mockReturnValue(discovery)
  mocks.importHook.mockReturnValue(importState)
  mocks.origins.mockReturnValue(origins)
  const view = render(<ContestDiscoveryPage active />)
  const rerender = () => view.rerender(<ContestDiscoveryPage active />)
  const setImportState = (state) => { importState.state = state; rerender() }
  const setOriginsState = (state) => { origins.state = state; rerender() }
  return { discovery, importState, origins, rerender, setImportState, setOriginsState }
}
const review = () => buttons(/^Revisar para importar concurso de /)
const openReview = (index = 0) => fireEvent.click(review()[index])
const expectReviewDisabled = () => expect(review().every((b) => b.disabled)).toBe(true)
function selectWithState(page, state) {
  openReview(); page.setImportState(state)
}

describe('ContestDiscoveryPage', () => {
  it('proveniência e links https; sem dados, sem link', () => {
    renderPage()
    expectText(/Fonte dos dados: Vagalix/)
    expectText(/Licença: CC BY 4\.0/)
    expectText('Dados da Vagalix.')
    const origem = screen.getAllByRole('link', { name: /^Abrir página de origem de / })
    expect(origem).toHaveLength(1)
    expect(origem[0]).toHaveAttribute('href', concurso.urlOrigem)
    expect(role('link', /^Consultar edital ou página oficial de /))
      .toHaveAttribute('href', concurso.urlEditalOuPaginaOficial)
  })

  it.each([
    [{ status: 'error', data: null, error: 'Falha de rede.' }, 'Não foi possível consultar os concursos'],
    [{ status: 'unavailable', data: null, error: 'Fonte desabilitada.' }, 'Catálogo externo indisponível'],
  ])('consulta %s com retry', (state, title) => {
    const { discovery } = renderPage({ discovery: { state } })
    expectText(title)
    expectText(state.error)
    click('Tentar novamente'); expectCalledOnce(discovery.retry)
  })

  it('revisão explícita: sugere, valida, envia normalizado e registra', async () => {
    const { setImportState, importState, origins } = renderPage(
      { importState: { importContest: mockResolvedValue(imported) } })
    openReview()
    expect(label(nome)).toHaveValue(concurso.orgao)
    expectNotCalled(importState.importContest)
    change(nome, ' '); change('Órgão', 'A'); click(confirmar)
    await findText('O nome deve possuir entre 2 e 150 caracteres.')
    expectText('O órgão deve possuir entre 2 e 150 caracteres.')
    expectNotCalled(importState.importContest)
    setImportState({ status: 'validation-error', identificadorExterno: prefId, message: 'Dados inválidos.' })
    expectText('Dados inválidos.')
    expectBtnEnabled(confirmar)
    setImportState({ status: 'validation-error', identificadorExterno: camId, message: 'Erro de outro concurso.' })
    expectNoText('Erro de outro concurso.')
    setImportState({ status: 'idle' })
    change(nome, ' Revisado '); change('Órgão', concurso.orgao); change('Número do edital (opcional)', ' Edital 01/2027 ')
    change('Data de publicação (opcional)', '2026-12-20'); click(confirmar)
    await waitCalledWith(importState.importContest, prefId,
      contestPayload({ nome: 'Revisado', orgao: concurso.orgao, numeroEdital: 'Edital 01/2027',
        dataPublicacao: '2026-12-20' }))
    await waitCalledWith(origins.registerImported, imported)
    const { importState: empty } = renderPage(
      { importState: { importContest: mockResolvedValue(imported) } })
    openReview(1); click(confirmar)
    await waitCalledWith(empty.importContest, camId,
      contestPayload({ nome: outro.orgao, orgao: outro.orgao, banca: null, dataProva: null }))
  })

  it('incerto bloqueia e reconcilia sem novo POST', async () => {
    const page = renderPage()
    selectWithState(page, { status: 'uncertain', identificadorExterno: prefId,
      message: 'Não confirmada.', reconciliationSource: 'unknown' })
    expect(label(nome)).toBeDisabled()
    expectBtnDisabled(confirmar)
    click('Consultar novamente')
    await waitFor(() => expectCalledOnce(page.importState.reconcile))
    expectNotCalled(page.importState.importContest)
  })

  it.each([
    ['already-imported', 'Este concurso já estava importado.'],
    ['reconciled', 'Cadastro localizado na base interna. A consulta confirmou o vínculo com a origem externa.'],
  ])('resultado %s distingue a origem', (status, text) => {
    selectWithState(renderPage(), { status, concurso: imported })
    expectRoleText('status', text)
    if (status === 'reconciled') expect(screen.getByRole('status')).not.toHaveTextContent('importado com sucesso')
  })

  it('cancelar limpa 404 e permite revisar de novo', () => {
    let importState
    ;({ importState } = renderPage({ importState: {
      state: { status: 'not-found', identificadorExterno: camId, message: 'Não encontrado.' },
      dismissRecoverableState: vi.fn(() => { importState.state = { status: 'idle' } }) } }))
    openReview(1)
    expectRoleText('alert', 'Não encontrado.')
    click('Voltar'); openReview(1)
    expect(label(nome)).toHaveValue(outro.orgao)
    expectNoText('Não encontrado.')
    expect(importState.dismissRecoverableState).toHaveBeenCalledWith(camId)
  })

  it.each([
    [{ isSubmitting: true }, 'A importação está em andamento'],
    [{ isReconciling: true }, 'A consulta de reconciliação está em andamento'],
    [{ state: { status: 'uncertain', identificadorExterno: prefId, message: 'x', reconciliationSource: 'unknown' } },
      'A importação ainda precisa ser esclarecida'],
  ])('bloqueia selecionar outro concurso', (overrides, reason) => {
    renderPage({ importState: overrides })
    expectRoleText('status', reason)
    expect(review()[1]).toBeDisabled()
  })

  it('origens: oculta revisão pendente/falha, marcador, confirmação', () => {
    const { setImportState, setOriginsState, origins } = renderPage()
    openReview(); expect(label(nome)).toBeInTheDocument()
    setOriginsState({ status: 'loading', concursos: null, error: null })
    expect(screen.queryByLabelText(nome)).not.toBeInTheDocument()
    expectReviewDisabled()
    setOriginsState({ status: 'error', concursos: null, error: 'Falha ao consultar.' })
    expect(screen.queryByLabelText(nome)).not.toBeInTheDocument()
    expectRoleText('alert', 'Falha ao consultar.')
    expectReviewDisabled()
    click('Tentar verificar novamente'); expectCalledOnce(origins.retry)
    origins.importedIdentifiers = new Set([prefId])
    setOriginsState({ status: 'success', concursos: [imported], error: null })
    setImportState({ status: 'success', concurso: imported })
    expectText('Concurso importado com sucesso.')
    const card = screen.getAllByText(concurso.orgao).find((el) => el.closest('article')).closest('article')
    expectRoleText('status', 'Já importado', card)
    expectNoRole('button', /^Revisar para importar/, card)
  })
})
