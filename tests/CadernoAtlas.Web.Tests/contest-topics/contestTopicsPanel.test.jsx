import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen } from '@testing-library/react'
const mocks = vi.hoisted(() => ({ useContestTopics: vi.fn(), useContestTopicMutations: vi.fn() }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopics', () => ({ useContestTopics: mocks.useContestTopics }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicMutations', () => ({ useContestTopicMutations: mocks.useContestTopicMutations }))
import Form from '../../../src/CadernoAtlas.Web/src/features/contest-topics/ContestTopicForm'
import { CADASTRAR, CC, DF, add, cadastrarBtn, consultarDel, consultarEd, createForm, ed, editForm, encerrar, ex, mountPanel, pend, reaplicar, t, topicos, usarAtuais, voltarBtn } from './contestTopicsTestHelpers.jsx'
import { AVISO_PERSISTENCIA as AVISO, btn, called, calledSoon, click, dis, dlg, dlgClick, en, expectTexts, formTester, mutationsMock, never as notCalled, panelMount, noBtn, noDialog, press, reconhecerAviso, res as ok, setField as set, txt, waitAssert } from '../contest-disciplines/contestTestHarness.jsx'
afterEach(() => { cleanup(); vi.clearAllMocks() })
const CONC = 'Controle concentrado', PCC = `${CC} › ${CONC}`, PCD = `${CC} › Controle difuso`, PDI = `${DF} › Direitos individuais`
const list = (over = {}) => ({ status: 'success', data: topicos, error: null, ...over })
const muts = (over = {}) => mutationsMock(['createTopic', 'updateTopic', 'deleteTopic', 'keepCurrentTopicAfterUncertainEdit', 'retryEditAfterUncertainOutcome'],
  { reconcileDelete: ok({ status: 'exists' }), reconcileEdit: ok({ status: 'different' }), releaseDeleteTracking: vi.fn(), ...over })
const exists = (...ids) => ({ deleteReconciliationResults: Object.fromEntries(ids.map((id) => [id, { status: 'exists', topic: topicos[id - 1] }])) })
const pendDel = (over = {}) => muts({ uncertainDeletions: [pend()], ...over }), pendExists = (over = {}) => pendDel({ ...exists(1), ...over })
const editPend = (id, requested) => ({ concursoId: 10, disciplinaId: 2, topicoId: id, topicDescricao: topicos[id - 1].descricao,
  requested: requested ?? { descricao: topicos[id - 1].descricao, ordem: topicos[id - 1].ordem, topicoPaiId: null, status: 'Estudado' } })
const mount = ({ listState = list(), m = muts() } = {}) => panelMount(mocks, 'useContestTopics', 'useContestTopicMutations', mountPanel, listState, m)
const val = (el, v) => expect(el).toHaveValue(v), DESC = 'Descrição do tópico', ORDEM = 'Ordem de apresentação', PAI = 'Tópico pai'
const { renderForm, invalid, valid } = formTester(Form, { mode: 'create', initialValue: { descricao: '', ordem: 2, topicoPaiId: null, status: 'Pendente' },
  parentOptions: [{ id: 1, path: 'Constitucional' }], mutationState: { status: 'idle' }, isReconciling: false, isListReady: true,
  onCancel: vi.fn(), onAcceptPossibleMatch: vi.fn() }, /cadastrar tópico|salvar alterações/i)
describe('formulário de tópico', () => {
  it('validações e payload', async () => {
    for (const valor of ['A', 'A'.repeat(501)]) await invalid({}, () => set(screen, DESC, valor), 'com no mínimo 2 e no máximo 500 caracteres')
    await valid({}, () => set(screen, DESC, '  Direito Civil  '), { descricao: 'Direito Civil', ordem: 2, topicoPaiId: null, status: 'Pendente' }) })
  it('cadastro incerto: consultar e usar existente', () => {
    const p = renderForm({ mutationState: { status: 'uncertain', mode: 'create', message: 'Não foi possível confirmar o cadastro.', possibleMatch: t(4, 1, DF, 1) } })
    dis(btn('Cancelar'), screen.getByLabelText(DESC))
    press('Consultar antes de tentar novamente'); expect(p.onReconcile).toHaveBeenCalledOnce()
    press('Usar este cadastro existente'); expect(p.onAcceptPossibleMatch).toHaveBeenCalledOnce() }) })
describe('painel de tópicos', () => {
  it('cadastro e edição: sugestões, opções sem descendentes e payloads', async () => {
    const { m } = mount(); click(add(DF)); let f = createForm(); val(f.getByLabelText(PAI), '5'); val(f.getByLabelText(ORDEM), 1)
    set(f, DESC, 'Direitos sociais'); click(f.getByRole('button', { name: CADASTRAR }))
    await calledSoon(m.createTopic, { descricao: 'Direitos sociais', ordem: 1, topicoPaiId: 5, status: 'Pendente' }); cleanup()
    const p = mount(); click(ed(PCC)); f = editForm()
    expect([...f.getByLabelText(PAI).options].map((o) => o.textContent)).not.toContain(PCC)
    set(f, DESC, 'Controle concentrado revisado'); set(f, 'Status de estudo', 'Estudando')
    click(f.getByRole('button', { name: 'Salvar alterações' }))
    await calledSoon(p.m.updateTopic, 2, { descricao: 'Controle concentrado revisado', ordem: 0, topicoPaiId: 1, status: 'Estudando' }, CONC) })
  it('exclusão em cascata, região protegida e portão', async () => {
    const { m } = mount(); click(ex(CC)); txt(/Os 3 subtópicos descendentes também serão excluídos/)
    dlgClick('Excluir tópico'); await calledSoon(m.deleteTopic, topicos[0]); await waitAssert(() => noDialog()); cleanup()
    mount({ m: pendDel() }); en(voltarBtn(), cadastrarBtn(), ed(DF))
    for (const nome of [CC, PCC, PCD]) dis(ed(nome), ex(nome), add(nome)); cleanup()
    const gate = mount({ m: pendDel({ unverifiedDeletionIds: [1] }) }) // portão: só consultar/voltar
    en(voltarBtn(), consultarDel(CC)); dis(cadastrarBtn(), ed(DF), ex(DF), add(DF)); txt(/Consulte novamente para verificar a árvore atual/)
    click(consultarDel(CC)); await calledSoon(gate.m.reconcileDelete, 1) })
  it('liberação explícita e memória', async () => {
    const semEncerrar = () => noBtn(/Encerrar acompanhamento/), { swap } = mount({ m: pendDel() }); semEncerrar()
    swap(pendDel({ deleteReconciliationResults: { 1: { status: 'unavailable', message: 'Falha ao consultar.' } } })); semEncerrar()
    const m = pendExists(); swap(m); en(encerrar(CC)); click(encerrar(CC))
    expect(dlg()).toHaveTextContent(/não cancela nem desfaz a requisição DELETE original/)
    dlgClick('Cancelar'); notCalled(m.releaseDeleteTracking)
    click(encerrar(CC)); dlgClick('Encerrar acompanhamento'); called(m.releaseDeleteTracking, 1); cleanup()
    mount({ m: pendExists({ releaseDeleteTracking: vi.fn(() => { throw new Error('Consulte novamente antes de encerrar.') }) }) })
    click(encerrar(CC)); dlgClick('Encerrar acompanhamento') // erro ao liberar preserva pendência/proteção
    noDialog(); txt(/Nenhum acompanhamento foi encerrado/); dis(ed(CC)); en(encerrar(CC)); cleanup()
    const mem = mount({ m: pendExists({ isDeletePersistenceUnavailable: true, uncertainEdits: [editPend(6)],
      isEditPersistenceUnavailable: true, editReconciliationResults: { 6: { status: 'different', topic: topicos[5] } } }) })
    expectTexts(AVISO, 1); txt(/acompanhamento desta exclusão está apenas em memória/)
    const keep = () => usarAtuais(PDI), retry = () => reaplicar(PDI)
    dis(cadastrarBtn(), ed(DF), encerrar(CC), keep(), retry()) // bloqueio global até reconhecer
    en(consultarDel(CC), consultarEd(PDI)); click(consultarDel(CC)); await calledSoon(mem.m.reconcileDelete, 1)
    reconhecerAviso(); en(cadastrarBtn(), ed(DF), encerrar(CC), keep(), retry()); dis(ed(CC), ed(PDI)) })
  it('resolução de edição incerta: decisões e modais', async () => {
    const edit = editPend(2, { descricao: 'Controle revisado', ordem: 3, topicoPaiId: 5, status: 'Estudado' })
    const keepBtn = () => usarAtuais(PCC), retryBtn = () => reaplicar(PCC), { swap } = mount({ m: muts({ uncertainEdits: [edit] }) })
    noBtn(/Usar dados atuais|Reaplicar minhas/) // antes de different
    const m = muts({ uncertainEdits: [edit], editReconciliationResults: { 2: { status: 'different', topic: topicos[1] } } }); swap(m); en(keepBtn(), retryBtn()); click(keepBtn())
    expect(dlg()).toHaveTextContent(/nenhum PUT será enviado/); dlgClick('Usar dados atuais')
    await calledSoon(m.keepCurrentTopicAfterUncertainEdit, 2); click(retryBtn())
    expect(dlg()).toHaveTextContent(/no máximo uma nova tentativa será enviada/)
    dlgClick('Reaplicar alterações'); await calledSoon(m.retryEditAfterUncertainOutcome, 2) }) })
