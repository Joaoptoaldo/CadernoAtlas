import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { clearAllUncertainDisciplineDeletions } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainDeletions'
import { clearAllUncertainDisciplineEdits } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainEdits'
import { CADASTRAR, CREATE_FORM, DC, LP, RL, cadastrarBtn, consultarDel, consultarEd, createForm, d,
  disciplinas as initial, ed, ex, excluirNov, fbtn, mountPanel, requestedDC as requested, setNome,
  EXCLUIR_NOV, MANTER, USAR } from './contestDisciplinesTestHelpers.jsx'
import { AVISO_PERSISTENCIA as AVISO, DEL_BANNER, EDIT_BANNER, click, dis, dlgClick, en, expectCount, expectTexts,
  failStorage, findBtn, findTxt, memoryApi, noForm, noTxt, press, reconhecerAviso, seedRecords, storedRecords, syncCreateApi, waitAssert } from './contestTestHarness.jsx'
const PATH = '/api/concursos/10/disciplinas', DA = d(4, 'Administrativo', 3)
const DEL_KEY = 'cadernoatlas:uncertain-discipline-deletions', EDIT_KEY = 'cadernoatlas:uncertain-discipline-edits'
const seed = (key, ids, extra) => seedRecords(key, ids.map((id) => ({ concursoId: 10, disciplineId: id,
  disciplineName: initial[id - 1].nome, ordem: initial[id - 1].ordem, ...extra(id), timestamp: Date.now() })))
const seedDeletions = (ids) => seed(DEL_KEY, ids, () => ({ operation: 'delete' }))
const seedEdits = (ids) => seed(EDIT_KEY, ids, (id) => ({ operation: 'edit',
  requested: id === 1 ? requested : { nome: 'Português Atualizada', ordem: 1 } }))
const servidor = (falhar = []) => memoryApi({ path: PATH, data: initial, created: DA, failMethods: falhar })
const contagem = expectCount, storedIds = (key) => storedRecords(key).map((x) => x.disciplineId)
async function cadastrar() { press(CADASTRAR); const form = createForm(); setNome(form, DA.nome); click(fbtn(form, CADASTRAR)) }
const clearAll = () => { clearAllUncertainDisciplineDeletions(); clearAllUncertainDisciplineEdits(); sessionStorage.clear() }
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); clearAll(); vi.clearAllMocks() })
describe('integração disciplinas (hooks reais)', () => {
  it('sync-failed sem repetir POST; decisão liberada após atualizar lista', async () => {
    seedDeletions([1]); let deleted = false
    const { count } = syncCreateApi({ path: PATH, initial, created: DA,
      afterList: () => (deleted ? [LP, RL, DA] : [...initial, DA]),
      extra: (m, url) => { if (m === 'GET' && url === `${PATH}/1`) return [DC]
        if (m === 'DELETE') { deleted = true; return [null, 204] } } })
    mountPanel(); await findTxt(DEL_BANNER); click(consultarDel()); await findBtn(EXCLUIR_NOV); await cadastrar()
    await findTxt('Operação realizada, mas a lista não foi atualizada'); contagem(count, 'POST', 1)
    click(consultarDel()); await waitAssert(() => contagem(count, 'GET', 2, `${PATH}/1`)); dis(excluirNov())
    press('Atualizar lista'); await waitAssert(() => noForm(CREATE_FORM)); await findTxt(DA.nome)
    contagem(count, 'POST', 1); await waitAssert(() => en(excluirNov()))
    click(excluirNov()); dlgClick('Excluir novamente'); await waitAssert(() => noTxt(DEL_BANNER))
    contagem(count, 'DELETE', 1) })
  it('usar atuais resolve 1 de 2 sem PUT', async () => {
    seedEdits([1, 2]); const { count } = servidor(); mountPanel()
    await waitAssert(() => expectTexts(EDIT_BANNER, 2)); click(consultarEd())
    click(await findBtn(USAR)); dlgClick('Usar dados atuais')
    await waitAssert(() => expectTexts(EDIT_BANNER, 1))
    contagem(count, 'GET', 2, `${PATH}/1`); contagem(count, 'PUT', 0) // consulta + reconfirmação, sem PUT
    expect(storedIds(EDIT_KEY)).toEqual([2]) })
  it('persistência indisponível: exclusão em memória, aviso, bloqueio e liberação', async () => {
    // Edição em memória: hook + painel mockado; aqui a exclusão real ponta a ponta.
    const setItem = failStorage(), { count } = servidor(['DELETE']); mountPanel(); await findTxt(DC.nome)
    click(ex(0)); dlgClick('Excluir disciplina'); await findTxt(AVISO)
    contagem(count, 'DELETE', 1)
    expect(sessionStorage.getItem(DEL_KEY)).toBeNull() // nada gravado: proteção só em memória
    dis(cadastrarBtn(), ed(1), ex(1)); reconhecerAviso(); dis(ed(0), ex(0))
    click(consultarDel()); click(await findBtn(MANTER)); dlgClick('Manter disciplina')
    await waitAssert(() => noTxt(DEL_BANNER)); contagem(count, 'DELETE', 1); setItem.mockRestore() }) })
