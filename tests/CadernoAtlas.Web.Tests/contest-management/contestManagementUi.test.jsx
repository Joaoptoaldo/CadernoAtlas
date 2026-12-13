import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ list: vi.fn(), mutations: vi.fn() }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-management/useContestManagement',
  () => ({ useContestManagement: mocks.list }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-management/useContestManagementMutations',
  async (importOriginal) => ({ ...(await importOriginal()),
    useContestManagementMutations: mocks.mutations }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-disciplines/ContestDisciplinesPanel',
  () => ({ default: ({ contest, onBack }) => (<section aria-label={`Disciplinas de ${contest.nome}`}>
    <button type="button" onClick={onBack}>Voltar ao concurso</button></section>) }))
import ContestForm from '../../../src/CadernoAtlas.Web/src/features/contest-management/ContestForm'
import ContestManagementPage from '../../../src/CadernoAtlas.Web/src/pages/ContestManagementPage'
import { click, set as change, expectCalledOnce, expectNotCalled, expectBtnDisabled,
  expectText, expectNoRole, buttons, role, queryRole,
  waitCalledWith, contestPayload, mockResolvedValue as ok, dialogClick } from '../helpers/ui.js'
afterEach(() => { cleanup(); vi.clearAllMocks() }); const nome = 'Nome do concurso'; const saveChanges = () => click('Salvar alterações')
const initial = contestPayload({ nome: 'Concurso Nacional', orgao: 'Ministério',
  numeroEdital: '01', dataPublicacao: '2026-12-01' })
describe('ContestForm', () => {
  function renderForm(props = {}) {
    cleanup(); const all = { mutationState: { status: 'idle' }, onReconcile: ok(undefined),
      onAcceptPossibleMatch: vi.fn(), onStopTracking: vi.fn(),
      onSubmit: ok(undefined), ...props }; render(<ContestForm {...all} />); return all
  }; const fill = (nomeValue, orgao) => { change(nome, nomeValue); change('Órgão', orgao) }
  it('payload normalizado e contrato assimétrico: cadastro 1 caractere, edição 2–150', async () => {
    const { onSubmit } = renderForm({ mode: 'create' }); fill('  A  ', '  B  '); change('Banca (opcional)', '  Banca Exemplo  ')
    change('Data de publicação (opcional)', '2026-12-01'); click('Cadastrar concurso')
    await waitCalledWith(onSubmit, contestPayload({ nome: 'A', orgao: 'B',
      banca: 'Banca Exemplo', dataPublicacao: '2026-12-01', dataProva: null }))
    const edit = renderForm({ mode: 'edit', initialValue: { ...initial, nome: 'A', orgao: 'B' } }); saveChanges()
    expect(screen.getAllByText(/no mínimo 2 e no máximo 150/)).toHaveLength(2); fill('N'.repeat(151), 'CD'); saveChanges()
    expect(screen.getAllByText(/no mínimo 2 e no máximo 150/)).toHaveLength(1)
    fill('AB', 'CD'); change('Banca (opcional)', 'B'.repeat(101)); change('Número do edital (opcional)', '1'.repeat(51)); saveChanges()
    expectText(/banca.*máximo 100/i); expectText(/edital.*máximo 50/i); expectNotCalled(edit.onSubmit)
    change('Banca (opcional)', initial.banca); change('Número do edital (opcional)', initial.numeroEdital); saveChanges()
    await waitCalledWith(edit.onSubmit, { ...initial, nome: 'AB', orgao: 'CD' })
  })
})
describe('ContestManagementPage', () => {
  const origem = { codigoFonte: 'vagalix', nomeFonte: 'Vagalix', identificadorExterno: 'c1',
    atribuicao: 'Dados da fonte.', urlOrigem: 'https://exemplo.com/origem',
    urlEditalOuPaginaOficial: 'https://exemplo.com/edital' }; const contests = [{ id: 1, ...initial, origensExternas: [origem] },
    { id: 2, nome: 'Concurso Municipal', origensExternas: [] }]; function renderPage(state = {}, mutations = {}) {
    cleanup(); const onRetry = vi.fn(); const allMutations = { state: { status: 'idle' }, reconcile: ok(contests[0]),
      deleteContest: ok(undefined), keepAfterUncertainDelete: ok(true),
      deleteAgainAfterUncertain: ok(true),
      stopTrackingUncertainMutation: vi.fn().mockReturnValue(true), reset: vi.fn(), ...mutations }; mocks.list.mockReturnValue(
      { state: { status: 'success', data: contests, error: null, ...state }, retry: onRetry })
    mocks.mutations.mockReturnValue(allMutations); render(<ContestManagementPage active />); return { onRetry, mutations: allMutations }
  }; const details = () => buttons(/^Ver detalhes de /); const openDetails = (index) => fireEvent.click(details()[index])
  const contestForm = (kind = 'cadastro') => queryRole('form', new RegExp(`${kind} de concurso`))
  const region = (contest) => role('region', contest.nome)
  it('proveniência e link javascript: sem link', () => {
    renderPage(); openDetails(0); expectText('Importado', region(contests[0])); expectText('Vagalix', region(contests[0]))
    expectText(origem.atribuicao, region(contests[0])); expect(role('link', /^Registro de origem/, region(contests[0])))
      .toHaveAttribute('href', origem.urlOrigem); expect(role('link', /^Consultar edital ou página oficial/, region(contests[0])))
      .toHaveAttribute('href', 'https://exemplo.com/edital'); renderPage({ data: [{ ...contests[0],
      origensExternas: [{ ...origem, urlOrigem: 'javascript:alert(1)' }] }] })
    click(/^Ver detalhes de /); expectNoRole('link', /^Registro de origem/)
  })
  it('página cria e edita com a mutação certa, fecha e atualiza a lista', async () => {
    const create = renderPage({}, { createContest: ok(contests[0]) })
    click('Cadastrar concurso'); change(nome, 'Novo'); change('Órgão', 'Órgão')
    fireEvent.click(role('button', 'Cadastrar concurso', contestForm())); await waitCalledWith(create.mutations.createContest,
      contestPayload({ nome: 'Novo', banca: null, dataProva: null })); expectCalledOnce(create.onRetry); expect(contestForm()).not.toBeInTheDocument()
    const edit = renderPage({}, { updateContest: ok(contests[0]) }); openDetails(0); click('Editar concurso'); change(nome, 'Atualizado'); saveChanges()
    await waitCalledWith(edit.mutations.updateContest, 1, { ...initial, nome: 'Atualizado' })
    expectCalledOnce(edit.onRetry); expect(contestForm('edição')).not.toBeInTheDocument()
  })
  it('exclusão só nos detalhes: modal explica cascata, cancelar não chama e confirmar atualiza', async () => {
    const page = renderPage(); expect(queryRole('button', 'Excluir concurso')).not.toBeInTheDocument()
    openDetails(0); click('Excluir concurso'); const dialog = role('dialog', 'Excluir concurso')
    expect(dialog).toHaveTextContent(/Concurso Nacional.*ID 1/); expect(dialog).toHaveTextContent(/disciplinas e seus tópicos e subtópicos/)
    expect(dialog).toHaveTextContent(/metadados de proveniência/); expect(dialog).toHaveTextContent(/catálogo externo não será excluído/)
    expect(dialog).toHaveTextContent(/não pode ser desfeita/)
    dialogClick('Excluir concurso', 'Cancelar'); expectNotCalled(page.mutations.deleteContest)
    click('Excluir concurso'); dialogClick('Excluir concurso', 'Excluir concurso')
    await waitCalledWith(page.mutations.deleteContest, contests[0]); expectCalledOnce(page.onRetry)
    expect(queryRole('dialog', 'Excluir concurso')).not.toBeInTheDocument()
  })
  it('incerta bloqueia mutações, consulta antes de decidir e decisões passam por modal', async () => {
    const uncertain = { status: 'uncertain', mode: 'delete', contestId: 1,
      contestNome: contests[0].nome, message: 'Não confirmado.' }
    const page = renderPage({}, { state: uncertain, reconcile: ok(null) })
    expectText('Resultado da exclusão ainda não confirmado.'); expectBtnDisabled('Cadastrar concurso'); openDetails(0)
    for (const name of ['Editar concurso', 'Gerenciar disciplinas', 'Excluir concurso']) {
      expectBtnDisabled(name)
    }; click('Consultar antes de decidir'); await waitFor(() => expectCalledOnce(page.mutations.reconcile))
    expectCalledOnce(page.onRetry); const comAtual = renderPage({}, { state: { ...uncertain, current: contests[0] } })
    expectText(/Dados atuais do concurso/); click('Manter concurso')
    expect(role('dialog', 'Manter concurso')).toHaveTextContent(/consultado novamente/)
    dialogClick('Manter concurso', 'Cancelar'); expectNotCalled(comAtual.mutations.keepAfterUncertainDelete)
    click('Manter concurso'); dialogClick('Manter concurso', 'Manter concurso')
    await waitFor(() => expectCalledOnce(comAtual.mutations.keepAfterUncertainDelete)); expectCalledOnce(comAtual.onRetry)
    const excluir = renderPage({}, { state: { ...uncertain, current: contests[0] } }); click('Excluir novamente')
    expect(role('dialog', 'Excluir novamente')).toHaveTextContent(/exatamente uma nova tentativa/)
    dialogClick('Excluir novamente', 'Excluir novamente')
    await waitFor(() => expectCalledOnce(excluir.mutations.deleteAgainAfterUncertain)); expectCalledOnce(excluir.onRetry)
  })
})
