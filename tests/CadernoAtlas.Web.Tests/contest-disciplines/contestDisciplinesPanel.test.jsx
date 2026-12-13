import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { MutationSyncError } from '../../../src/CadernoAtlas.Web/src/features/shared/mutationOutcome'
import { CADASTRAR, CREATE_FORM, DC, EDIT_FORM, LP, cadastrarBtn, consultarDel, consultarEd, createForm,
  disciplinas, ed, editForm, ex, excluirNov, fbtn, manter, mountPanel, reaplicar, requestedDC, setNome, usarAtuais,
  voltarBtn } from './contestDisciplinesTestHelpers.jsx'
import { AVISO_PERSISTENCIA as AVISO, DEL_BANNER, EDIT_BANNER, btns, click, dis, dlg, en, expectTexts, mutationsMock,
  noDialog, noForm, press, reconhecerAviso, txt } from './contestTestHarness.jsx'
const mocks = vi.hoisted(() => ({ useContestDisciplines: vi.fn(), useContestDisciplineMutations: vi.fn(), useContestTopics: vi.fn(), useContestTopicMutations: vi.fn() }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplines', () => ({ useContestDisciplines: mocks.useContestDisciplines }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineMutations', () => ({ useContestDisciplineMutations: mocks.useContestDisciplineMutations }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopics', () => ({ useContestTopics: mocks.useContestTopics }))
vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicMutations', () => ({ useContestTopicMutations: mocks.useContestTopicMutations }))
import Form from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/ContestDisciplineForm'
import { called, calledSoon, dlgClick, formTester, never as notCalled, panelMount, res as ok, times, waitAssert } from './contestTestHarness.jsx'
afterEach(() => { cleanup(); vi.clearAllMocks() })
const openCreate = () => { press(CADASTRAR); return createForm() }
const openEdit = (i = 0) => { click(ed(i)); return editForm() }
const muts = (over = {}) => mutationsMock(['createDiscipline', 'updateDiscipline', 'deleteDiscipline', 'reconcile',
  'reconcileDelete', 'retryDeleteAfterUncertain', 'keepDisciplineAfterUncertainDelete', 'reconcileEdit',
  'keepCurrentDisciplineAfterUncertainEdit', 'retryEditAfterUncertainOutcome'], over, { status: 'kept', discipline: DC })
const del1 = { concursoId: 10, disciplineId: 1, disciplineName: DC.nome, ordem: 0 }
const del2 = { ...del1, disciplineId: 2, disciplineName: LP.nome, ordem: 1 }
const edit1 = { concursoId: 10, disciplineId: 1, disciplineName: DC.nome, requested: requestedDC }
const exists1 = { deleteReconciliationResults: { 1: { status: 'exists', discipline: DC } } }
const diff1 = { editReconciliationResults: { 1: { status: 'different', discipline: DC } } }
const uncertainCreate = { status: 'uncertain', mode: 'create', message: 'Não confirmado.', possibleMatch: null, reconciliationError: null }
const syncFailed = { status: 'sync-failed', mode: 'create', message: 'Lista desatualizada.' }
const mount = ({ listState = { status: 'success', data: disciplinas, error: null }, m = muts() } = {}) =>
  panelMount(mocks, 'useContestDisciplines', 'useContestDisciplineMutations', mountPanel, listState, m)
const { renderForm, submit, invalid, valid } = formTester(Form, { mode: 'create',
  initialValue: { nome: '', ordem: 3 }, mutationState: { status: 'idle' }, isListReady: true },
  /cadastrar disciplina|salvar alterações/i)
const nome = () => screen.getByLabelText('Nome da disciplina'); const ordem = () => screen.getByLabelText('Ordem de apresentação')
const set = (el, v) => fireEvent.change(el, { target: { value: v } })
const uncertain = { ...uncertainCreate, message: 'Não foi possível confirmar o cadastro.' }

describe('formulário de disciplina', () => {
  it('validações e payload', async () => {
    for (const valor of ['A', 'A'.repeat(121)])
      await invalid({}, () => set(nome(), valor), 'com no mínimo 2 e no máximo 120 caracteres')
    const onSubmit = await valid({}, () => set(nome(), '  Direito Civil  '), { nome: 'Direito Civil', ordem: 3 })
    expect(Object.keys(onSubmit.mock.calls[0][0])).toEqual(['nome', 'ordem'])
  })
  it('MutationSyncError, bloqueios e incerteza', async () => {
    const sync = renderForm({ onSubmit: vi.fn().mockRejectedValue(new MutationSyncError('Lista desatualizada.')) })
    set(nome(), 'Direito Civil'); submit(); await waitAssert(() => times(sync.onSubmit, 1))
    await waitAssert(() => en(cadastrarBtn()))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument(); cleanup() // sem alerta local nem repetição
    renderForm({ mutationState: syncFailed }); dis(nome(), ordem(), cadastrarBtn()); cleanup()
    const { onReconcile } = renderForm({ mutationState: uncertain })
    press('Consultar antes de tentar novamente'); times(onReconcile, 1)
  })
})

describe('painel de disciplinas', () => {
  it('ordem sugerida e payloads de edição/exclusão', async () => {
    mount(); press(CADASTRAR)
    expect(createForm().getByLabelText('Ordem de apresentação')).toHaveValue(3); cleanup()
    const edicao = mount(); const formEdicao = openEdit()
    setNome(formEdicao, 'Direito Penal'); click(fbtn(formEdicao, 'Salvar alterações'))
    await calledSoon(edicao.m.updateDiscipline, 1, { nome: 'Direito Penal', ordem: 0 }, DC.nome); cleanup()
    const exclusao = mount(); click(ex(0)); within(dlg()).getByText(/Todos os tópicos e subtópicos associados/)
    dlgClick('Cancelar'); notCalled(exclusao.m.deleteDiscipline)
    click(ex(0)); dlgClick('Excluir disciplina')
    await calledSoon(exclusao.m.deleteDiscipline, DC); times(exclusao.onRetry, 1)
  })

  it('incertas: proteção, independência, reconciliação individual, decisões e concorrência', async () => {
    const m = muts({ uncertainDeletions: [del1], uncertainEdits: [edit1], ...diff1,
      deleteReconciliationResults: { 1: { status: 'exists', discipline: { ...DC, nome: 'Constitucional Renomeado', ordem: 7 } } },
      reconcileDelete: ok({ status: 'deleted' }), reconcileEdit: ok({ status: 'missing' }) })
    const painel = mount({ m })
    txt(DEL_BANNER); txt(EDIT_BANNER); txt(/“Constitucional Renomeado”, ordem 7/)
    txt(/não garante que a requisição de exclusão anterior/i)
    dis(ed(0), ex(0)); en(ed(1), ex(1))
    en(manter(), excluirNov(), usarAtuais(), reaplicar(), consultarDel(), consultarEd())
    click(consultarDel()); await calledSoon(m.reconcileDelete, 1); notCalled(m.reconcile); times(painel.onRetry, 1)
    const formOutra = openEdit(1); click(consultarEd()) // consultar não fecha o formulário de outra disciplina
    await calledSoon(m.reconcileEdit, 1); editForm(); click(fbtn(formOutra, 'Cancelar')); noForm(EDIT_FORM)
    click(reaplicar()); within(dlg('Reaplicar alterações')).getByText(/Constitucional Atualizado.*ordem 5/)
    notCalled(m.retryEditAfterUncertainOutcome); dlgClick('Cancelar')
    click(usarAtuais()); dlg('Usar dados atuais'); notCalled(m.keepCurrentDisciplineAfterUncertainEdit)
    dlgClick('Usar dados atuais'); await calledSoon(m.keepCurrentDisciplineAfterUncertainEdit, 1)
    click(excluirNov()); within(dlg('Excluir novamente')).getByText(/Constitucional Renomeado.*ordem 7/)
    notCalled(m.retryDeleteAfterUncertain); dlgClick('Excluir novamente')
    await calledSoon(m.retryDeleteAfterUncertain, 1); cleanup()
    for (const state of [uncertainCreate, syncFailed, { status: 'not-found', message: 'Não encontrado.' }]) {
      const p = mount({ m: muts({ state, uncertainDeletions: [del1], uncertainEdits: [edit1], ...exists1, ...diff1,
        reconcileDelete: ok({ status: 'deleted' }) }) })
      dis(manter(), excluirNov(), usarAtuais(), reaplicar()); en(consultarDel(), consultarEd()) // decisões esperam, consultas não
      if (state.status === 'sync-failed') {
        click(consultarDel()); await calledSoon(p.m.reconcileDelete, 1); notCalled(p.onRetry)
      }
      cleanup()
    }
    mount({ m: muts({ uncertainDeletions: [del1, del2], isReconciling: true,
      deleteResolutionInProgress: { disciplineId: 2, action: 'reconcile' } }) })
    expectTexts(DEL_BANNER, 2); dis(consultarDel())
    expect(consultarDel(LP.nome)).toHaveTextContent('Consultando...'); dis(consultarDel(LP.nome))
  })

  it('persistência indisponível: aviso, bloqueio até reconhecer, consulta e voltar livres', async () => {
    const painel = mount({ m: muts({ isDeletePersistenceUnavailable: true, isEditPersistenceUnavailable: true,
      uncertainDeletions: [del1], uncertainEdits: [edit1], ...exists1, ...diff1 }) })
    expectTexts(AVISO, 1)
    txt(/acompanhamento desta exclusão está apenas em memória/); txt(/acompanhamento desta edição está apenas em memória/)
    dis(cadastrarBtn(), ed(1), ex(1), manter(), excluirNov(), usarAtuais(), reaplicar(), ed(0), ex(0))
    en(consultarDel(), voltarBtn())
    click(consultarDel()); await calledSoon(painel.m.reconcileDelete, 1)
    reconhecerAviso() // aviso permanece após reconhecer
    en(cadastrarBtn(), ed(1), ex(1), manter(), excluirNov(), usarAtuais(), reaplicar())
    dis(ed(0), ex(0)); cleanup()
    const decisoes = [ // [abrir, diálogo/confirmação, ação, flag, confirma depois?]
      [manter, 'Manter disciplina', 'keepDisciplineAfterUncertainDelete', 'isDeletePersistenceUnavailable', true],
      [excluirNov, 'Excluir novamente', 'retryDeleteAfterUncertain', 'isDeletePersistenceUnavailable'],
      [reaplicar, 'Reaplicar alterações', 'retryEditAfterUncertainOutcome', 'isEditPersistenceUnavailable'],
      [usarAtuais, 'Usar dados atuais', 'keepCurrentDisciplineAfterUncertainEdit', 'isEditPersistenceUnavailable'],
    ]
    for (const [abrir, dialog, acao, flag, depoisConfirma] of decisoes) {
      const base = flag === 'isDeletePersistenceUnavailable'
        ? { uncertainDeletions: [del1], ...exists1 } : { uncertainEdits: [edit1], ...diff1 }
      const m = muts(base); const p = mount({ m }); click(abrir()); dlg(dialog); p.swap({ ...m, [flag]: true })
      click(within(dlg(dialog)).getByRole('button', { name: dialog }))
      notCalled(m[acao]); noDialog(); txt(AVISO)
      if (depoisConfirma) {
        reconhecerAviso(); click(abrir()); click(within(dlg(dialog)).getByRole('button', { name: dialog }))
        await calledSoon(m[acao], 1)
      }
      cleanup()
    }
    const comForm = mount(); const form = openCreate(); setNome(form, 'Penal')
    const m = muts({ isDeletePersistenceUnavailable: true }); comForm.swap(m)
    const f2 = createForm(); dis(fbtn(f2, CADASTRAR))
    expect(f2.getByLabelText('Nome da disciplina')).toHaveValue('Penal')
    click(fbtn(f2, CADASTRAR)); notCalled(m.createDiscipline); reconhecerAviso()
    click(fbtn(f2, CADASTRAR)); await calledSoon(m.createDiscipline, { nome: 'Penal', ordem: 3 })
  })
})

describe('navegação disciplinas → tópicos', () => {
  it('abre, volta e respeita bloqueios por pendência', () => {
    mocks.useContestTopics.mockReturnValue({ state: { status: 'success', data: [], error: null }, retry: vi.fn() })
    mocks.useContestTopicMutations.mockReturnValue(muts())
    const topicos = () => btns(/^Gerenciar tópicos de /); const heading = (name) => screen.getByRole('heading', { name })
    const painel = mount(); click(topicos()[1])
    expect(heading('Tópicos do edital')).toBeInTheDocument()
    called(mocks.useContestTopics, { concursoId: 10, disciplinaId: 2, active: true })
    press('Voltar às disciplinas'); notCalled(painel.onBack); cleanup()
    mount({ m: muts({ uncertainDeletions: [del1] }) }); dis(topicos()[0]); en(topicos()[1]); cleanup()
    mount({ m: muts({ uncertainEdits: [edit1] }) }); topicos().forEach((b) => expect(b).toBeEnabled()); cleanup()
  })
})
