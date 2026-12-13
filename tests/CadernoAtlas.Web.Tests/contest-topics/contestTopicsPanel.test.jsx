import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, within } from '@testing-library/react'
const mocks = vi.hoisted(() => ({ useContestTopics: vi.fn(), useContestTopicMutations: vi.fn() }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopics', () => ({ useContestTopics: mocks.useContestTopics }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicMutations', () => ({ useContestTopicMutations: mocks.useContestTopicMutations }))
import Form from '../../../src/CadernoAtlas.Web/src/features/contest-topics/ContestTopicForm'
import { CADASTRAR, CC, CREATE, DF, EDIT, add, cadastrarBtn, consultarDel, consultarEd, createForm, ed, editForm,
  encerrar, ex, mountPanel, pend, reaplicar, t, topicos, usarAtuais, voltarBtn } from './contestTopicsTestHelpers.jsx'
import { AVISO_PERSISTENCIA as AVISO, DEL_BANNER, EDIT_BANNER, btn, called, calledSoon, click, dis, dlg, dlgClick,
  en, expectTexts, formTester, mutationsMock, never as notCalled, panelMount, noBtn, noDialog, noForm, noTxt, press,
  reconhecerAviso, res as ok, setField, times, txt, waitAssert } from '../contest-disciplines/contestTestHarness.jsx'
afterEach(() => { cleanup(); vi.clearAllMocks() })
const CONC = 'Controle concentrado'; const DIF = 'Controle difuso'; const IND = 'Direitos individuais'
const PCC = `${CC} › ${CONC}`; const PCD = `${CC} › ${DIF}`; const PDI = `${DF} › ${IND}`
const list = (over = {}) => ({ status: 'success', data: topicos, error: null, ...over })
const muts = (over = {}) => mutationsMock(['createTopic', 'updateTopic', 'deleteTopic', 'keepCurrentTopicAfterUncertainEdit',
  'retryEditAfterUncertainOutcome'], { reconcileDelete: ok({ status: 'exists' }),
  reconcileEdit: ok({ status: 'different' }), releaseDeleteTracking: vi.fn(), ...over })
const exists = (...ids) => ({ deleteReconciliationResults: Object.fromEntries(ids.map((id) => [id, { status: 'exists', topic: topicos[id - 1] }])) })
const pendDel = (over = {}) => muts({ uncertainDeletions: [pend()], ...over })
const pendExists = (over = {}) => pendDel({ ...exists(1), ...over })
const editPend = (id, requested) => ({ concursoId: 10, disciplinaId: 2, topicoId: id, topicDescricao: topicos[id - 1].descricao,
  requested: requested ?? { descricao: topicos[id - 1].descricao, ordem: topicos[id - 1].ordem, topicoPaiId: null, status: 'Estudado' } })
const mount = ({ listState = list(), m = muts() } = {}) =>
  panelMount(mocks, 'useContestTopics', 'useContestTopicMutations', mountPanel, listState, m)
const val = (el, v) => expect(el).toHaveValue(v)
const set = setField
const DESC = 'Descrição do tópico'; const ORDEM = 'Ordem de apresentação'; const PAI = 'Tópico pai'
const payload = (over = {}) => ({ descricao: 'Direito Civil', ordem: 2, topicoPaiId: null, status: 'Pendente', ...over })
const { renderForm, invalid, valid } = formTester(Form, { mode: 'create',
  initialValue: { descricao: '', ordem: 2, topicoPaiId: null, status: 'Pendente' },
  parentOptions: [{ id: 1, path: 'Constitucional' }], mutationState: { status: 'idle' },
  isReconciling: false, isListReady: true, onCancel: vi.fn(), onAcceptPossibleMatch: vi.fn() },
  /cadastrar tópico|salvar alterações/i)
describe('formulário de tópico', () => {
  it('validações e payloads', async () => {
    for (const valor of ['A', 'A'.repeat(501)])
      await invalid({}, () => set(screen, DESC, valor), 'com no mínimo 2 e no máximo 500 caracteres')
    await valid({}, () => set(screen, DESC, '  Direito Civil  '), payload())
    for (const valor of ['-1', '1.5', '2147483648'])
      await invalid({}, () => { set(screen, DESC, 'Direito Civil'); set(screen, ORDEM, valor) }, 'entre 0 e 2147483647')
    await valid({ initialValue: payload({ ordem: 0 }) }, () => set(screen, ORDEM, '2147483647'), payload({ ordem: 2147483647 }))
    await valid({ mode: 'edit', initialValue: { descricao: CC, ordem: 0, topicoPaiId: 1, status: 'Estudando' } },
      () => set(screen, PAI, ''), { descricao: CC, ordem: 0, topicoPaiId: null, status: 'Estudando' })
  })
  it('cadastro incerto: consultar e usar existente', () => {
    const p = renderForm({ mutationState: { status: 'uncertain', mode: 'create',
      message: 'Não foi possível confirmar o cadastro.', possibleMatch: t(4, 1, DF, 1, 'Pendente') } })
    txt('Resultado da operação ainda não confirmado'); dis(btn('Cancelar'), screen.getByLabelText(DESC))
    press('Consultar antes de tentar novamente'); times(p.onReconcile, 1)
    press('Usar este cadastro existente'); times(p.onAcceptPossibleMatch, 1)
  })
})
describe('painel de tópicos', () => {
  it('hierarquia, cadastro e edição: sugestões e payloads', async () => {
    const { m } = mount({ listState: list({ data: [topicos[3], topicos[1], topicos[0], topicos[2], topicos[4], topicos[5]] }) })
    const raiz = screen.getByText('ADI').closest('li').parentElement.closest('li').parentElement.closest('li')
    expect(within(raiz).getAllByText(/Controle (concentrado|difuso)/).map((e) => e.textContent)).toEqual([DIF, CONC])
    click(add(DF)); let f = createForm(); val(f.getByLabelText(PAI), '5'); val(f.getByLabelText(ORDEM), 1)
    set(f, DESC, 'Direitos sociais'); click(f.getByRole('button', { name: CADASTRAR }))
    await calledSoon(m.createTopic, { descricao: 'Direitos sociais', ordem: 1, topicoPaiId: 5, status: 'Pendente' })
    await waitAssert(() => noForm(CREATE)); cleanup()
    const p = mount(); click(ed(PCC)); f = editForm()
    val(f.getByLabelText(PAI), '1')
    expect([...f.getByLabelText(PAI).options].map((o) => o.textContent)).toEqual(['Nenhum (tópico principal)', CC, PCD, DF, PDI])
    set(f, DESC, 'Controle concentrado revisado'); set(f, 'Status de estudo', 'Estudando')
    click(f.getByRole('button', { name: 'Salvar alterações' }))
    await calledSoon(p.m.updateTopic, 2, { descricao: 'Controle concentrado revisado', ordem: 0, topicoPaiId: 1, status: 'Estudando' }, CONC)
    notCalled(p.m.createTopic); await waitAssert(() => noForm(EDIT))
  })
  it('exclusão em cascata e regiões protegidas', async () => {
    const { m } = mount(); click(ex(CC))
    within(dlg()).getByText(/Os 3 subtópicos descendentes também serão excluídos/)
    dlgClick('Cancelar'); notCalled(m.deleteTopic); click(ex(CC)); dlgClick('Excluir tópico')
    await calledSoon(m.deleteTopic, topicos[0]); await waitAssert(() => noDialog()); cleanup()
    mount({ m: pendDel() })
    en(voltarBtn(), cadastrarBtn(), ed(DF), ex(DF), add(DF))
    for (const nome of [CC, PCC, PCD]) dis(ed(nome), ex(nome), add(nome))
    click(ed(DF)); expect([...editForm().getByLabelText(PAI).options].map((o) => o.textContent)).not.toContain(CC)
    cleanup()
    mount({ m: muts({ uncertainEdits: [editPend(3)] }) })
    en(voltarBtn(), cadastrarBtn(), ed(CC), ed(DF))
    dis(ed(`${PCC} › ADI`), ex(`${PCC} › ADI`), ex(CC), ex(PCC)); cleanup()
    const gate = mount({ m: pendDel({ unverifiedDeletionIds: [1] }) }) // portão
    en(voltarBtn(), consultarDel(CC)); dis(cadastrarBtn(), ed(DF), ex(DF), add(DF))
    txt(/Consulte novamente para verificar a árvore atual/)
    click(consultarDel(CC)); await calledSoon(gate.m.reconcileDelete, 1)
  })
  it('liberação explícita e memória', async () => {
    const semEncerrar = () => noBtn(/Encerrar acompanhamento/)
    const { swap } = mount({ m: pendDel() }); semEncerrar() // sem exists não oferece
    swap(pendDel({ deleteReconciliationResults: { 1: { status: 'unavailable', message: 'Falha ao consultar.' } } }))
    semEncerrar() // unavailable também não oferece
    const m = pendExists(); swap(m); en(encerrar(CC)); click(encerrar(CC))
    expect(dlg()).toHaveTextContent('Você está encerrando o acompanhamento de uma exclusão cujo resultado ainda não foi confirmado.')
    expect(dlg()).toHaveTextContent(/não cancela nem desfaz a requisição DELETE original/)
    dis(cadastrarBtn(), voltarBtn()) // modal bloqueia cadastrar/voltar
    dlgClick('Cancelar'); notCalled(m.releaseDeleteTracking)
    click(encerrar(CC)); dlgClick('Encerrar acompanhamento'); called(m.releaseDeleteTracking, 1)
    notCalled(m.updateTopic); notCalled(m.deleteTopic); cleanup()
    for (const [listState, state] of [ // gate: encerrar espera, consultar livre
      [list({ status: 'loading' })], [list({ status: 'error', error: 'Falha.' })],
      [undefined, { status: 'sync-failed', mode: 'create', message: 'Lista desatualizada.' }],
      [undefined, { status: 'not-found', message: 'Não encontrada.' }],
    ]) {
      const gate = mount({ ...(listState ? { listState } : {}),
        m: pendExists(state ? { state } : {}) })
      dis(encerrar(CC)); en(consultarDel(CC))
      click(consultarDel(CC)); await calledSoon(gate.m.reconcileDelete, 1); cleanup()
    }; mount({ m: pendExists({
      releaseDeleteTracking: vi.fn(() => { throw new Error('Consulte novamente antes de encerrar.') }) }) })
    click(encerrar(CC)); dlgClick('Encerrar acompanhamento') // erro ao liberar preserva pendência/proteção
    noDialog()
    txt('Não foi possível encerrar o acompanhamento'); txt(/Nenhum acompanhamento foi encerrado/)
    txt(DEL_BANNER); dis(ed(CC)); en(encerrar(CC)); cleanup()
    const anc = mount({ m: muts({ uncertainDeletions: [pend(), pend(2)], ...exists(1, 2) }) })
    click(encerrar(PCC)); dlgClick('Encerrar acompanhamento') // descendente com ancestral pendente
    called(anc.m.releaseDeleteTracking, 2); txt('Acompanhamento encerrado, região ainda protegida')
    txt(/continua protegido pela exclusão ainda não confirmada de “Controle de Constitucionalidade”/)
    cleanup()
    const mem = mount({ m: pendExists({ isDeletePersistenceUnavailable: true,
      uncertainEdits: [editPend(6)], isEditPersistenceUnavailable: true,
      editReconciliationResults: { 6: { status: 'different', topic: topicos[5] } } }) }) // só em memória
    expectTexts(AVISO, 1)
    txt(/acompanhamento desta exclusão está apenas em memória/); txt(/acompanhamento desta edição está apenas em memória/)
    const keep = () => usarAtuais(PDI); const retry = () => reaplicar(PDI)
    dis(cadastrarBtn(), ed(DF), add(DF), encerrar(CC), keep(), retry()) // bloqueio global até reconhecer
    en(consultarDel(CC), consultarEd(PDI), voltarBtn())
    click(consultarDel(CC)); await calledSoon(mem.m.reconcileDelete, 1)
    reconhecerAviso() // reconhecer libera e o aviso permanece
    en(cadastrarBtn(), ed(DF), add(DF), encerrar(CC), keep(), retry()); dis(ed(CC), ed(PDI)); cleanup()
    for (const over of [{ isDeletePersistenceUnavailable: true }, { isEditPersistenceUnavailable: true }]) {
      mount({ m: muts(over) }) // cada flag sozinha, sem pendência conhecida
      txt(AVISO); txt(/Não foi possível recuperar as pendências desta aba/); noTxt(DEL_BANNER); noTxt(EDIT_BANNER)
      dis(cadastrarBtn(), ed(DF), ex(DF)); en(voltarBtn())
      reconhecerAviso(); en(cadastrarBtn(), ed(DF), ex(DF))
      noBtn('Entendi, continuar'); cleanup()
    }; const aberto = mount(); press(CADASTRAR) // formulário aberto bloqueado até reconhecer
    const form = createForm(); set(form, DESC, 'Novo tópico')
    const m2 = muts({ isDeletePersistenceUnavailable: true }); aberto.swap(m2)
    const submitBtn = () => createForm().getByRole('button', { name: CADASTRAR })
    click(submitBtn()); await waitAssert(() => en(submitBtn())); notCalled(m2.createTopic)
    val(createForm().getByLabelText(DESC), 'Novo tópico'); reconhecerAviso(); click(submitBtn())
    await calledSoon(m2.createTopic, { descricao: 'Novo tópico', ordem: 2, topicoPaiId: null, status: 'Pendente' })
  })
  it('resolução de edição incerta: valores, decisões e modais', async () => {
    const edit = editPend(2, { descricao: 'Controle revisado', ordem: 3, topicoPaiId: 5, status: 'Estudado' })
    const different = { editReconciliationResults: { 2: { status: 'different', topic: topicos[1] } } }
    const keepBtn = () => usarAtuais(PCC); const retryBtn = () => reaplicar(PCC)
    const { swap } = mount({ m: muts({ uncertainEdits: [edit] }) })
    txt(/Valores enviados: “Controle revisado”, ordem 3, tópico pai Direitos Fundamentais/)
    noBtn(/Usar dados atuais|Reaplicar minhas/) // antes de different
    const m = muts({ uncertainEdits: [edit], ...different }); swap(m)
    en(keepBtn(), retryBtn()); click(keepBtn())
    expect(dlg()).toHaveTextContent(/nenhum PUT será enviado/); dis(cadastrarBtn(), voltarBtn())
    dlgClick('Usar dados atuais'); await calledSoon(m.keepCurrentTopicAfterUncertainEdit, 2)
    click(retryBtn())
    expect(dlg()).toHaveTextContent(/no máximo uma nova tentativa será enviada/)
    expect(dlg()).toHaveTextContent(/requisição original ainda pode ser concluída depois/)
    dlgClick('Cancelar'); notCalled(m.retryEditAfterUncertainOutcome)
    click(retryBtn()); dlgClick('Reaplicar alterações'); await calledSoon(m.retryEditAfterUncertainOutcome, 2)
    for (const state of [{ status: 'sync-failed', mode: 'edit', message: 'Lista desatualizada.' },
      { status: 'not-found', message: 'Não encontrada.' }]) {
      cleanup(); const gate = mount({ m: pendExists({ uncertainEdits: [edit], ...different, state }) })
      dis(keepBtn(), retryBtn(), encerrar(CC)) // decisões e liberação esperam o estado global
      en(consultarDel(CC), consultarEd(PCC))
      click(consultarDel(CC)); await calledSoon(gate.m.reconcileDelete, 1)
    }
  })
})
