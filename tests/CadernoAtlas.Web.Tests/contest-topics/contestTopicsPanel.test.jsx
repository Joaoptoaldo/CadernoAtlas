import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
const mocks = vi.hoisted(() => ({ useContestTopics: vi.fn(), useContestTopicMutations: vi.fn() }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopics', () => ({ useContestTopics: mocks.useContestTopics }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicMutations',
  () => ({ useContestTopicMutations: mocks.useContestTopicMutations }))
import Panel from '../../../src/CadernoAtlas.Web/src/features/contest-topics/ContestTopicsPanel'
import Form from '../../../src/CadernoAtlas.Web/src/features/contest-topics/ContestTopicForm'
afterEach(() => { cleanup(); vi.clearAllMocks() })
const val = (el, v) => expect(el).toHaveValue(v); const hasText = (el, t) => expect(el).toHaveTextContent(t)
const contest = { id: 10, nome: 'Concurso' }; const discipline = { id: 2, concursoId: 10, nome: 'Constitucional', ordem: 0 }
const CC = 'Controle de Constitucionalidade'; const DF = 'Direitos Fundamentais'
const t = (id, topicoPaiId, descricao, ordem, status) => ({ id, disciplinaEditalId: 2, topicoPaiId, descricao, ordem, status })
const topicos = [t(1, null, CC, 0, 'Estudando'), t(2, 1, 'Controle concentrado', 0, 'Pendente'),
  t(3, 2, 'ADI', 0, 'Pendente'), t(4, 1, 'Controle difuso', 1, 'Revisar'), t(5, null, DF, 1, 'Estudado'), t(6, 5, 'Direitos individuais', 0, 'Pendente')]
const ok = (v) => vi.fn().mockResolvedValue(v); const list = (over = {}) => ({ status: 'success', data: topicos, error: null, ...over })
function muts(over = {}) {
  return { state: { status: 'idle' }, uncertainDeletions: [], deleteReconciliationResults: {},
    unverifiedDeletionIds: [], uncertainEdits: [], editReconciliationResults: {}, createTopic: ok(), updateTopic: ok(), deleteTopic: ok(),
    reconcileDelete: ok({ status: 'deleted' }), reconcileEdit: ok({ status: 'different', topic: topicos[0] }),
    keepCurrentTopicAfterUncertainEdit: ok({ status: 'kept', topic: topicos[0] }),
    retryEditAfterUncertainOutcome: ok({ status: 'updated', topic: topicos[0] }),
    releaseDeleteTracking: vi.fn(), reset: vi.fn(), ...over }
}
const pend = (topicoId = 1, descricao = CC) => ({ concursoId: 10, disciplinaId: 2, topicoId, descricao, ordem: 0 })
const exists = (...ids) => ({ deleteReconciliationResults: Object.fromEntries( ids.map((id) => [id, { status: 'exists', topic: topicos[id - 1] }])) })
const editPend = (topicoId, topicDescricao, ordem) => ({ concursoId: 10, disciplinaId: 2, topicoId,
  topicDescricao, requested: { descricao: topicDescricao, ordem, topicoPaiId: null, status: 'Estudado' }, })
function mount({ listState = list(), m = muts() } = {}) {
  const onRetry = vi.fn(); const onBack = vi.fn()
  mocks.useContestTopics.mockReturnValue({ state: listState, retry: onRetry })
  mocks.useContestTopicMutations.mockReturnValue(m)
  const view = render(<Panel contest={contest} discipline={discipline} onBack={onBack} />)
  const swap = (m) => { mocks.useContestTopicMutations.mockReturnValue(m)
    view.rerender(<Panel contest={contest} discipline={discipline} onBack={onBack} />) }
  return { onRetry, onBack, m, swap, view }
}
const btn = (name) => screen.getByRole('button', { name }); const noBtn = (name) => expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
const press = (name) => fireEvent.click(btn(name)); const fbtn = (form, name) => form.getByRole('button', { name })
const dlg = (name) => screen.getByRole('dialog', name ? { name } : undefined)
const click = (el) => fireEvent.click(el); const CREATE_FORM = 'Formulário de cadastro de tópico'
const EDIT_FORM = 'Formulário de edição de tópico'; const DEL_BANNER = 'Resultado da exclusão ainda não confirmado'
const formEl = (name) => screen.getByRole('form', { name }); const noForm = (name) => expect(screen.queryByRole('form', { name })).not.toBeInTheDocument()
function openCreate() { press('Cadastrar tópico'); return within(formEl(CREATE_FORM)) }
const setDesc = (form, v) => fireEvent.change(form.getByLabelText('Descrição do tópico'), { target: { value: v } })
const encerrar = (path) => btn(`Encerrar acompanhamento e liberar tópico ${path}`); const txt = (t) => expect(screen.getByText(t)).toBeInTheDocument()
const noTxt = (t) => expect(screen.queryByText(t)).not.toBeInTheDocument()
const dis = (...els) => els.forEach((e) => expect(e).toBeDisabled()); const en = (...els) => els.forEach((e) => expect(e).toBeEnabled())
const called = (fn, ...a) => expect(fn).toHaveBeenCalledWith(...a); const times = (fn, n) => expect(fn).toHaveBeenCalledTimes(n)
const notCalled = (fn) => expect(fn).not.toHaveBeenCalled(); const wasCalled = (fn) => expect(fn).toHaveBeenCalled()
const until = (fn) => waitFor(fn); const ed = (p) => btn(`Editar tópico ${p}`); const ex = (p) => btn(`Excluir tópico ${p}`)
const add = (p) => btn(`Adicionar subtópico a ${p}`); const consultar = (p) => btn(`Consultar novamente a exclusão de ${p}`)
const parents = [{ id: 1, path: 'Constitucional' }, { id: 2, path: 'Constitucional › Controle de Constitucionalidade' }, { id: 3, path: 'Administrativo' }]
const base = { descricao: '', ordem: 2, topicoPaiId: null, status: 'Pendente' }; const editVal = { descricao: CC, ordem: 0, topicoPaiId: 1, status: 'Estudando' }
function renderForm(over = {}) {
  const props = { mode: 'create', initialValue: base, parentOptions: parents, mutationState: { status: 'idle' }, isEditOutcomeUnknown: false,
    isEditPersistenceUnavailable: false, isReconciling: false, isListReady: true,
    onSubmit: ok(), onCancel: vi.fn(), onReconcile: ok(), onAcceptPossibleMatch: vi.fn(), ...over }
  render(<Form {...props} />)
  return props
}
const desc = () => screen.getByLabelText('Descrição do tópico'); const ordem = () => screen.getByLabelText('Ordem de apresentação')
const pai = () => screen.getByLabelText('Tópico pai'); const status = () => screen.getByLabelText('Status de estudo')
const set = (el, v) => fireEvent.change(el, { target: { value: v } }); const submit = () => fireEvent.click(btn(/cadastrar tópico|salvar alterações/i))
async function invalid(onSubmit, trecho) {
  submit()
  expect(await screen.findByRole('alert')).toHaveTextContent(trecho)
  notCalled(onSubmit)
}
function disabled(cancelEnabled) {
  for (const el of [desc(), ordem(), pai(), status()]) expect(el).toBeDisabled()
  dis(btn('Cadastrar tópico'))
  if (cancelEnabled) en(btn('Cancelar')); else dis(btn('Cancelar'))
}
const payload = (over = {}) => ({ descricao: 'Direito Civil', ordem: 2, topicoPaiId: null, status: 'Pendente', ...over })
describe('formulário de tópico', () => {
  it('validações do formulário de tópico', async () => {
    renderForm(); val(desc(), ''); val(ordem(), 2); val(pai(), ''); val(status(), 'Pendente'); cleanup()
    const { onSubmit } = renderForm({ initialValue: { ...base, ordem: 1, topicoPaiId: 1 } })
    val(pai(), '1'); set(desc(), 'Direitos Fundamentais'); submit(); await until(() => called(onSubmit,
      payload({ descricao: 'Direitos Fundamentais', ordem: 1, topicoPaiId: 1 })))
    cleanup(); renderForm({ mode: 'edit', initialValue: editVal }); val(desc(), editVal.descricao); val(ordem(), 0); val(pai(), '1'); val(status(), 'Estudando')
    cleanup()
    for (const valor of ['', '   ', 'A', 'A'.repeat(501)]) {
      const { onSubmit } = renderForm(); set(desc(), valor)
      await invalid(onSubmit, 'com no mínimo 2 e no máximo 500 caracteres'); cleanup()
    }
    cleanup()
    for (const [valor, esperado] of [['AB', 'AB'], ['A'.repeat(500), 'A'.repeat(500)], ['  Direito Civil  ', 'Direito Civil']]) {
      const { onSubmit } = renderForm(); set(desc(), valor); submit()
      await until(() => called(onSubmit, payload({ descricao: esperado })))
      expect(Object.keys(onSubmit.mock.calls[0][0])).toEqual(['descricao', 'ordem', 'topicoPaiId', 'status']); cleanup()
    }
    cleanup()
    for (const valor of ['-1', '1.5', '', '2147483648']) {
      const { onSubmit } = renderForm(); set(desc(), 'Direito Civil'); set(ordem(), valor)
      await invalid(onSubmit, 'entre 0 e 2147483647'); cleanup()
    }
    cleanup()
    for (const esperado of [0, 2147483647]) {
      const { onSubmit } = renderForm({ initialValue: payload({ ordem: 0 }) })
      set(ordem(), String(esperado)); submit(); await until(() => called(onSubmit, payload({ ordem: esperado }))); cleanup()
    }
    cleanup()
    for (const [props, agir, esperado] of [
      [{ initialValue: payload({ ordem: 0 }) }, () => set(status(), 'Revisar'), payload({ ordem: 0, status: 'Revisar' })],
      [{ mode: 'edit', initialValue: editVal }, () => set(pai(), ''), { ...editVal, topicoPaiId: null }],
      [{ mode: 'edit', initialValue: editVal }, () => set(pai(), '3'), { ...editVal, topicoPaiId: 3 }]]) {
      const { onSubmit } = renderForm(props); agir(); submit()
      await until(() => called(onSubmit, esperado)); cleanup()
    }
    cleanup()
    const { onSubmit: onSubmit2 } = renderForm({ mode: 'edit', initialValue: { ...editVal, topicoPaiId: 999 } })
    await invalid(onSubmit2, 'Selecione um tópico pai válido.')
  })
  it('comportamento do formulário de tópico', async () => {
    let resolve
    const onSubmit = vi.fn().mockRejectedValueOnce(new Error('Falha de conexão.')) .mockImplementationOnce(() => new Promise((r) => { resolve = r }))
    renderForm({ onSubmit }); set(desc(), 'Direito Civil'); submit()
    expect(await screen.findByRole('alert')).toHaveTextContent('Falha de conexão.'); val(desc(), 'Direito Civil'); val(ordem(), 2); submit()
    dis(btn('Salvando…'))
    for (const el of [desc(), ordem(), pai(), status()]) expect(el).toBeDisabled()
    fireEvent.click(btn('Salvando…')); times(onSubmit, 2)
    resolve(); await screen.findByRole('button', { name: 'Cadastrar tópico' })
    times(onSubmit, 2); cleanup()
    for (const [props, cancelEnabled] of [[{ isReconciling: true }, false], [{ isListReady: false }, true],
      [{ mutationState: { status: 'sync-failed', mode: 'create', message: 'Lista desatualizada.' } }, true]]) {
      const { onCancel } = renderForm(props); disabled(cancelEnabled)
      if (cancelEnabled) { click(btn('Cancelar')); times(onCancel, 1) }
      cleanup()
    }
    cleanup()
    const { onReconcile } = renderForm({ mutationState: { status: 'uncertain', mode: 'create', message: 'Não foi possível confirmar o cadastro.' } })
    txt('Resultado da operação ainda não confirmado'); dis(btn('Cancelar'))
    fireEvent.click(btn('Consultar antes de tentar novamente'))
    times(onReconcile, 1); cleanup()
    const p2 = renderForm({ mutationState: { status: 'uncertain', mode: 'create', message: 'Não foi possível confirmar o cadastro.',
      possibleMatch: { id: 4, disciplinaEditalId: 2, topicoPaiId: 1, descricao: 'Direitos Fundamentais', ordem: 1, status: 'Pendente' } } })
    fireEvent.click(btn('Usar este cadastro existente'))
    times(p2.onAcceptPossibleMatch, 1); cleanup(); renderForm({ mode: 'edit', initialValue: { ...editVal, descricao: 'Constitucional', topicoPaiId: null },
      isEditOutcomeUnknown: true, isEditPersistenceUnavailable: true })
    txt(/acompanhamento está apenas em memória/); noTxt(/inclusive se a página for recarregada/); expect(desc()).toBeDisabled(); en(btn('Cancelar'))
  })
})
describe('painel de tópicos', () => {
  it('painel: consulta, cadastro e edição', async () => {
    mount({ listState: list({ data: [topicos[3], topicos[1], topicos[0], topicos[2], topicos[4], topicos[5]] }) })
    called(mocks.useContestTopics, { concursoId: 10, disciplinaId: 2, active: true })
    const adi = screen.getByText('ADI').closest('li')
    const concentrado = adi.parentElement.closest('li')
    const raiz = concentrado.parentElement.closest('li')
    within(concentrado).getByText('Controle concentrado')
    within(raiz).getByText(CC)
    txt('Estudando'); txt('Revisar'); expect(within(raiz).getAllByText(/Controle (concentrado|difuso)/).map((e) => e.textContent))
      .toEqual(['Controle difuso', 'Controle concentrado'])
    cleanup(); mount({ listState: list({ data: [] }) }); txt('Nenhum tópico cadastrado')
    press('Cadastrar primeiro tópico'); formEl(CREATE_FORM); cleanup(); mount({ listState: list({ status: 'loading', data: null }) })
    hasText(screen.getByRole('status'), 'Carregando tópicos...'); dis(btn('Cadastrar tópico')); cleanup()
    const { onRetry } = mount({ listState: list({ status: 'error', data: null, error: 'A disciplina selecionada não foi encontrada.' }) })
    txt('Não foi possível carregar os tópicos'); press('Tentar novamente'); times(onRetry, 1)
    cleanup() // mantém dados na falha
    const { onBack, m, onRetry: onRetry3, view } = mount()
    const swapList = (st) => { mocks.useContestTopics.mockReturnValue({ state: st, retry: onRetry3 }); view.rerender(<Panel contest={contest} discipline={discipline} onBack={onBack} />) }
    const form = openCreate(); setDesc(form, 'Organização')
    swapList(list({ status: 'loading' }))
    hasText(screen.getByRole('status'), 'Atualizando lista de tópicos...'); txt('Controle difuso')
    swapList(list({ status: 'error', error: 'Falha ao atualizar tópicos.' }))
    txt('A lista pode estar desatualizada'); dis(add(CC)); dis(ed(CC)); dis(ex(CC))
    const f2 = within(formEl(CREATE_FORM))
    expect(f2.getByLabelText('Descrição do tópico')).toBeDisabled(); expect(fbtn(f2, 'Cadastrar tópico')).toBeDisabled()
    click(fbtn(f2, 'Cancelar')); noForm(CREATE_FORM); notCalled(m.createTopic); press('Voltar às disciplinas'); times(onBack, 1); cleanup()
    const { onRetry: onRetry2, m: m2 } = mount()
    let form3 = openCreate()
    val(form3.getByLabelText('Tópico pai'), ''); val(form3.getByLabelText('Ordem de apresentação'), 2)
    val(form3.getByLabelText('Status de estudo'), 'Pendente'); click(fbtn(form3, 'Cancelar')); noForm(CREATE_FORM)
    click(add(DF)); form3 = within(formEl(CREATE_FORM)); val(form3.getByLabelText('Tópico pai'), '5'); val(form3.getByLabelText('Ordem de apresentação'), 1)
    setDesc(form3, 'Direitos sociais'); click(fbtn(form3, 'Cadastrar tópico'))
    await until(() => called(m2.createTopic, { descricao: 'Direitos sociais', ordem: 1, topicoPaiId: 5, status: 'Pendente' }))
    await until(() => noForm(CREATE_FORM)); wasCalled(onRetry2)
    cleanup() // mesma descrição, outro caminho
    mount({ listState: list({ data: [t(1, null, CC, 0, 'Pendente'), t(2, 1, 'Princípios', 0, 'Pendente'),
      t(3, null, DF, 1, 'Pendente'), t(4, 3, 'Princípios', 0, 'Pendente')] }) })
    btn(`Editar tópico ${CC} › Princípios`); btn(`Editar tópico ${DF} › Princípios`)
    noBtn('Editar tópico Princípios')
    cleanup() // edita sem oferecer descendentes e submete (wiring do PUT)
    const { m: m3, onRetry: onRetry4 } = mount(); click(btn(`Editar tópico ${CC} › Controle concentrado`))
    const form2 = within(formEl(EDIT_FORM))
    val(form2.getByLabelText('Descrição do tópico'), 'Controle concentrado'); val(form2.getByLabelText('Tópico pai'), '1')
    const opcoes = within(form2.getByLabelText('Tópico pai')).getAllByRole('option').map((o) => o.textContent)
    expect(opcoes).toEqual(['Nenhum (tópico principal)', CC, `${CC} › Controle difuso`, DF, `${DF} › Direitos individuais`])
    val(form2.getByLabelText('Status de estudo'), 'Pendente')
    setDesc(form2, 'Controle concentrado revisado')
    fireEvent.change(form2.getByLabelText('Status de estudo'), { target: { value: 'Estudando' } })
    click(fbtn(form2, 'Salvar alterações'))
    await until(() => called(m3.updateTopic, 2,
      { descricao: 'Controle concentrado revisado', ordem: 0, topicoPaiId: 1, status: 'Estudando' }, 'Controle concentrado'))
    times(m3.updateTopic, 1); notCalled(m3.createTopic)
    await until(() => noForm(EDIT_FORM)); wasCalled(onRetry4)
  })
  it('exclusão incerta, região e edição incerta', async () => {
    const { onRetry, m } = mount()
    click(ex(DF))
    let dialog = dlg()
    within(dialog).getByText(/O subtópico descendente também será excluído/)
    click(within(dialog).getByRole('button', { name: 'Cancelar' })); notCalled(m.deleteTopic)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); click(ex(CC)); dialog = dlg()
    within(dialog).getByText(/Os 3 subtópicos descendentes também serão excluídos/)
    click(within(dialog).getByRole('button', { name: 'Excluir tópico' })); await until(() => called(m.deleteTopic, topicos[0]))
    await until(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument()); wasCalled(onRetry); cleanup()
    const p2 = mount({ m: muts({
      state: { status: 'error', mode: 'delete', message: 'Falha ao excluir o tópico.' } }) })
    txt('Não foi possível excluir o tópico'); press('Entendi'); wasCalled(p2.m.reset)
    cleanup() // reconcilia individual
    const { onRetry: onRetry2, m: m2 } = mount({ m: muts({ uncertainDeletions: [pend()] }) })
    txt(DEL_BANNER); en(btn('Voltar às disciplinas')); click(consultar(CC)); await until(() => called(m2.reconcileDelete, 1)); wasCalled(onRetry2)
    for (const state of [
      { status: 'sync-failed', mode: 'create', message: 'Lista desatualizada.' }, { status: 'not-found', message: 'Não encontrada.' }, ]) {
      cleanup()
      const p = mount({ m: muts({ state }) })
      press('Atualizar lista'); times(p.onRetry, 1); wasCalled(p.m.reset)
    }
    cleanup(); mount({ m: muts({ state: { status: 'uncertain', mode: 'create', message: 'Não confirmado.' } }) })
    dis(btn('Cadastrar tópico')); dis(ed(CC)); dis(ex(CC)); dis(btn('Voltar às disciplinas'))
    cleanup() // região protegida
    mount({ m: muts({ uncertainDeletions: [pend()] }) }); en(btn('Voltar às disciplinas')); en(btn('Cadastrar tópico'))
    for (const nome of [CC, `${CC} › Controle concentrado`, `${CC} › Controle difuso`]) {
      dis(ed(nome)); dis(ex(nome)); dis(add(nome))
    }
    en(ed(DF)); en(ex(DF)); en(add(DF))
    click(ed(DF)) // não oferece como pai
    const options = [...within(formEl(EDIT_FORM)).getByLabelText('Tópico pai').options].map((o) => o.textContent)
    expect(options).not.toContain(CC); expect(options).not.toContain(`${CC} › Controle concentrado`); cleanup()
    mount({ m: muts({ uncertainDeletions: [pend()], unverifiedDeletionIds: [1] }) })
    en(btn('Voltar às disciplinas')); en(consultar(CC)); dis(btn('Cadastrar tópico')); dis(ed(DF)); txt(/Consulte novamente para verificar a árvore atual/)
    cleanup() // edição incerta
    mount({ m: muts({ uncertainEdits: [editPend(1, CC, 0)] }) })
    txt('Resultado da edição ainda não confirmado'); en(btn('Voltar às disciplinas')); dis(ed(CC)); dis(ex(CC)); en(ed(DF)); en(btn('Cadastrar tópico'))
  })
  it('liberação explícita e erro; descendente com ancestral e persistência só em memória', () => {
    const query = () => screen.queryByRole('button', { name: /Encerrar acompanhamento e liberar tópico/ })
    const { swap } = mount({ m: muts({ uncertainDeletions: [pend()] }) })
    expect(query()).not.toBeInTheDocument() // sem reconciliação não oferece
    swap(muts({ uncertainDeletions: [pend()], deleteReconciliationResults: { 1: { status: 'unavailable', message: 'Falha ao consultar.' } } }))
    expect(query()).not.toBeInTheDocument() // consulta falhando também não
    const m = muts({ uncertainDeletions: [pend()], ...exists(1) })
    swap(m)
    en(encerrar(CC)); click(encerrar(CC))
    const dialog = dlg()
    hasText(dialog, 'Você está encerrando o acompanhamento de uma exclusão cujo resultado ainda não foi confirmado.')
    hasText(dialog, /não cancela nem desfaz a requisição DELETE original/); dis(btn('Cadastrar tópico')); dis(btn('Voltar às disciplinas'))
    click(within(dialog).getByRole('button', { name: 'Cancelar' })); notCalled(m.releaseDeleteTracking)
    txt(DEL_BANNER); dis(ed(CC)); click(encerrar(CC)); click(within(dlg()).getByRole('button', { name: 'Encerrar acompanhamento' }))
    called(m.releaseDeleteTracking, 1); notCalled(m.createTopic); notCalled(m.updateTopic); notCalled(m.deleteTopic)
    // Gate só do painel: lista loading/error (com dados) e estados
    // globais sync-failed/not-found desabilitam encerrar; consultar segue.
    for (const over of [
      { listState: list({ status: 'loading' }) },
      { listState: list({ status: 'error', error: 'Falha ao atualizar tópicos.' }) },
      { m: muts({ uncertainDeletions: [pend()], ...exists(1), state: { status: 'sync-failed', mode: 'create', message: 'Lista desatualizada.' } }) },
      { m: muts({ uncertainDeletions: [pend()], ...exists(1), state: { status: 'not-found', message: 'Não encontrada.' } }) },
    ]) {
      cleanup()
      mount({ m: muts({ uncertainDeletions: [pend()], ...exists(1) }), ...over })
      txt(DEL_BANNER); dis(encerrar(CC)); en(consultar(CC))
    }
    cleanup() // erro ao encerrar
    mount({ m: muts({ uncertainDeletions: [pend()], ...exists(1),
      releaseDeleteTracking: vi.fn(() => { throw new Error('Consulte novamente antes de encerrar.') }) }) })
    click(encerrar(CC)); click(within(dlg()).getByRole('button', { name: 'Encerrar acompanhamento' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); txt('Não foi possível encerrar o acompanhamento')
    txt(/Nenhum acompanhamento foi encerrado/); txt(DEL_BANNER); dis(ed(CC))
    cleanup() // descendente com ancestral
    const m2 = muts({ uncertainDeletions: [pend(), pend(2, 'Controle concentrado')], ...exists(1, 2) })
    mount({ m: m2 }); click(encerrar(`${CC} › Controle concentrado`)); click(within(dlg()).getByRole('button', { name: 'Encerrar acompanhamento' }))
    called(m2.releaseDeleteTracking, 2); txt('Acompanhamento encerrado, região ainda protegida')
    txt(/continua protegido pela exclusão ainda não confirmada de “Controle de Constitucionalidade”/)
    press('Entendi'); noTxt('Acompanhamento encerrado, região ainda protegida')
    cleanup() // só em memória
    mount({ m: muts({ uncertainDeletions: [pend()], isDeletePersistenceUnavailable: true,
      uncertainEdits: [editPend(5, DF, 1)], isEditPersistenceUnavailable: true }) })
    txt(/acompanhamento desta exclusão está apenas em memória/)
    txt(/acompanhamento desta edição está apenas em memória/); noTxt(/inclusive se a página for recarregada/)
    dis(ed(CC)); txt('Armazenamento da aba indisponível')
    // Sem pendência conhecida: cada flag sozinha avisa e bloqueia
    // alterações até reconhecer; o aviso persiste após reconhecer.
    for (const over of [{ isDeletePersistenceUnavailable: true }, { isEditPersistenceUnavailable: true }]) {
      cleanup(); mount({ m: muts(over) })
      txt('Armazenamento da aba indisponível'); txt(/Não foi possível recuperar as pendências desta aba/)
      noTxt(DEL_BANNER); noTxt('Resultado da edição ainda não confirmado')
      dis(btn('Cadastrar tópico')); dis(ed(DF)); en(btn('Voltar às disciplinas'))
      press('Entendi, continuar'); en(btn('Cadastrar tópico')); en(ed(DF))
      txt('Armazenamento da aba indisponível'); noBtn('Entendi, continuar')
    }
  })

  it('resolução de edição incerta: valores, decisões, modais, formulário', async () => {
    const edit = { concursoId: 10, disciplinaId: 2, topicoId: 2, topicDescricao: 'Controle concentrado',
      requested: { descricao: 'Controle revisado', ordem: 3, topicoPaiId: 5, status: 'Estudado' } }
    const different = { editReconciliationResults: { 2: { status: 'different', topic: topicos[1] } } }
    const keepBtn = () => btn(`Usar dados atuais do servidor para ${CC} › Controle concentrado`)
    const retryBtn = () => btn(`Reaplicar minhas alterações em ${CC} › Controle concentrado`)
    const { swap, onRetry } = mount({ m: muts({ uncertainEdits: [edit] }) })
    txt(/Valores enviados: “Controle revisado”, ordem 3, tópico pai Direitos Fundamentais, status Estudado/)
    noBtn(/Usar dados atuais do servidor/); noBtn(/Reaplicar minhas alterações/) // antes de different
    const m = muts({ uncertainEdits: [edit], ...different }); swap(m)
    txt(/Dados atuais encontrados na consulta: “Controle concentrado”, ordem 0, tópico pai Controle de Constitucionalidade, status Pendente/)
    txt(/não garante que a requisição de edição anterior não possa ser concluída depois/)
    en(keepBtn()); en(retryBtn()); en(btn(`Consultar novamente a edição de ${CC} › Controle concentrado`))
    click(keepBtn()); let dialog = dlg()
    hasText(dialog, /não pode ser cancelada retroativamente: ela ainda pode ser concluída depois/)
    hasText(dialog, /nenhum PUT será enviado/); dis(btn('Cadastrar tópico')); dis(btn('Voltar às disciplinas'))
    click(within(dialog).getByRole('button', { name: 'Cancelar' })); notCalled(m.keepCurrentTopicAfterUncertainEdit)
    txt('Resultado da edição ainda não confirmado')
    // formulário de outro tópico aberto: resolver não fecha
    click(ed(DF)); formEl(EDIT_FORM); click(keepBtn())
    click(within(dlg()).getByRole('button', { name: 'Usar dados atuais' }))
    await until(() => called(m.keepCurrentTopicAfterUncertainEdit, 2)); wasCalled(onRetry); formEl(EDIT_FORM)
    click(within(formEl(EDIT_FORM)).getByRole('button', { name: 'Cancelar' })); noForm(EDIT_FORM)
    // reaplicar: modal com enviados x atuais e ressalva; cancelar não chama
    click(retryBtn()); dialog = dlg()
    hasText(dialog, /Reaplicar as alterações em “Controle concentrado”: “Controle revisado”, ordem 3/)
    hasText(dialog, /Dados atuais encontrados: “Controle concentrado”/)
    hasText(dialog, /no máximo uma nova tentativa será enviada/)
    hasText(dialog, /requisição original ainda pode ser concluída depois/)
    click(within(dialog).getByRole('button', { name: 'Cancelar' })); notCalled(m.retryEditAfterUncertainOutcome)
    click(retryBtn()); click(within(dlg()).getByRole('button', { name: 'Reaplicar alterações' }))
    await until(() => called(m.retryEditAfterUncertainOutcome, 2))
    cleanup() // progresso só no aviso correspondente e bloqueios globais
    mount({ m: muts({ uncertainEdits: [edit, editPend(5, DF, 1)], ...different,
      editResolutionInProgress: { topicoId: 2, action: 'retry' }, isSubmitting: true }) })
    hasText(retryBtn(), 'Reaplicando...'); dis(retryBtn()); dis(keepBtn()); dis(btn(`Consultar novamente a edição de ${DF}`)); dis(ed(DF))
    cleanup()
    for (const state of [{ status: 'uncertain', mode: 'create', message: 'Não confirmado.' },
      { status: 'sync-failed', mode: 'edit', message: 'Lista desatualizada.' },
      { status: 'not-found', message: 'Não encontrada.' }]) {
      mount({ m: muts({ uncertainEdits: [edit], ...different, state }) })
      dis(keepBtn()); dis(retryBtn()); en(btn(`Consultar novamente a edição de ${CC} › Controle concentrado`)); cleanup() }
    // erro preserva aviso; formulário do tópico resolvido fecha
    const m2 = muts({ uncertainEdits: [edit], ...different,
      keepCurrentTopicAfterUncertainEdit: ok({ status: 'unavailable', message: 'Falha ao reconfirmar.' }) })
    mount({ m: m2 }); click(keepBtn()); click(within(dlg()).getByRole('button', { name: 'Usar dados atuais' }))
    await until(() => called(m2.keepCurrentTopicAfterUncertainEdit, 2))
    txt('Resultado da edição ainda não confirmado'); en(keepBtn())
  })
})
