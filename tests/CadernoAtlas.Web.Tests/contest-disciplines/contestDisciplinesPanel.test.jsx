import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { MutationSyncError } from '../../../src/CadernoAtlas.Web/src/features/shared/mutationOutcome'
import { DC, cadastrarBtn, consultarDel, disciplinas,
  ed, editForm, ex, excluirNov, fbtn, manter, mountPanel, reaplicar, requestedDC, setNome, usarAtuais,
  voltarBtn } from './contestDisciplinesTestHelpers.jsx'
import { AVISO_PERSISTENCIA as AVISO, DEL_BANNER, EDIT_BANNER, calledSoon, click, dis, dlg, dlgClick, en,
  expectTexts, formTester, mutationsMock, never as notCalled, noDialog, panelMount, press, reconhecerAviso,
  res as ok, times, txt, waitAssert } from './contestTestHarness.jsx'
const mocks = vi.hoisted(() => ({ useContestDisciplines: vi.fn(), useContestDisciplineMutations: vi.fn() }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplines', () => ({ useContestDisciplines: mocks.useContestDisciplines }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineMutations', () => ({ useContestDisciplineMutations: mocks.useContestDisciplineMutations }))
import Form from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/ContestDisciplineForm'
afterEach(() => { cleanup(); vi.clearAllMocks() })
const openEdit = (i = 0) => { click(ed(i)); return editForm() }
const muts = (over = {}) => mutationsMock(['createDiscipline', 'updateDiscipline', 'deleteDiscipline', 'reconcile',
  'reconcileDelete', 'retryDeleteAfterUncertain', 'keepDisciplineAfterUncertainDelete', 'reconcileEdit',
  'keepCurrentDisciplineAfterUncertainEdit', 'retryEditAfterUncertainOutcome'], over, { status: 'kept', discipline: DC })
const del1 = { concursoId: 10, disciplineId: 1, disciplineName: DC.nome, ordem: 0 }
const edit1 = { concursoId: 10, disciplineId: 1, disciplineName: DC.nome, requested: requestedDC }
const exists1 = { deleteReconciliationResults: { 1: { status: 'exists', discipline: DC } } }
const diff1 = { editReconciliationResults: { 1: { status: 'different', discipline: DC } } }
const mount = ({ listState = { status: 'success', data: disciplinas, error: null }, m = muts() } = {}) =>
  panelMount(mocks, 'useContestDisciplines', 'useContestDisciplineMutations', mountPanel, listState, m)
const { renderForm, submit, invalid, valid } = formTester(Form, { mode: 'create',
  initialValue: { nome: '', ordem: 3 }, mutationState: { status: 'idle' }, isListReady: true },
  /cadastrar disciplina|salvar alterações/i)
const nome = () => screen.getByLabelText('Nome da disciplina')
const set = (el, v) => fireEvent.change(el, { target: { value: v } })
describe('formulário de disciplina', () => {
  it('validações e payload', async () => {
    await invalid({}, () => set(nome(), 'A'.repeat(121)), 'com no mínimo 2 e no máximo 120 caracteres')
    await valid({}, () => set(nome(), '  Direito Civil  '), { nome: 'Direito Civil', ordem: 3 }) })
  it('MutationSyncError, bloqueios e incerteza', async () => {
    const sync = renderForm({ onSubmit: vi.fn().mockRejectedValue(new MutationSyncError('Lista desatualizada.')) })
    set(nome(), 'Direito Civil'); submit(); await waitAssert(() => times(sync.onSubmit, 1))
    await waitAssert(() => en(cadastrarBtn())); expect(screen.queryByRole('alert')).not.toBeInTheDocument(); cleanup()
    const { onReconcile } = renderForm({ mutationState: { status: 'uncertain', mode: 'create',
      message: 'Não foi possível confirmar o cadastro.', possibleMatch: null, reconciliationError: null } })
    press('Consultar antes de tentar novamente'); times(onReconcile, 1) }) })
describe('painel de disciplinas', () => {
  it('payloads de edição/exclusão', async () => {
    const edicao = mount(), formEdicao = openEdit(); setNome(formEdicao, 'Direito Penal')
    click(fbtn(formEdicao, 'Salvar alterações'))
    await calledSoon(edicao.m.updateDiscipline, 1, { nome: 'Direito Penal', ordem: 0 }, DC.nome); cleanup()
    const exclusao = mount(); click(ex(0)); within(dlg()).getByText(/Todos os tópicos e subtópicos associados/)
    dlgClick('Excluir disciplina'); await calledSoon(exclusao.m.deleteDiscipline, DC); times(exclusao.onRetry, 1) })
  it('incertas: proteção, independência, reconciliação e decisões', async () => {
    const m = muts({ uncertainDeletions: [del1], uncertainEdits: [edit1], ...diff1,
      deleteReconciliationResults: { 1: { status: 'exists', discipline: { ...DC, nome: 'Constitucional Renomeado', ordem: 7 } } },
      reconcileDelete: ok({ status: 'deleted' }), reconcileEdit: ok({ status: 'missing' }) })
    const painel = mount({ m }); txt(DEL_BANNER); txt(EDIT_BANNER)
    dis(ed(0), ex(0)); en(ed(1), ex(1), manter(), excluirNov(), usarAtuais(), reaplicar())
    click(consultarDel()); await calledSoon(m.reconcileDelete, 1); notCalled(m.reconcile); times(painel.onRetry, 1)
    click(usarAtuais()); dlg('Usar dados atuais'); notCalled(m.keepCurrentDisciplineAfterUncertainEdit)
    dlgClick('Usar dados atuais'); await calledSoon(m.keepCurrentDisciplineAfterUncertainEdit, 1)
    click(excluirNov()); within(dlg('Excluir novamente')).getByText(/Constitucional Renomeado.*ordem 7/)
    notCalled(m.retryDeleteAfterUncertain); dlgClick('Excluir novamente')
    await calledSoon(m.retryDeleteAfterUncertain, 1) })
  it('persistência indisponível: aviso, bloqueio até reconhecer, consulta e voltar livres', async () => {
    const painel = mount({ m: muts({ isDeletePersistenceUnavailable: true, isEditPersistenceUnavailable: true,
      uncertainDeletions: [del1], uncertainEdits: [edit1], ...exists1, ...diff1 }) })
    expectTexts(AVISO, 1); txt(/acompanhamento desta exclusão está apenas em memória/)
    dis(cadastrarBtn(), ed(1), ex(1), manter(), excluirNov(), usarAtuais(), reaplicar(), ed(0), ex(0))
    en(consultarDel(), voltarBtn()); click(consultarDel()); await calledSoon(painel.m.reconcileDelete, 1)
    reconhecerAviso(); en(cadastrarBtn(), ed(1), ex(1), manter(), excluirNov(), usarAtuais(), reaplicar())
    dis(ed(0), ex(0)); cleanup()
    // Diálogo aberto quando a indisponibilidade surge: confirmar não executa; após reconhecer, executa.
    const m1 = muts({ uncertainDeletions: [del1], ...exists1 }), p1 = mount({ m: m1 })
    click(manter()); dlg('Manter disciplina'); p1.swap({ ...m1, isDeletePersistenceUnavailable: true })
    dlgClick('Manter disciplina'); notCalled(m1.keepDisciplineAfterUncertainDelete); noDialog(); txt(AVISO)
    reconhecerAviso(); click(manter()); dlgClick('Manter disciplina')
    await calledSoon(m1.keepDisciplineAfterUncertainDelete, 1) }) })
