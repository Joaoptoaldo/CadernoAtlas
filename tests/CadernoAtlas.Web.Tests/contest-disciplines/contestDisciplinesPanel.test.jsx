import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
const mocks = vi.hoisted(() => ({ useContestDisciplines: vi.fn(), useContestDisciplineMutations: vi.fn(), useContestTopics: vi.fn(), useContestTopicMutations: vi.fn() }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplines', () => ({ useContestDisciplines: mocks.useContestDisciplines }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineMutations',
  () => ({ useContestDisciplineMutations: mocks.useContestDisciplineMutations }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopics', () => ({ useContestTopics: mocks.useContestTopics }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicMutations', () => ({ useContestTopicMutations: mocks.useContestTopicMutations }))
import Panel from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/ContestDisciplinesPanel'
import Form from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/ContestDisciplineForm'
afterEach(() => { cleanup(); vi.clearAllMocks() })
const val = (el, v) => expect(el).toHaveValue(v); const hasText = (el, t) => expect(el).toHaveTextContent(t)
const contest = { id: 10, nome: 'Concurso' }; const d = (id, nome, ordem) => ({ id, concursoId: 10, nome, ordem })
const disciplinas = [d(1, 'Constitucional', 0), d(2, 'Português', 1), d(3, 'Lógico', 2)]; const [DC, LP, RL] = disciplinas
const ok = (v) => vi.fn().mockResolvedValue(v); const list = (over = {}) => ({ status: 'success', data: disciplinas, error: null, ...over })
function muts(over = {}) {
  return { state: { status: 'idle' }, uncertainDeletions: [], deleteReconciliationResults: {},
    uncertainEdits: [], editReconciliationResults: {}, isDeletePersistenceUnavailable: false, isEditPersistenceUnavailable: false,
    createDiscipline: ok(), updateDiscipline: ok(), deleteDiscipline: ok(),
    reconcile: ok(null), reconcileDelete: ok({ status: 'unavailable', message: 'Falha.' }),
    retryDeleteAfterUncertain: ok({ status: 'deleted' }), keepDisciplineAfterUncertainDelete: ok({ status: 'kept', discipline: DC }),
    reconcileEdit: ok({ status: 'unavailable', message: 'Falha.' }),
    keepCurrentDisciplineAfterUncertainEdit: ok({ status: 'kept', discipline: DC }),
    retryEditAfterUncertainOutcome: ok({ status: 'updated', discipline: DC }), reset: vi.fn(), ...over }
}
const del1 = { concursoId: 10, disciplineId: 1, disciplineName: DC.nome, ordem: 0 }; const del2 = { ...del1, disciplineId: 2, disciplineName: LP.nome, ordem: 1 }
const edit1 = { concursoId: 10, disciplineId: 1, disciplineName: DC.nome, requested: { nome: 'Constitucional Atualizado', ordem: 5 } }
const exists1 = { deleteReconciliationResults: { 1: { status: 'exists', discipline: DC } } }
const diff1 = { editReconciliationResults: { 1: { status: 'different', discipline: DC } } }
const uncertainCreate = { status: 'uncertain', mode: 'create', message: 'Não confirmado.', possibleMatch: null, reconciliationError: null }
const syncFailed = { status: 'sync-failed', mode: 'create', message: 'Lista desatualizada.' }
function mount({ listState = list(), m = muts() } = {}) {
  const onRetry = vi.fn(); const onBack = vi.fn()
  mocks.useContestDisciplines.mockReturnValue({ state: listState, retry: onRetry })
  mocks.useContestDisciplineMutations.mockReturnValue(m)
  const view = render(<Panel contest={contest} onBack={onBack} />)
  const swap = (m) => { mocks.useContestDisciplineMutations.mockReturnValue(m); view.rerender(<Panel contest={contest} onBack={onBack} />) }
  return { onRetry, onBack, m, swap, view }
}
const btn = (name) => screen.getByRole('button', { name }); const press = (name) => fireEvent.click(btn(name))
const fbtn = (form, name) => form.getByRole('button', { name })
const dlg = (name) => screen.getByRole('dialog', name ? { name } : undefined)
const btns = (name) => screen.getAllByRole('button', { name }); const click = (el) => fireEvent.click(el)
const formEl = (name) => screen.getByRole('form', { name }); const noForm = (name) => expect(screen.queryByRole('form', { name })).not.toBeInTheDocument()
const CREATE_FORM = 'Formulário de cadastro de disciplina'; const EDIT_FORM = 'Formulário de edição de disciplina'
const DEL_BANNER = 'Resultado da exclusão ainda não confirmado'; const banners = (n) => expect(screen.getAllByText(DEL_BANNER)).toHaveLength(n)
const EDIT_BANNER = 'Resultado da edição ainda não confirmado'
function openCreate() { press('Cadastrar disciplina'); return within(formEl(CREATE_FORM)) }
function openEdit(i = 0) { click(btns('Editar')[i]); return within(formEl(EDIT_FORM)) }
const setNome = (form, v) => fireEvent.change(form.getByLabelText('Nome da disciplina'), { target: { value: v } })

const editPanel = (over = {}) => mount({ m: muts({ uncertainEdits: [edit1], ...over }) })
const consultarDel = (nome = DC.nome) => btn(`Consultar novamente a exclusão de ${nome}`); const ed = (i) => btns('Editar')[i]
const ex = (i) => btns('Excluir')[i]; const txt = (t) => expect(screen.getByText(t)).toBeInTheDocument()
const noTxt = (t) => expect(screen.queryByText(t)).not.toBeInTheDocument()
const dis = (...els) => els.forEach((e) => expect(e).toBeDisabled()); const en = (...els) => els.forEach((e) => expect(e).toBeEnabled())
const called = (fn, ...a) => expect(fn).toHaveBeenCalledWith(...a); const times = (fn, n) => expect(fn).toHaveBeenCalledTimes(n)
const notCalled = (fn) => expect(fn).not.toHaveBeenCalled(); const wasCalled = (fn) => expect(fn).toHaveBeenCalled()
const until = (fn) => waitFor(fn); const manter = () => btn(`Manter disciplina ${DC.nome} e liberar edição`)
const excluirNov = () => btn(`Excluir novamente a disciplina ${DC.nome}`)
const consultarEd = () => btn(`Consultar novamente a edição de ${DC.nome}`); const usarAtuais = () => btn(`Usar dados atuais de ${DC.nome}`)
const reaplicar = () => btn(`Reaplicar alterações de ${DC.nome}`)
function renderForm(over = {}) {
  const props = { mode: 'create', initialValue: { nome: '', ordem: 3 }, mutationState: { status: 'idle' },
    isReconciling: false, isListReady: true, onSubmit: ok(), onCancel: vi.fn(), onReconcile: ok(), onAcceptPossibleMatch: vi.fn(), ...over }
  render(<Form {...props} />)
  return props
}
const nome = () => screen.getByLabelText('Nome da disciplina'); const ordem = () => screen.getByLabelText('Ordem de apresentação')
const set = (el, v) => fireEvent.change(el, { target: { value: v } }); const submit = () => fireEvent.click(btn(/cadastrar disciplina|salvar alterações/i))
async function invalid(onSubmit, trecho) {
  submit()
  expect(await screen.findByRole('alert')).toHaveTextContent(trecho)
  notCalled(onSubmit)
}
function disabled() {
  expect(nome()).toBeDisabled(); expect(ordem()).toBeDisabled()
  dis(btn('Cadastrar disciplina'))
}
const uncertain = (possibleMatch = null) => ({ status: 'uncertain', mode: 'create',
  message: 'Não foi possível confirmar o cadastro.', possibleMatch, reconciliationError: null })
describe('formulário de disciplina', () => {
  it('validações do formulário de disciplina', async () => {
    renderForm(); val(nome(), ''); val(ordem(), 3); cleanup(); renderForm({ mode: 'edit', initialValue: { nome: 'Constitucional', ordem: 0 } })
    val(nome(), 'Constitucional'); val(ordem(), 0); cleanup()
    for (const valor of ['', '   ', 'A', 'A'.repeat(121)]) {
      const { onSubmit } = renderForm(); set(nome(), valor)
      await invalid(onSubmit, 'com no mínimo 2 e no máximo 120 caracteres'); cleanup()
    }
    cleanup()
    for (const [valor, esperado] of [['AB', 'AB'], ['A'.repeat(120), 'A'.repeat(120)], ['  Direito Civil  ', 'Direito Civil']]) {
      const { onSubmit } = renderForm(); set(nome(), valor); submit()
      await until(() => called(onSubmit, { nome: esperado, ordem: 3 })); expect(Object.keys(onSubmit.mock.calls[0][0])).toEqual(['nome', 'ordem']); cleanup()
    }
    cleanup()
    for (const valor of ['1.5', '', '-2147483649', '2147483648']) {
      const { onSubmit } = renderForm({ initialValue: { nome: 'Direito Civil', ordem: 0 } })
      set(ordem(), valor); await invalid(onSubmit, 'entre -2147483648 e 2147483647'); cleanup()
    }
    cleanup()
    for (const esperado of [-2147483648, -1, 0, 2147483647]) {
      const { onSubmit } = renderForm({ initialValue: { nome: 'Direito Civil', ordem: 0 } })
      set(ordem(), String(esperado)); submit(); await until(() => called(onSubmit, { nome: 'Direito Civil', ordem: esperado })); cleanup()
    }
  })
  it('comportamento do formulário de disciplina', async () => {
    let resolve
    const onSubmit = vi.fn().mockRejectedValueOnce(new Error('Falha de conexão.')) .mockImplementationOnce(() => new Promise((r) => { resolve = r }))
    renderForm({ onSubmit }); set(nome(), 'Direito Civil'); submit()
    expect(await screen.findByRole('alert')).toHaveTextContent('Falha de conexão.'); val(nome(), 'Direito Civil'); val(ordem(), 3); submit()
    dis(btn('Salvando…')); expect(nome()).toBeDisabled(); expect(ordem()).toBeDisabled()
    fireEvent.click(btn('Salvando…')); times(onSubmit, 2)
    resolve(); await screen.findByRole('button', { name: 'Cadastrar disciplina' })
    times(onSubmit, 2); cleanup()
    for (const props of [{ isListReady: false }, { isReconciling: true },
      { mutationState: { status: 'sync-failed', mode: 'create', message: 'Lista desatualizada.' } }]) {
      renderForm(props); disabled(); cleanup()
    }
    cleanup()
    const { onReconcile } = renderForm({ mutationState: uncertain() })
    txt('Resultado da operação ainda não confirmado')
    fireEvent.click(btn('Consultar antes de tentar novamente'))
    times(onReconcile, 1); cleanup()
    const p2 = renderForm({ mutationState: uncertain( { id: 4, concursoId: 10, nome: 'Administrativo', ordem: 3 }) })
    fireEvent.click(btn('Usar este cadastro existente'))
    times(p2.onAcceptPossibleMatch, 1)
  })
})
describe('painel de disciplinas', () => {
  it('painel: consulta, ordem sugerida e edição/400/404', async () => {
    mount({ listState: list({ data: [RL, DC, LP] }) }); called(mocks.useContestDisciplines, { concursoId: 10, active: true })
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([RL.nome, DC.nome, LP.nome])
    txt('Ordem 2'); cleanup(); mount({ listState: list({ data: [] }) }); txt('Nenhuma disciplina cadastrada')
    cleanup(); mount({ listState: { status: 'loading', data: null, error: null } }); hasText(screen.getByRole('status'), 'Carregando disciplinas'); cleanup()
    const { onRetry } = mount({ listState: { status: 'error', data: null, error: 'Falha de rede' } })
    hasText(screen.getByRole('alert'), 'Falha de rede'); press('Tentar novamente'); times(onRetry, 1)
    cleanup() // mantém dados na falha
    const { onBack, m, onRetry: onRetry2, view } = mount()
    const swapList = (st) => { mocks.useContestDisciplines.mockReturnValue({ state: st, retry: onRetry2 }); view.rerender(<Panel contest={contest} onBack={onBack} />) }
    const form = openCreate(); setNome(form, 'Administrativo')
    swapList(list({ status: 'loading' }))
    hasText(screen.getByRole('status'), 'Atualizando lista de disciplinas'); txt(DC.nome)
    swapList(list({ status: 'error', error: 'Falha ao atualizar disciplinas.' }))
    txt('A lista pode estar desatualizada'); dis(ed(0)); dis(ex(0))
    const f2 = within(formEl(CREATE_FORM))
    expect(f2.getByLabelText('Nome da disciplina')).toBeDisabled(); expect(fbtn(f2, 'Cadastrar disciplina')).toBeDisabled()
    click(fbtn(f2, 'Cancelar')); noForm(CREATE_FORM); notCalled(m.createDiscipline); press('Voltar ao concurso'); times(onBack, 1); cleanup()
    for (const [listState, cta, esperado] of [[list(), 'Cadastrar disciplina', 3], [list({ data: [] }), 'Cadastrar primeira disciplina', 0],
      [list({ data: [d(8, 'Tributário', 2147483647)] }), 'Cadastrar disciplina', 2147483647]]) {
      mount({ listState }); click(btn(cta)); val(within(formEl(CREATE_FORM)).getByLabelText('Ordem de apresentação'), esperado); cleanup()
    }
    cleanup(); mount()
    let form2 = openEdit()
    val(form2.getByLabelText('Nome da disciplina'), DC.nome); val(form2.getByLabelText('Ordem de apresentação'), 0); cleanup()
    const p2 = mount()
    p2.m.createDiscipline.mockRejectedValue(new HttpError('Nome inválido.', 400))
    form2 = openCreate(); setNome(form2, 'Direito Civil')
    click(fbtn(form2, 'Cadastrar disciplina')); expect(await screen.findByRole('alert')).toHaveTextContent('Nome inválido.'); formEl(CREATE_FORM); cleanup()
    const p3 = mount()
    p3.m.updateDiscipline.mockRejectedValue(new HttpError('Disciplina não encontrada.', 404))
    form2 = openEdit(); setNome(form2, 'Direito Penal')
    click(fbtn(form2, 'Salvar alterações')); expect(await screen.findByRole('alert')).toHaveTextContent('Disciplina não encontrada.'); formEl(EDIT_FORM)
  })
  it('exclusão incerta: proteção, avisos e indicador', async () => {
    const { m } = mount()
    click(ex(0))
    const dialog = dlg()
    within(dialog).getByText(/Todos os tópicos e subtópicos associados/)
    click(within(dialog).getByRole('button', { name: 'Cancelar' })); notCalled(m.deleteDiscipline)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); cleanup()
    const p2 = mount({ m: muts({
      state: { status: 'error', mode: 'delete', message: 'Falha ao excluir a disciplina.' } }) })
    txt('Não foi possível excluir a disciplina'); press('Entendi'); wasCalled(p2.m.reset)
    cleanup() // reconcilia individual
    const { onRetry: onRetry2, m: m2 } = mount({ m: muts({
      uncertainDeletions: [del1], reconcileDelete: ok({ status: 'deleted' }) }) })
    txt(DEL_BANNER); click(consultarDel()); await until(() => called(m2.reconcileDelete, 1)); notCalled(m2.reconcile); wasCalled(onRetry2)
    for (const state of [
      { ...syncFailed, discipline: d(4, 'Administrativo', 3) }, { status: 'not-found', message: 'Não encontrado.' }, ]) {
      cleanup()
      const p = mount({ m: muts({ state }) })
      press('Atualizar lista'); times(p.onRetry, 1); wasCalled(p.m.reset)
    }
    cleanup()
    const m4 = muts({ uncertainDeletions: [del1], reconcileDelete: ok({ status: 'deleted' }) })
    const { onBack, onRetry: onRetry3, swap } = mount({ m: m4 })
    txt(DEL_BANNER); en(btn('Cadastrar disciplina')); dis(ed(0)); dis(ex(0))
    for (const i of [1, 2]) { en(btns('Editar')[i]); en(btns('Excluir')[i]) }
    en(consultarDel())
    const form = openCreate()
    txt(DEL_BANNER)
    click(consultarDel()) // não fecha o formulário
    await until(() => called(m4.reconcileDelete, 1)); wasCalled(onRetry3); formEl(CREATE_FORM)
    swap(muts({ createDiscipline: m4.createDiscipline }))
    noTxt(DEL_BANNER); formEl(CREATE_FORM)
    setNome(form, 'Administrativo')
    click(fbtn(form, 'Cadastrar disciplina')); await until(() => wasCalled(m4.createDiscipline)); await until(() => noForm(CREATE_FORM))
    press('Voltar ao concurso'); times(onBack, 1); notCalled(m4.deleteDiscipline); cleanup()
    mount({ listState: list({ data: [] }), m: muts({ uncertainDeletions: [del1] }) })
    txt(DEL_BANNER); en(btn('Cadastrar primeira disciplina')); press('Cadastrar primeira disciplina')
    formEl(CREATE_FORM); txt(DEL_BANNER) // CTA liberado com a exclusão incerta presente
    cleanup() // avisos independentes
    const m3 = muts({ uncertainDeletions: [del1] })
    const { swap: swap2 } = mount({ m: m3 })
    openCreate()
    swap2(muts({ uncertainDeletions: [del1], state: { ...uncertainCreate, message: 'Não foi possível confirmar o resultado do cadastro.' },
      createDiscipline: m3.createDiscipline, reconcile: m3.reconcile, reconcileDelete: m3.reconcileDelete }))
    txt(DEL_BANNER); txt('Resultado da operação ainda não confirmado'); dis(btn('Voltar ao concurso')); dis(ed(1)); dis(ex(1)); click(consultarDel())
    await until(() => called(m3.reconcileDelete, 1)); press('Consultar antes de tentar novamente')
    await until(() => times(m3.reconcile, 1)); notCalled(m3.createDiscipline); notCalled(m3.deleteDiscipline)
    cleanup() // indicador por registro
    mount({ m: muts({ uncertainDeletions: [del1, del2], deleteReconciliationResults: { 1: { status: 'exists', discipline: DC },
        2: { status: 'unavailable', message: 'Falha ao consultar disciplina' } },
      isReconciling: true, deleteResolutionInProgress: { disciplineId: 2, action: 'reconcile' } }) })
    banners(2); txt(/ela existe no momento da consulta/i); txt('Falha ao consultar disciplina'); dis(consultarDel())
    expect(consultarDel(LP.nome)).toHaveTextContent('Consultando...'); dis(consultarDel(LP.nome))
  })
  it('resolução e edição incerta: decisões e proteção', async () => {
    const { m, onRetry } = mount({ m: muts({ uncertainDeletions: [del1], deleteReconciliationResults: { 1: { status: 'exists',
        discipline: { ...DC, nome: 'Constitucional Renomeado', ordem: 7 } } } }) })
    txt(/“Constitucional Renomeado”, ordem 7/); txt(/não garante que a requisição de exclusão anterior/i); en(manter()); en(excluirNov()); click(excluirNov())
    const dialog2 = dlg('Excluir novamente')
    within(dialog2).getByText(/Constitucional Renomeado.*ordem 7/)
    within(dialog2).getByText(/nova consulta será feita/i)
    within(dialog2).getByText(/tópicos e subtópicos/i)
    notCalled(m.retryDeleteAfterUncertain); press('Excluir novamente'); await until(() => called(m.retryDeleteAfterUncertain, 1)); wasCalled(onRetry); cleanup()
    for (const state of [uncertainCreate, syncFailed, { status: 'not-found', message: 'Não encontrado.' }]) {
      const { m: m2, onRetry: onRetry2 } = mount({ m: muts({ state, uncertainDeletions: [del1],
        uncertainEdits: [edit1], ...exists1, ...diff1, reconcileDelete: ok({ status: 'deleted' }) }) })
      // Decisões (exclusão e edição) esperam o estado global; consultar, não.
      dis(manter()); dis(excluirNov()); en(consultarDel()); dis(usarAtuais()); dis(reaplicar()); en(consultarEd())
      if (state.status === 'sync-failed') { // não atualiza a lista
        click(consultarDel())
        await until(() => called(m2.reconcileDelete, 1)); notCalled(onRetry2); txt('Operação realizada, mas a lista não foi atualizada')
      }
      cleanup()
    }
    cleanup()
    editPanel()
    txt(EDIT_BANNER); txt(/Valores enviados: “Constitucional Atualizado”, ordem 5/); dis(ed(0)); dis(ex(0)); en(ed(1)); en(ex(1))
    en(btn('Cadastrar disciplina')); en(btn('Voltar ao concurso')); en(consultarEd())
    cleanup() // várias edições
    const edit2 = { ...edit1, disciplineId: 2, disciplineName: LP.nome, requested: { nome: 'Português Atualizada', ordem: 1 } }
    mount({ m: muts({ uncertainEdits: [edit1, edit2], editResolutionInProgress: { disciplineId: 2, action: 'reconcile' }, isReconciling: true }) })
    expect(screen.getAllByText(EDIT_BANNER)).toHaveLength(2); expect(consultarEd()).toHaveTextContent('Consultar novamente')
    expect(btn(`Consultar novamente a edição de ${LP.nome}`)).toHaveTextContent('Consultando...')
    cleanup() // não fecha outra
    const m3 = muts({ uncertainEdits: [edit1], reconcileEdit: ok({ status: 'missing' }) })
    const p3 = mount({ m: m3 })
    openEdit(1); click(consultarEd()); await until(() => called(m3.reconcileEdit, 1)); formEl(EDIT_FORM); wasCalled(p3.onRetry); cleanup()
    const { m: m4, onRetry: onRetry3 } = editPanel({ ...diff1 })
    txt(/valores diferentes dos enviados: “Constitucional”, ordem 0/); txt(/não garante que a requisição de edição anterior/i); click(reaplicar())
    const retryDialog = dlg('Reaplicar alterações')
    within(retryDialog).getByText(/Constitucional Atualizado.*ordem 5/)
    within(retryDialog).getByText(/dados atuais: “Constitucional”, ordem 0/)
    notCalled(m4.retryEditAfterUncertainOutcome); click(within(retryDialog).getByRole('button', { name: 'Cancelar' })); click(usarAtuais())
    const dialog = dlg('Usar dados atuais')
    within(dialog).getByText(/não pode ser cancelada retroativamente/i)
    notCalled(m4.keepCurrentDisciplineAfterUncertainEdit); click(within(dialog).getByRole('button', { name: 'Usar dados atuais' }))
    await until(() => called(m4.keepCurrentDisciplineAfterUncertainEdit, 1)); wasCalled(onRetry3)
  })
  it('persistência indisponível: aviso global, bloqueio até reconhecer, consulta e voltar livres', async () => {
    const AVISO = 'Armazenamento da aba indisponível'
    // Só exclusões, com pendência conhecida e decisão disponível.
    const { onBack, m } = mount({ m: muts({ isDeletePersistenceUnavailable: true, uncertainDeletions: [del1], ...exists1 }) })
    txt(AVISO); txt(/acompanhamento está apenas em memória/); txt(/pendência pode reaparecer ao recarregar/)
    txt(/acompanhamento desta exclusão está apenas em memória/); txt(DEL_BANNER)
    dis(btn('Cadastrar disciplina')); dis(ed(1)); dis(ex(1)); dis(manter()); dis(excluirNov()); dis(ed(0))
    en(consultarDel()); en(btn('Voltar ao concurso')); click(consultarDel()); await until(() => called(m.reconcileDelete, 1))
    press('Entendi, continuar'); txt(AVISO); noTxt('Entendi, continuar') // aviso permanece
    en(btn('Cadastrar disciplina')); en(ed(1)); en(ex(1)); en(manter()); en(excluirNov()); dis(ed(0)); dis(ex(0)) // pendente protegida
    press('Voltar ao concurso'); times(onBack, 1); cleanup()
    // Só edições, sem pendência conhecida: aviso mesmo assim.
    mount({ m: muts({ isEditPersistenceUnavailable: true }) })
    txt(AVISO); noTxt(DEL_BANNER); noTxt(EDIT_BANNER)
    dis(btn('Cadastrar disciplina')); dis(ed(0)); dis(ex(0)); en(btn('Voltar ao concurso'))
    press('Entendi, continuar'); txt(AVISO); en(btn('Cadastrar disciplina')); en(ed(0)); cleanup()
    // Ambos, com edição pendente: um aviso só, decisões esperam.
    mount({ m: muts({ isDeletePersistenceUnavailable: true, isEditPersistenceUnavailable: true, uncertainEdits: [edit1], ...diff1 }) })
    expect(screen.getAllByText(AVISO)).toHaveLength(1); txt(/acompanhamento desta edição está apenas em memória/)
    dis(usarAtuais()); dis(reaplicar()); en(consultarEd()); dis(btn('Cadastrar disciplina'))
    press('Entendi, continuar'); en(usarAtuais()); en(reaplicar()); dis(ed(0)); en(ed(1)); cleanup()
    // Modal já aberto quando a indisponibilidade surge: não decide.
    const p = mount({ m: muts({ uncertainDeletions: [del1], ...exists1 }) })
    click(manter()); dlg('Manter disciplina')
    const m2 = muts({ isDeletePersistenceUnavailable: true, uncertainDeletions: [del1], ...exists1 }); p.swap(m2)
    click(within(dlg('Manter disciplina')).getByRole('button', { name: 'Manter disciplina' }))
    notCalled(m2.keepDisciplineAfterUncertainDelete); expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); txt(AVISO)
    press('Entendi, continuar'); click(manter())
    click(within(dlg('Manter disciplina')).getByRole('button', { name: 'Manter disciplina' }))
    await until(() => called(m2.keepDisciplineAfterUncertainDelete, 1)); cleanup()
    const p2 = mount({ m: muts({ uncertainEdits: [edit1], ...diff1 }) })
    click(reaplicar()); dlg('Reaplicar alterações')
    const m3 = muts({ isEditPersistenceUnavailable: true, uncertainEdits: [edit1], ...diff1 }); p2.swap(m3)
    click(within(dlg('Reaplicar alterações')).getByRole('button', { name: 'Reaplicar alterações' }))
    notCalled(m3.retryEditAfterUncertainOutcome); expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); txt(AVISO); cleanup()
    // Guarda de modal também em excluir novamente e usar atuais.
    const p3 = mount({ m: muts({ uncertainDeletions: [del1], ...exists1 }) })
    click(excluirNov()); dlg('Excluir novamente')
    const m4 = muts({ isDeletePersistenceUnavailable: true, uncertainDeletions: [del1], ...exists1 }); p3.swap(m4)
    click(within(dlg('Excluir novamente')).getByRole('button', { name: 'Excluir novamente' }))
    notCalled(m4.retryDeleteAfterUncertain); expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); txt(AVISO); cleanup()
    const p4 = mount({ m: muts({ uncertainEdits: [edit1], ...diff1 }) })
    click(usarAtuais()); dlg('Usar dados atuais')
    const m5 = muts({ isEditPersistenceUnavailable: true, uncertainEdits: [edit1], ...diff1 }); p4.swap(m5)
    click(within(dlg('Usar dados atuais')).getByRole('button', { name: 'Usar dados atuais' }))
    notCalled(m5.keepCurrentDisciplineAfterUncertainEdit); expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); txt(AVISO); cleanup()
    // Formulário aberto quando a falha surge: Salvar desabilitado
    // sem envio, valores preservados; reconhecer libera e envia.
    const p5 = mount()
    const form = openCreate(); setNome(form, 'Penal')
    const m6 = muts({ isDeletePersistenceUnavailable: true }); p5.swap(m6)
    const form2 = within(formEl(CREATE_FORM))
    dis(fbtn(form2, 'Cadastrar disciplina')); en(fbtn(form2, 'Cancelar'))
    expect(form2.getByLabelText('Nome da disciplina')).toHaveValue('Penal')
    click(fbtn(form2, 'Cadastrar disciplina')); notCalled(m6.createDiscipline)
    press('Entendi, continuar'); en(fbtn(form2, 'Cadastrar disciplina'))
    click(fbtn(form2, 'Cadastrar disciplina'))
    await until(() => called(m6.createDiscipline, { nome: 'Penal', ordem: 3 }))
  })
})
const fn = () => vi.fn().mockResolvedValue(undefined)
function idle(over = {}) {
  return { state: { status: 'idle' }, uncertainDeletions: [], deleteReconciliationResults: {},
    unverifiedDeletionIds: [], uncertainEdits: [], editReconciliationResults: {}, reset: vi.fn(),
    isDeletePersistenceUnavailable: false, isEditPersistenceUnavailable: false,
    reconcile: fn(), acceptPossibleMatch: vi.fn().mockReturnValue(null), ...over }
}
function mountNav({ listState, disciplineMutations } = {}) {
  const onBack = vi.fn()
  mocks.useContestDisciplines.mockReturnValue({
    state: listState ?? { status: 'success', data: disciplinas, error: null }, retry: vi.fn() })
  mocks.useContestDisciplineMutations.mockReturnValue(idle(disciplineMutations))
  mocks.useContestTopics.mockReturnValue({ state: { status: 'success', data: [], error: null }, retry: vi.fn() })
  mocks.useContestTopicMutations.mockReturnValue(idle())
  render(<Panel contest={contest} onBack={onBack} />)
  return { onBack }
}
const topicosBtns = () => screen.getAllByRole('button', { name: 'Gerenciar tópicos' }); const heading = (name) => screen.getByRole('heading', { name })
describe('navegação disciplinas → tópicos', () => {
  it('navegação disciplinas → tópicos', () => {
    const { onBack } = mountNav()
    fireEvent.click(topicosBtns()[1])
    expect(heading('Tópicos do edital')).toBeInTheDocument(); expect(screen.getByText('Português')).toBeInTheDocument()
    expect(mocks.useContestTopics).toHaveBeenCalledWith({ concursoId: 10, disciplinaId: 2, active: true })
    expect(screen.queryByRole('heading', { name: 'Disciplinas do edital' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Voltar às disciplinas' }))
    expect(heading('Disciplinas do edital')).toBeInTheDocument()
    expect(screen.getByText('Concurso')).toBeInTheDocument(); expect(onBack).not.toHaveBeenCalled(); cleanup()
    mountNav({ disciplineMutations: { uncertainDeletions: [
      { concursoId: 10, disciplineId: 1, disciplineName: 'Constitucional', ordem: 0 }] } })
    const [a, b] = topicosBtns()
    expect(a).toBeDisabled(); expect(b).toBeEnabled(); cleanup(); mountNav({ disciplineMutations: { uncertainEdits: [
      { concursoId: 10, disciplineId: 1, disciplineName: 'Constitucional', requested: { nome: 'Constitucional II', ordem: 0 } }] } })
    for (const b2 of topicosBtns()) expect(b2).toBeEnabled()
    for (const props of [ // não abre
      { disciplineMutations: { state: { status: 'not-found', message: 'Não encontrada.' } } },
      { listState: { status: 'loading', data: disciplinas, error: null } }]) {
      cleanup(); mountNav(props)
      for (const b of topicosBtns()) expect(b).toBeDisabled()
    }
  })
})
