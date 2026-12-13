import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { clearAllUncertainDisciplineDeletions } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainDeletions'
import { clearAllUncertainDisciplineEdits } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainEdits'
import { CADASTRAR, CREATE_FORM, DC, EDIT_FORM, LP, RL, cadastrarBtn, consultarDel, consultarEd, createForm, d,
  disciplinas as initial, ed, editForm, ex, excluirNov, fbtn, mountPanel, requestedDC as requested, setNome, voltarBtn,
  EXCLUIR_NOV, MANTER, REAPLICAR, USAR } from './contestDisciplinesTestHelpers.jsx'
import { AVISO_PERSISTENCIA as AVISO, DEL_BANNER, EDIT_BANNER, click, dis, dlgClick, en, expectCount, expectTexts,
  failStorage, findBtn, findTxt, memoryApi, mockFetchApi as api, netFail, noForm, noTxt, press, reconhecerAviso, setField,
  noBtn, seedRecords, storedRecords, syncCreateApi, txt, waitAssert } from './contestTestHarness.jsx'
// Integração painel + hooks reais, fetch mockado.
const PATH = '/api/concursos/10/disciplinas'; const DA = d(4, 'Administrativo', 3)
const updatedDC = { ...DC, ...requested }
const DEL_KEY = 'cadernoatlas:uncertain-discipline-deletions'; const EDIT_KEY = 'cadernoatlas:uncertain-discipline-edits'
const seed = (key, ids, extra) => seedRecords(key, ids.map((id) => ({
  concursoId: 10, disciplineId: id, disciplineName: initial[id - 1].nome, ordem: initial[id - 1].ordem, ...extra(id), timestamp: Date.now() })))
const seedDeletions = (ids) => seed(DEL_KEY, ids, () => ({ operation: 'delete' }))
const seedEdits = (ids) => seed(EDIT_KEY, ids, (id) => ({ operation: 'edit',
  requested: id === 1 ? requested : { nome: 'Português Atualizada', ordem: 1 } }))
const servidor = (falhar = []) => memoryApi({ path: PATH, data: initial, created: DA, failMethods: falhar })
const contagem = expectCount
async function cadastrar() {
  press(CADASTRAR); const form = createForm(); setNome(form, DA.nome); click(fbtn(form, CADASTRAR))
}
const clearAll = () => { clearAllUncertainDisciplineDeletions(); clearAllUncertainDisciplineEdits(); sessionStorage.clear() }
const reset = () => { cleanup(); clearAll() }
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); clearAll(); vi.clearAllMocks() })

describe('integração disciplinas (hooks reais)', () => {
  it('independentes com exclusão incerta restaurada', async () => {
    seedDeletions([1]); const { calls, count } = servidor(); mountPanel()
    await findTxt(DEL_BANNER); dis(ed(0), ex(0))
    await cadastrar(); await findTxt(DA.nome); click(ex(2)); dlgClick('Excluir disciplina')
    await waitAssert(() => noTxt(RL.nome)); contagem(count, 'POST', 1); contagem(count, 'DELETE', 1, `${PATH}/3`)
    expect(calls.find((c) => c.method === 'POST').body).toEqual({ nome: DA.nome, ordem: 3 })
    expect(storedRecords(DEL_KEY).map((x) => x.disciplineId)).toEqual([1])
  })

  it('sync-failed sem repetir POST; PUT incerto e iguais sem novo PUT', async () => {
    seedDeletions([1]); let deleted = false
    const { count } = syncCreateApi({ path: PATH, initial, created: DA,
      afterList: () => (deleted ? [LP, RL, DA] : [...initial, DA]),
      extra: (m, url) => {
        if (m === 'GET' && url === `${PATH}/1`) return [DC]
        if (m === 'DELETE') { deleted = true; return [null, 204] } } })
    mountPanel(); await findTxt(DEL_BANNER); click(consultarDel())
    await findBtn(EXCLUIR_NOV); await cadastrar()
    await findTxt('Operação realizada, mas a lista não foi atualizada'); contagem(count, 'POST', 1)
    click(consultarDel())
    await waitAssert(() => contagem(count, 'GET', 2, `${PATH}/1`)); dis(excluirNov())
    press('Atualizar lista'); await waitAssert(() => noForm(CREATE_FORM)); await findTxt(DA.nome)
    contagem(count, 'POST', 1); await waitAssert(() => en(excluirNov()))
    click(excluirNov()); dlgClick('Excluir novamente'); await waitAssert(() => noTxt(DEL_BANNER))
    contagem(count, 'DELETE', 1); contagem(count, 'POST', 1)
    reset()
    const segundo = api((m, url) => {
      if (m === 'GET' && url === PATH) return [initial]
      if (m === 'GET' && url === `${PATH}/1`) return [updatedDC]
      if (m === 'PUT') netFail()
    })
    mountPanel(); await findTxt(DC.nome); click(ed(0)); const form = editForm(); setNome(form, requested.nome)
    setField(form, 'Ordem de apresentação', '5')
    click(fbtn(form, 'Salvar alterações'))
    await waitAssert(() => expectTexts(EDIT_BANNER, 2)); contagem(segundo.count, 'PUT', 1)
    expect(storedRecords(EDIT_KEY)[0]).toMatchObject({ disciplineId: 1, requested })
    click(fbtn(editForm(), 'Cancelar')); await waitAssert(() => noForm(EDIT_FORM)); click(consultarEd())
    await waitAssert(() => noTxt(EDIT_BANNER)); contagem(segundo.count, 'PUT', 1)
    expect(storedRecords(EDIT_KEY)).toEqual([]); reset()
    let listCalls404 = 0 // DELETE 404 + atualização 404: not-found bloqueia mutações, voltar livre
    const terceiro = api((m, url) => {
      if (m === 'GET' && url === PATH) { listCalls404 += 1
        return listCalls404 === 1 ? [initial] : [{ message: 'O concurso selecionado não foi encontrado.' }, 404] }
      if (m === 'DELETE') return [{ message: 'Disciplina não encontrada.' }, 404]
    })
    const { onBack } = mountPanel(); await findTxt(DC.nome)
    click(ex(0)); dlgClick('Excluir disciplina'); await findTxt('A lista pode estar desatualizada')
    txt(DC.nome); dis(cadastrarBtn(), ed(0), ex(0)); en(voltarBtn())
    press('Voltar ao concurso'); expect(onBack).toHaveBeenCalledTimes(1)
    contagem(terceiro.count, 'DELETE', 1); contagem(terceiro.count, 'GET', 2, PATH)
  })

  it('usar atuais resolve 1 de 2; reaplicar 1 PUT e nova falha exige consulta', async () => {
    seedEdits([1, 2]); const { count } = servidor(); mountPanel()
    await waitAssert(() => expectTexts(EDIT_BANNER, 2)); click(consultarEd())
    click(await findBtn(USAR)); dlgClick('Usar dados atuais')
    await waitAssert(() => expectTexts(EDIT_BANNER, 1))
    contagem(count, 'GET', 2, `${PATH}/1`); contagem(count, 'PUT', 0) // consulta + reconfirmação, sem PUT
    expect(storedRecords(EDIT_KEY).map((x) => x.disciplineId)).toEqual([2])
    reset(); seedEdits([1])
    const segundo = servidor(); mountPanel(); await findTxt(EDIT_BANNER); click(consultarEd())
    click(await findBtn(REAPLICAR)); dlgClick('Reaplicar alterações')
    await waitAssert(() => noTxt(EDIT_BANNER)); contagem(segundo.count, 'PUT', 1)
    expect(segundo.calls.find((c) => c.method === 'PUT').body).toEqual(requested)
    reset(); seedEdits([1]) // nova falha na reaplicação volta a exigir consulta
    servidor(['PUT']); mountPanel(); await findTxt(EDIT_BANNER); click(consultarEd())
    click(await findBtn(REAPLICAR)); dlgClick('Reaplicar alterações')
    await findTxt(/não foi possível confirmar o resultado da reaplicação/i); expect(storedRecords(EDIT_KEY)).toHaveLength(1)
    noBtn(REAPLICAR); en(consultarEd())
  })

  it('persistência indisponível: edição e exclusão em memória, aviso, bloqueio e liberação', async () => {
    // Mesmo fluxo nas duas operações: gravação falhando, proteção só em
    // memória, bloqueio até reconhecer e resolução sem repetir a mutação.
    async function emMemoria({ metodo, chave, banner, memoria, agir, preparar, consultar, decidir }) {
      const setItem = failStorage(); const { count } = servidor([metodo])
      mountPanel(); await findTxt(DC.nome); await agir(); await findTxt(AVISO)
      txt(memoria); contagem(count, metodo, 1)
      expect(sessionStorage.getItem(chave)).toBeNull() // nada gravado: proteção só em memória
      dis(cadastrarBtn(), ed(1), ex(1))
      if (preparar) await preparar()
      reconhecerAviso(); dis(ed(0), ex(0))
      click(consultar()); await decidir()
      await waitAssert(() => noTxt(banner)); contagem(count, metodo, 1)
      setItem.mockRestore(); reset()
    }
    await emMemoria({ metodo: 'PUT', chave: EDIT_KEY, banner: EDIT_BANNER,
      memoria: /acompanhamento desta edição está apenas em memória/,
      agir: () => { click(ed(0)); const form = editForm(); setNome(form, requested.nome)
        setField(form, 'Ordem de apresentação', '5')
        click(fbtn(form, 'Salvar alterações')) },
      preparar: async () => { click(fbtn(editForm(), 'Cancelar')); await waitAssert(() => noForm(EDIT_FORM)) },
      consultar: consultarEd,
      decidir: async () => { click(await findBtn(USAR)); dlgClick('Usar dados atuais') } })
    await emMemoria({ metodo: 'DELETE', chave: DEL_KEY, banner: DEL_BANNER,
      memoria: /acompanhamento desta exclusão está apenas em memória/,
      agir: () => { click(ex(0)); dlgClick('Excluir disciplina') },
      consultar: consultarDel,
      decidir: async () => { click(await findBtn(MANTER)); dlgClick('Manter disciplina') } })
  })
})
