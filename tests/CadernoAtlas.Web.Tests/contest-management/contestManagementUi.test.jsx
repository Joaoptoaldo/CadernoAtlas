import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ list: vi.fn(), mutations: vi.fn() }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-management/useContestManagement', () => ({ useContestManagement: mocks.list }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-management/useContestManagementMutations', () => ({ useContestManagementMutations: mocks.mutations }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-disciplines/ContestDisciplinesPanel', () => ({
  default: ({ contest, onBack }) => (<section aria-label={`Disciplinas de ${contest.nome}`}>
    <button type="button" onClick={onBack}>Voltar ao concurso</button></section>),
}))
import ContestForm from '../../../src/CadernoAtlas.Web/src/features/contest-management/ContestForm'
import ContestManagementPage from '../../../src/CadernoAtlas.Web/src/pages/ContestManagementPage'
afterEach(() => { cleanup(); vi.clearAllMocks() })
const btn = (name) => screen.getByRole('button', { name })
const label = (name) => screen.getByLabelText(name)
const change = (name, value) => fireEvent.change(label(name), { target: { value } })
const click = (name) => fireEvent.click(btn(name))
const initial = { nome: 'Concurso Nacional Unificado', orgao: 'Ministério da Gestão', banca: 'Fundação Cesgranrio',
  numeroEdital: '01/2027', dataPublicacao: '2026-12-01', dataProva: '2027-03-15' }
describe('ContestForm', () => {
  function renderForm(props = {}) {
    const all = { mutationState: { status: 'idle' }, isReconciling: false, onReconcile: vi.fn(),
      onAcceptPossibleMatch: vi.fn(), onStopTracking: vi.fn(), onSubmit: vi.fn(), onCancel: vi.fn(), ...props }
    render(<ContestForm {...all} />); return all
  }
  const fill = (nome = 'Concurso Exemplo', orgao = 'Prefeitura Exemplo') => {
    change('Nome do concurso', nome); change('Órgão', orgao) }
  it('normaliza trim; opcionais vazios viram null', async () => {
    const { onSubmit } = renderForm({ mode: 'create', onSubmit: vi.fn().mockResolvedValue(undefined) })
    fill('  Concurso Exemplo  ', '  Prefeitura Exemplo  ')
    change('Banca (opcional)', '  Banca Exemplo  '); change('Número do edital (opcional)', '  01/2027  ')
    change('Data de publicação (opcional)', '2026-12-01'); click('Cadastrar concurso')
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ nome: 'Concurso Exemplo',
      orgao: 'Prefeitura Exemplo', banca: 'Banca Exemplo', numeroEdital: '01/2027',
      dataPublicacao: '2026-12-01', dataProva: null }))
  })
  it('contrato assimétrico: cadastro aceita 1 caractere, edição exige 2–150', async () => {
    const create = renderForm({ mode: 'create', onSubmit: vi.fn().mockResolvedValue(undefined) })
    fill('A', 'B'); click('Cadastrar concurso')
    await waitFor(() => expect(create.onSubmit).toHaveBeenCalledWith(expect.objectContaining({ nome: 'A', orgao: 'B' })))
    cleanup()
    const edit = renderForm({ mode: 'edit', initialValue: { ...initial, nome: 'A', orgao: 'B' } })
    click('Salvar alterações')
    expect(screen.getAllByText(/no mínimo 2 e no máximo 150 caracteres/)).toHaveLength(2)
    expect(edit.onSubmit).not.toHaveBeenCalled()
    cleanup()
    const ok = renderForm({ mode: 'edit', initialValue: { ...initial, nome: 'AB', orgao: 'CD' },
      onSubmit: vi.fn().mockResolvedValue(undefined) })
    click('Salvar alterações')
    await waitFor(() => expect(ok.onSubmit).toHaveBeenCalledWith(expect.objectContaining({ nome: 'AB', orgao: 'CD' })))
  })
  it('rejeita vazios/espaços e banca/edital acima do limite', () => {
    const { onSubmit } = renderForm({ mode: 'create' })
    fill('   ', '   '); click('Cadastrar concurso')
    expect(screen.getByText(/Informe o nome do concurso/)).toBeInTheDocument()
    expect(screen.getByText(/Informe o órgão/)).toBeInTheDocument()
    fill(); change('Banca (opcional)', 'B'.repeat(101)); change('Número do edital (opcional)', '1'.repeat(51))
    click('Cadastrar concurso')
    expect(screen.getByText('A banca deve possuir no máximo 100 caracteres.')).toBeInTheDocument()
    expect(screen.getByText('O número do edital deve possuir no máximo 50 caracteres.')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })
  it('falha preserva valores; duplicidade bloqueada; cancelar', async () => {
    renderForm({ mode: 'create', onSubmit: vi.fn().mockRejectedValue(new Error('Falha ao salvar.')) })
    fill(); click('Cadastrar concurso')
    expect(await screen.findByRole('alert')).toHaveTextContent('Falha ao salvar.')
    expect(label('Nome do concurso')).toHaveValue('Concurso Exemplo')
    cleanup()
    let resolve
    const pending = renderForm({ mode: 'create', onSubmit: vi.fn(() => new Promise((r) => { resolve = r })) })
    fill()
    const form = screen.getByRole('form', { name: 'Formulário de cadastro de concurso' })
    fireEvent.submit(form)
    await waitFor(() => expect(pending.onSubmit).toHaveBeenCalledTimes(1))
    expect(btn('Salvando…')).toBeDisabled()
    fireEvent.submit(form); expect(pending.onSubmit).toHaveBeenCalledTimes(1)
    await act(async () => resolve())
    cleanup(); const cancel = renderForm({ mode: 'create' })
    click('Cancelar'); expect(cancel.onCancel).toHaveBeenCalledTimes(1)
  })
  it('incerto bloqueia exceto reconciliar, sem reenviar/cancelar', async () => {
    const props = renderForm({ mode: 'create', onReconcile: vi.fn().mockResolvedValue(undefined),
      mutationState: { status: 'uncertain', mode: 'create', message: 'Cadastro não confirmado.', reconciliationError: 'A consulta falhou.' } })
    expect(screen.getByRole('alert')).toHaveTextContent('Cadastro não confirmado.')
    expect(screen.getByRole('alert')).toHaveTextContent('A consulta falhou.')
    expect(label('Nome do concurso')).toBeDisabled()
    expect(btn('Cancelar')).toBeDisabled(); expect(btn('Cadastrar concurso')).toBeDisabled()
    click('Consultar antes de tentar novamente')
    await waitFor(() => expect(props.onReconcile).toHaveBeenCalledTimes(1))
    expect(props.onSubmit).not.toHaveBeenCalled(); expect(props.onCancel).not.toHaveBeenCalled()
  })
  it('correspondência só com escolha explícita; encerrar alerta risco', () => {
    const props = renderForm({ mode: 'create', mutationState: { status: 'uncertain', mode: 'create',
      message: 'Autoria não confirmada.', possibleMatch: { id: 42, nome: 'Concurso existente', orgao: 'Órgão existente' } } })
    expect(screen.getByRole('alert')).toHaveTextContent('Encerrar o acompanhamento não cancela a operação original nem altera os dados no servidor.')
    expect(screen.getByRole('alert')).toHaveTextContent('Uma nova tentativa pode gerar um cadastro duplicado ou sobrescrever dados.')
    click('Usar este cadastro existente')
    expect(props.onAcceptPossibleMatch).toHaveBeenCalledTimes(1)
    expect(props.onSubmit).not.toHaveBeenCalled()
    const stop = btn('Encerrar acompanhamento e voltar à lista')
    expect(stop).toBeEnabled(); expect(stop.closest('fieldset')).toBeNull()
    fireEvent.click(stop); expect(props.onStopTracking).toHaveBeenCalledTimes(1)
  })
})
describe('ContestManagementPage', () => {
  const origem = { codigoFonte: 'vagalix', identificadorExterno: 'cnu-2027', nomeFonte: 'Vagalix',
    urlFonte: 'https://exemplo.com', urlOrigem: 'https://exemplo.com/origem',
    urlEditalOuPaginaOficial: 'https://exemplo.com/edital', licenca: 'CC BY 4.0',
    urlLicenca: 'https://creativecommons.org/licenses/by/4.0/', atribuicao: 'Dados disponibilizados pela fonte.',
    dataReferenciaCatalogo: '2026-12-10', catalogoAtualizadoEm: null, importadoEmUtc: '2026-12-11T12:00:00Z' }
  const contests = [
    { id: 1, ...initial, criadoEm: '2026-12-11T12:00:00Z', origensExternas: [origem] },
    { id: 2, nome: 'Concurso Municipal de Santa Maria', orgao: 'Prefeitura de Santa Maria', banca: 'Banca Exemplo',
      numeroEdital: null, dataPublicacao: null, dataProva: null, criadoEm: '2026-12-11T12:00:00Z', origensExternas: [] },
  ]
  const makeState = (o = {}) => ({ status: 'success', data: contests, error: null, ...o })
  const makeMutations = (o = {}) => ({ state: { status: 'idle' }, isSubmitting: false, isReconciling: false,
    createContest: vi.fn().mockResolvedValue(contests[1]), updateContest: vi.fn().mockResolvedValue(contests[0]),
    reconcile: vi.fn().mockResolvedValue(contests[0]), stopTrackingUncertainMutation: vi.fn().mockReturnValue(true),
    acceptPossibleMatch: vi.fn(), reset: vi.fn(), ...o })
  function renderPage(state = makeState(), mutations = makeMutations()) {
    const onRetry = vi.fn()
    mocks.list.mockReturnValue({ state, retry: onRetry }); mocks.mutations.mockReturnValue(mutations)
    render(<ContestManagementPage active />); return { onRetry, mutations }
  }
  const details = () => screen.getAllByRole('button', { name: 'Ver detalhes' })
  const uncertain = () => makeMutations({ state: { status: 'uncertain', mode: 'create', message: 'O cadastro ainda não foi confirmado.' } })
  it('lista, busca sem acentos e oculta detalhe fora da busca', () => {
    renderPage()
    expect(screen.getByText(contests[0].nome)).toBeInTheDocument()
    fireEvent.click(details()[1])
    expect(screen.getByRole('region', { name: contests[1].nome })).toBeInTheDocument()
    const search = screen.getByRole('searchbox', { name: 'Buscar por nome, órgão ou banca' })
    for (const term of ['ministerio', 'cesgranrio']) {
      fireEvent.change(search, { target: { value: term } })
      expect(screen.getByText(contests[0].nome)).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: contests[1].nome })).not.toBeInTheDocument()
    }
    fireEvent.change(search, { target: { value: 'Prefeitura de Santa Maria' } })
    expect(screen.getAllByText(contests[1].nome).length).toBeGreaterThan(0)
    expect(screen.queryByText(contests[0].nome)).not.toBeInTheDocument()
  })
  it('manual vs importado, proveniência e protocolo inseguro sem link', () => {
    renderPage(); fireEvent.click(details()[1])
    let region = screen.getByRole('region', { name: contests[1].nome })
    expect(within(region).getByText('Cadastro manual')).toBeInTheDocument()
    fireEvent.click(details()[0])
    region = screen.getByRole('region', { name: contests[0].nome })
    expect(within(region).getByText('Vagalix')).toBeInTheDocument()
    expect(within(region).getByText(origem.atribuicao)).toBeInTheDocument()
    expect(within(region).getByRole('link', { name: 'Consultar edital ou página oficial' }))
      .toHaveAttribute('href', 'https://exemplo.com/edital')
    cleanup()
    renderPage(makeState({ data: [{ ...contests[0], origensExternas: [{ ...origem, urlOrigem: 'javascript:alert(1)' }] }] }))
    click('Ver detalhes')
    expect(screen.queryByRole('link', { name: 'Registro de origem' })).not.toBeInTheDocument()
  })
  it('disciplinas: abre pelo concurso certo, trava seleção de outro, voltar restaura detalhe', () => {
    renderPage(); fireEvent.click(details()[1]); click('Gerenciar disciplinas')
    expect(screen.getByRole('region', { name: `Disciplinas de ${contests[1].nome}` })).toBeInTheDocument()
    expect(btn('Ver detalhes')).toBeDisabled()
    fireEvent.click(btn('Ver detalhes'))
    expect(screen.getByRole('region', { name: `Disciplinas de ${contests[1].nome}` })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: `Disciplinas de ${contests[0].nome}` })).not.toBeInTheDocument()
    click('Voltar ao concurso')
    expect(screen.getByRole('region', { name: contests[1].nome })).toBeInTheDocument()
    expect(btn('Editar concurso')).toBeInTheDocument(); expect(btn('Gerenciar disciplinas')).toBeInTheDocument()
    expect(btn('Ver detalhes')).toBeEnabled()
  })
  it('atualizando: consultável, operações desabilitadas', () => {
      renderPage(makeState({ status: 'loading' }))
      expect(btn('Cadastrar concurso')).toBeDisabled()
      fireEvent.click(details()[0])
      const region = screen.getByRole('region', { name: contests[0].nome })
      expect(within(region).getByRole('button', { name: 'Editar concurso' })).toBeDisabled()
    })
  it('criação e edição coordenam, salvam e atualizam lista', async () => {
    const mutations = makeMutations(); const { onRetry } = renderPage(makeState(), mutations)
    click('Cadastrar concurso')
    let form = screen.getByRole('form', { name: 'Formulário de cadastro de concurso' })
    fireEvent.change(within(form).getByLabelText('Nome do concurso'), { target: { value: 'Novo' } })
    fireEvent.change(within(form).getByLabelText('Órgão'), { target: { value: 'Órgão' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Cadastrar concurso' }))
    await waitFor(() => expect(mutations.createContest).toHaveBeenCalledWith({
      nome: 'Novo', orgao: 'Órgão', banca: null, numeroEdital: null, dataPublicacao: null, dataProva: null }))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('form', { name: 'Formulário de cadastro de concurso' })).not.toBeInTheDocument()
    cleanup()
    const edit = makeMutations(); const page = renderPage(makeState(), edit)
    fireEvent.click(details()[0]); click('Editar concurso')
    form = screen.getByRole('form', { name: 'Formulário de edição de concurso' })
    expect(within(form).getByLabelText('Nome do concurso')).toHaveValue(contests[0].nome)
    fireEvent.change(within(form).getByLabelText('Nome do concurso'), { target: { value: 'Atualizado' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar alterações' }))
    await waitFor(() => expect(edit.updateContest).toHaveBeenCalledWith(1, expect.objectContaining({ nome: 'Atualizado' })))
    expect(page.onRetry).toHaveBeenCalledTimes(1)
  })
  it('incerto: reconciliar fecha/atualiza; encerrar só fecha se liberar', async () => {
    const mutations = uncertain(); const { onRetry } = renderPage(makeState(), mutations)
    click('Cadastrar concurso')
    expect(screen.getByRole('alert')).toHaveTextContent('O cadastro ainda não foi confirmado.')
    click('Consultar antes de tentar novamente')
    await waitFor(() => expect(mutations.reconcile).toHaveBeenCalledTimes(1))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('form', { name: 'Formulário de cadastro de concurso' })).not.toBeInTheDocument()
    cleanup()
    const released = uncertain(); const page = renderPage(makeState(), released)
    click('Cadastrar concurso'); click('Encerrar acompanhamento e voltar à lista')
    expect(released.stopTrackingUncertainMutation).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('form', { name: 'Formulário de cadastro de concurso' })).not.toBeInTheDocument()
    expect(page.onRetry).toHaveBeenCalledTimes(1)
    cleanup()
    const stuck = uncertain(); stuck.stopTrackingUncertainMutation = vi.fn().mockReturnValue(false)
    const stuckPage = renderPage(makeState(), stuck)
    click('Cadastrar concurso'); click('Encerrar acompanhamento e voltar à lista')
    expect(screen.getByRole('form', { name: 'Formulário de cadastro de concurso' })).toBeInTheDocument()
    expect(stuckPage.onRetry).not.toHaveBeenCalled()
  })
})
