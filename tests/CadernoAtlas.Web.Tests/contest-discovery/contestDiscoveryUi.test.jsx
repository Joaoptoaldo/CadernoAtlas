import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ discoveries: vi.fn(), importHook: vi.fn(), origins: vi.fn() }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-discovery/useContestDiscoveries',
  () => ({ useContestDiscoveries: mocks.discoveries }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-discovery/useContestImport',
  () => ({ useContestImport: mocks.importHook }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-discovery/useImportedContestOrigins',
  () => ({ useImportedContestOrigins: mocks.origins }))
import ContestDiscoveryPage from '../../../src/CadernoAtlas.Web/src/pages/ContestDiscoveryPage'
import { click, set as change, label, expectCalledOnce, expectNotCalled, expectBtnDisabled, expectText, expectRoleText, buttons, findText,
  role, waitCalledWith, contestPayload, mockResolvedValue as ok } from '../helpers/ui.js'
beforeEach(() => Object.defineProperty(HTMLElement.prototype, 'scrollIntoView',
  { configurable: true, value: vi.fn() }))
afterEach(() => { cleanup(); delete HTMLElement.prototype.scrollIntoView; vi.clearAllMocks() })
const nome = 'Nome do concurso'; const prefId = 'pref-2027'; const camId = 'cam-2027'; const confirmar = 'Confirmar importação'
const concurso = { identificadorExterno: prefId, orgao: 'Prefeitura', banca: 'Banca', vagas: 12,
  niveis: ['medio'], dataProva: '2027-03-15', urlOrigem: 'https://example.org/origem',
  urlEditalOuPaginaOficial: 'https://example.org/edital.pdf' }
// Sem banca/data/links.
const outro = { ...concurso, identificadorExterno: camId, orgao: 'Câmara', banca: null,
  dataProva: null, urlOrigem: null, urlEditalOuPaginaOficial: null }; const imported = { id: 42, nome: concurso.orgao, orgao: concurso.orgao,
  origensExternas: [{ codigoFonte: 'vagalix', identificadorExterno: prefId }] }
const data = { metadados: { fonte: 'Vagalix', licenca: 'CC BY 4.0', atribuicao: 'Dados da Vagalix.' },
  pagina: 1, tamanhoPagina: 20, totalFiltrado: 21, totalPaginas: 2, concursos: [concurso, outro] }
// Hooks mockados com padrões de sucesso; cada teste sobrescreve só o que exercita.
function renderPage(partials = {}) {
  cleanup(); const discovery = { filters: { termo: '', uf: '', banca: '', escolaridade: '' },
    state: { status: 'success', error: null, data }, updateFilter: vi.fn(), search: vi.fn(),
    clearFilters: vi.fn(), goToPage: vi.fn(), retry: vi.fn(), ...partials.discovery }
  const importState = { state: { status: 'idle' }, isSubmitting: false, isReconciling: false,
    importContest: ok(null), reconcile: ok(null),
    dismissRecoverableState: vi.fn(), ...partials.importState }; const origins = { state: { status: 'success', concursos: [], error: null },
    importedIdentifiers: new Set(), retry: vi.fn(), registerImported: vi.fn(), ...partials.origins }
  mocks.discoveries.mockReturnValue(discovery); mocks.importHook.mockReturnValue(importState)
  mocks.origins.mockReturnValue(origins); const view = render(<ContestDiscoveryPage active />)
  const rerender = () => view.rerender(<ContestDiscoveryPage active />); return { discovery, importState, origins,
    setImportState: (state) => { importState.state = state; rerender() },
    setOriginsState: (state) => { origins.state = state; rerender() } }
}; const review = () => buttons(/^Revisar para importar concurso de /); const openReview = (index = 0) => fireEvent.click(review()[index])
describe('ContestDiscoveryPage', () => {
  it('proveniência e links https; sem dados, sem link', () => {
    renderPage(); expectText(/Fonte dos dados: Vagalix/); expectText(/Licença: CC BY 4\.0/); expectText('Dados da Vagalix.')
    const origem = screen.getAllByRole('link', { name: /^Abrir página de origem de / })
    expect(origem).toHaveLength(1); expect(origem[0]).toHaveAttribute('href', concurso.urlOrigem)
    expect(role('link', /^Consultar edital ou página oficial de /)).toHaveAttribute('href', concurso.urlEditalOuPaginaOficial)
  })
  it('revisão explícita: sugere, valida, envia normalizado e registra', async () => {
    const { importState, origins } =
      renderPage({ importState: { importContest: ok(imported) } })
    openReview(); expect(label(nome)).toHaveValue(concurso.orgao); expectNotCalled(importState.importContest)
    change(nome, ' '); click(confirmar); await findText('O nome deve possuir entre 2 e 150 caracteres.')
    expectNotCalled(importState.importContest); change(nome, ' Revisado '); change('Órgão', concurso.orgao)
    change('Número do edital (opcional)', ' Edital 01/2027 '); change('Data de publicação (opcional)', '2026-12-20'); click(confirmar)
    await waitCalledWith(importState.importContest, prefId,
      contestPayload({ nome: 'Revisado', orgao: concurso.orgao,
        numeroEdital: 'Edital 01/2027', dataPublicacao: '2026-12-20' })); await waitCalledWith(origins.registerImported, imported)
  })
  it('incerto bloqueia seleção e formulário, reconcilia sem novo POST', async () => {
    const page = renderPage(); openReview(); page.setImportState({ status: 'uncertain', identificadorExterno: prefId,
      message: 'Não confirmada.', reconciliationSource: 'unknown' })
    expectRoleText('status', 'A importação ainda precisa ser esclarecida'); expect(review()[1]).toBeDisabled()
    expect(label(nome)).toBeDisabled(); expectBtnDisabled(confirmar); click('Consultar novamente')
    await waitFor(() => expectCalledOnce(page.importState.reconcile)); expectNotCalled(page.importState.importContest)
  })
})
