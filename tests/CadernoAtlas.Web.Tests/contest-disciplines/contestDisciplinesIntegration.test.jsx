import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Panel from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/ContestDisciplinesPanel'
import { clearAllUncertainDisciplineDeletions } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainDeletions'
import { clearAllUncertainDisciplineEdits } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainEdits'
// Integração painel + hooks reais, fetch mockado.
const PATH = '/api/concursos/10/disciplinas'; const contest = { id: 10, nome: 'Concurso' }
const d = (id, nome, ordem) => ({ id, concursoId: 10, nome, ordem }); const DC = d(1, 'Constitucional', 0); const LP = d(2, 'Português', 1)
const RL = d(3, 'Lógico', 2); const DA = d(4, 'Administrativo', 3); const initial = [DC, LP, RL]
const DEL_KEY = 'cadernoatlas:uncertain-discipline-deletions'; const EDIT_KEY = 'cadernoatlas:uncertain-discipline-edits'
const requested = { nome: 'Constitucional Atualizado', ordem: 5 }; const updatedDC = { ...DC, ...requested }
const seed = (key, ids, extra) => sessionStorage.setItem(key, JSON.stringify(ids.map((id) => ({
  concursoId: 10, disciplineId: id, disciplineName: initial[id - 1].nome, ordem: initial[id - 1].ordem, ...extra(id), timestamp: Date.now() }))))
const seedDeletions = (ids) => seed(DEL_KEY, ids, () => ({ operation: 'delete' })); const seedEdits = (ids) => seed(EDIT_KEY, ids, (id) => ({ operation: 'edit',
  requested: id === 1 ? requested : { nome: 'Português Atualizada', ordem: 1 } }))
const stored = (key) => JSON.parse(sessionStorage.getItem(key) ?? '[]')
// handler -> [data, status?] ou lança (rede).
function api(handler) {
  const calls = []
  vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url
    const method = init.method ?? 'GET'
    const body = init.body ? JSON.parse(init.body) : null
    calls.push({ method, url, body })
    const result = handler(method, url, body)
    if (!result) throw new Error(`fetch inesperado: ${method} ${url}`)
    const [data, status = 200] = result
    return { ok: status >= 200 && status < 300, status, json: async () => data }
  }))
  return { calls, count: (m, url) => calls.filter((c) => c.method === m && (!url || c.url === url)).length }
}
const netFail = () => { throw new TypeError('Failed to fetch') }
// GET lista (valor ou função), GET /1 = DC, mutação delegada; resto é erro.
function restoredApi(mutation, listData = initial) {
  return api((m, url, body) => {
    if (m === 'GET' && url === PATH) return [typeof listData === 'function' ? listData() : listData]
    if (m === 'GET' && url === `${PATH}/1`) return [DC]
    return mutation(m, url, body)
  })
}
function mount() { const onBack = vi.fn(); render(<Panel contest={contest} onBack={onBack} />); return onBack }
const btn = (name) => screen.getByRole('button', { name }); const press = (name) => fireEvent.click(btn(name))
const fbtn = (form, name) => form.getByRole('button', { name })
const dlg = (name) => screen.getByRole('dialog', name ? { name } : undefined); const findTxt = (t) => screen.findByText(t)
const btns = (name) => screen.getAllByRole('button', { name }); const ed = (i) => btns('Editar')[i]; const ex = (i) => btns('Excluir')[i]
const click = (el) => fireEvent.click(el); const CREATE_FORM = 'Formulário de cadastro de disciplina'
const EDIT_FORM = 'Formulário de edição de disciplina'; const DEL_BANNER = 'Resultado da exclusão ainda não confirmado'
const banners = (n) => expect(screen.getAllByText(DEL_BANNER)).toHaveLength(n)
const EDIT_BANNER = 'Resultado da edição ainda não confirmado'; const formOf = (name) => within(screen.getByRole('form', { name }))
const noForm = (name) => expect(screen.queryByRole('form', { name })).not.toBeInTheDocument()
const setNome = (form, v) => fireEvent.change(form.getByLabelText('Nome da disciplina'), { target: { value: v } })
async function cadastrar() {
  press('Cadastrar disciplina')
  const form = formOf(CREATE_FORM); setNome(form, DA.nome)
  click(fbtn(form, 'Cadastrar disciplina'))
}
const dlgClick = (name) => click(within(dlg()).getByRole('button', { name }))
const clearAll = () => { clearAllUncertainDisciplineDeletions(); clearAllUncertainDisciplineEdits(); sessionStorage.clear() }
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks()
  clearAll(); vi.clearAllMocks() })
const txt = (t) => expect(screen.getByText(t)).toBeInTheDocument(); const noTxt = (t) => expect(screen.queryByText(t)).not.toBeInTheDocument()
const dis = (...els) => els.forEach((e) => expect(e).toBeDisabled()); const en = (...els) => els.forEach((e) => expect(e).toBeEnabled())
const manter = () => btn(`Manter disciplina ${DC.nome} e liberar edição`); const excluirNov = () => btn(`Excluir novamente a disciplina ${DC.nome}`)
const consultarEd = () => btn(`Consultar novamente a edição de ${DC.nome}`); const findBtn = (name) => screen.findByRole('button', { name })
const times = (fn, n) => expect(fn).toHaveBeenCalledTimes(n); const until = (fn) => waitFor(fn)
describe('integração disciplinas (hooks reais)', () => {
  it('DELETE 404 bloqueia mutações enquanto atualização termina em 404', async () => {
    let listCalls = 0
    const { count } = api((m, url) => {
      if (m === 'GET' && url === PATH) { listCalls += 1
        return listCalls === 1 ? [initial] : [{ message: 'O concurso selecionado não foi encontrado.' }, 404] }
      if (m === 'DELETE') return [{ message: 'Disciplina não encontrada.' }, 404]
    })
    const onBack = mount(); await findTxt(DC.nome)
    click(ex(0)); dlgClick('Excluir disciplina'); await findTxt('A lista pode estar desatualizada'); txt(DC.nome); dis(btn('Cadastrar disciplina'))
    dis(ed(0)); dis(ex(0)); press('Voltar ao concurso'); times(onBack, 1); expect(count('DELETE')).toBe(1)
  })
  it('independentes com incertas restauradas; manter resolve 1 de 2', async () => {
    seedDeletions([1])
    let data = [...initial]
    const { count } = api((m, url, body) => {
      if (m === 'GET' && url === PATH) return [data]
      if (m === 'POST') { if (!data.some((x) => x.id === 4)) data = [...data, DA]; return [DA, 201] }
      if (m === 'PUT' && url === `${PATH}/2`) {
        const upd = { ...LP, nome: body.nome }; data = data.map((x) => (x.id === 2 ? upd : x)); return [upd] }
      if (m === 'DELETE') { data = data.filter((x) => `${PATH}/${x.id}` !== url); return [null, 204] }
    })
    mount(); await findTxt(DEL_BANNER); dis(ed(0)); dis(ex(0))
    en(ed(1)); en(btn('Voltar ao concurso')); await cadastrar(); await findTxt(DA.nome); txt(DEL_BANNER); click(ed(1))
    const form = formOf(EDIT_FORM); setNome(form, 'Português Atualizada')
    click(fbtn(form, 'Salvar alterações')); await findTxt('Português Atualizada')
    click(ex(2)); dlgClick('Excluir disciplina'); await until(() => noTxt(RL.nome))
    expect(count('POST')).toBe(1); expect(count('PUT')).toBe(1); expect(count('DELETE')).toBe(1)
    expect(stored(DEL_KEY)).toEqual([expect.objectContaining({ concursoId: 10, disciplineId: 1 })]); dis(ed(0))
    cleanup(); clearAll(); seedEdits([1]) // independentes com edição
    mount(); await findTxt(EDIT_BANNER); dis(ed(0)); en(ed(1)); await cadastrar(); await until(() => en(ex(2))); click(ex(2))
    click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Excluir disciplina' }))
    await until(() => expect(count('DELETE')).toBe(2)); expect(count('POST')).toBe(2); txt(EDIT_BANNER); expect(stored(EDIT_KEY)).toHaveLength(1)
    cleanup(); clearAll(); seedDeletions([1, 2]) // manter resolve 1 de 2
    const { count: count2 } = restoredApi(() => undefined)
    mount(); expect(await screen.findAllByText(DEL_BANNER)).toHaveLength(2); click(btn(`Consultar novamente a exclusão de ${DC.nome}`))
    click(await findBtn(`Manter disciplina ${DC.nome} e liberar edição`)); expect(stored(DEL_KEY)).toHaveLength(2)
    dlgClick('Manter disciplina'); await until(() => banners(1)); txt(/Exclusão de “Português” não confirmada/)
    expect(count2('GET', `${PATH}/1`)).toBe(2) // consulta + reconfirmação
    expect(stored(DEL_KEY)).toEqual([expect.objectContaining({ disciplineId: 2 })]); await until(() => en(ed(0))); dis(ed(1)); en(ed(2))
  })
  it('sync-failed sem repetir POST; PUT incerto e iguais sem novo PUT', async () => {
    seedDeletions([1]); let listCalls = 0; let deleted = false
    const { count } = api((m, url) => {
      if (m === 'GET' && url === PATH) { listCalls += 1
        if (listCalls === 3) netFail()
        return [listCalls >= 4 ? (deleted ? [LP, RL, DA] : [...initial, DA]) : initial] }
      if (m === 'POST') return [DA, 201]
      if (m === 'GET' && url === `${PATH}/1`) return [DC]
      if (m === 'DELETE') { deleted = true; return [null, 204] }
    })
    mount(); await findTxt(DEL_BANNER); click(btn(`Consultar novamente a exclusão de ${DC.nome}`))
    expect(await findBtn(`Excluir novamente a disciplina ${DC.nome}`)).toBeEnabled(); await cadastrar()
    await findTxt('Operação realizada, mas a lista não foi atualizada'); expect(count('POST')).toBe(1)
    dis(manter()); dis(excluirNov()); expect(count('DELETE')).toBe(0); click(btn(`Consultar novamente a exclusão de ${DC.nome}`))
    await until(() => expect(count('GET', `${PATH}/1`)).toBe(2)); dis(excluirNov())
    press('Atualizar lista'); await until(() => noForm(CREATE_FORM)); await findTxt(DA.nome); expect(count('POST')).toBe(1); await until(() => en(excluirNov()))
    click(excluirNov()); dlgClick('Excluir novamente'); await until(() => noTxt(DEL_BANNER))
    expect(count('DELETE')).toBe(1); expect(count('GET', `${PATH}/1`)).toBe(3); expect(count('POST')).toBe(1); expect(stored(DEL_KEY)).toEqual([]); cleanup()
    const { count: count2 } = api((m, url) => {
      if (m === 'GET' && url === PATH) return [initial]
      if (m === 'GET' && url === `${PATH}/1`) return [updatedDC]
      if (m === 'PUT') netFail()
    })
    mount(); await findTxt(DC.nome); click(ed(0))
    const form = formOf(EDIT_FORM); setNome(form, requested.nome)
    fireEvent.change(form.getByLabelText('Ordem de apresentação'), { target: { value: '5' } })
    click(fbtn(form, 'Salvar alterações')); expect(await screen.findAllByText(EDIT_BANNER)).toHaveLength(2); expect(count2('PUT')).toBe(1)
    expect(stored(EDIT_KEY)).toEqual([expect.objectContaining({ disciplineId: 1, requested })])
    const protectedForm = formOf(EDIT_FORM)
    expect(protectedForm.getByLabelText('Nome da disciplina')).toBeDisabled(); expect(fbtn(protectedForm, 'Salvar alterações')).toBeDisabled()
    click(fbtn(protectedForm, 'Cancelar')); await until(() => noForm(EDIT_FORM))
    txt(EDIT_BANNER); expect(stored(EDIT_KEY)).toHaveLength(1); en(btn('Voltar ao concurso')); dis(ed(0)); en(ed(1))
    click(consultarEd()) // iguais: sem novo PUT
    await until(() => noTxt(EDIT_BANNER)); expect(count2('PUT')).toBe(1); expect(stored(EDIT_KEY)).toEqual([]); await until(() => en(ed(0)))
  })
  it('usar atuais resolve 1 de 2; reaplicar 1 PUT e nova falha exige consulta', async () => {
    seedEdits([1, 2])
    const { count } = restoredApi(() => undefined)
    mount(); expect(await screen.findAllByText(EDIT_BANNER)).toHaveLength(2); click(consultarEd())
    click(await findBtn(`Usar dados atuais de ${DC.nome}`)); dlgClick('Usar dados atuais')
    await until(() => expect(screen.getAllByText(EDIT_BANNER)).toHaveLength(1)); txt(/Edição de “Português” não confirmada/)
    expect(count('GET', `${PATH}/1`)).toBe(2) // consulta + reconfirmação
    expect(count('PUT')).toBe(0); expect(stored(EDIT_KEY)).toEqual([expect.objectContaining({ disciplineId: 2 })]); await until(() => en(ed(0))); dis(ed(1))
    cleanup(); seedEdits([1]); let applied = false
    const { calls, count: count2 } = restoredApi((m) => {
      if (m === 'PUT') { applied = true; return [updatedDC] }
    }, () => (applied ? [updatedDC, LP, RL] : initial))
    mount(); await findTxt(EDIT_BANNER); click(consultarEd()); click(await findBtn(`Reaplicar alterações de ${DC.nome}`))
    dlgClick('Reaplicar alterações'); await until(() => noTxt(EDIT_BANNER)); expect(count2('PUT')).toBe(1)
    expect(calls.find((c) => c.method === 'PUT').body).toEqual(requested); expect(stored(EDIT_KEY)).toEqual([])
    cleanup(); clearAll(); seedEdits([1]) // nova falha na reaplicação
    restoredApi((m) => { if (m === 'PUT') netFail() })
    mount(); await findTxt(EDIT_BANNER); click(consultarEd()); click(await findBtn(`Reaplicar alterações de ${DC.nome}`))
    dlgClick('Reaplicar alterações'); await findTxt(/não foi possível confirmar o resultado da reaplicação/i); expect(stored(EDIT_KEY)).toHaveLength(1)
    expect(screen.queryByRole('button', { name: `Reaplicar alterações de ${DC.nome}` })).not.toBeInTheDocument(); en(consultarEd())
  })
  it('persistência indisponível: edição e exclusão em memória, aviso, bloqueio e liberação', async () => {
    const AVISO = 'Armazenamento da aba indisponível'
    const failSet = () => vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError') })
    // Edição incerta com gravação falhando.
    let setItem = failSet(); let data = [...initial]
    const { count } = api((m, url) => {
      if (m === 'GET' && url === PATH) return [data]
      if (m === 'GET' && url === `${PATH}/1`) return [DC]
      if (m === 'PUT') netFail()
      if (m === 'POST') { data = [...data, DA]; return [DA, 201] }
    })
    mount(); await findTxt(DC.nome); click(ed(0))
    const form = formOf(EDIT_FORM); setNome(form, requested.nome)
    fireEvent.change(form.getByLabelText('Ordem de apresentação'), { target: { value: '5' } })
    click(fbtn(form, 'Salvar alterações')); await findTxt(AVISO); expect(screen.getAllByText(EDIT_BANNER)).toHaveLength(2) // formulário + painel
    txt(/acompanhamento desta edição está apenas em memória/); expect(count('PUT')).toBe(1)
    expect(sessionStorage.getItem(EDIT_KEY)).toBeNull() // nada gravado
    dis(btn('Cadastrar disciplina')); dis(ed(1)); dis(ex(1)); en(consultarEd())
    click(fbtn(formOf(EDIT_FORM), 'Cancelar')); await until(() => noForm(EDIT_FORM)); txt(EDIT_BANNER); en(btn('Voltar ao concurso'))
    press('Entendi, continuar'); txt(AVISO); en(btn('Cadastrar disciplina')); dis(ed(0)); dis(ex(0)); en(ed(1))
    await cadastrar(); await findTxt(DA.nome); expect(count('POST')).toBe(1); txt(EDIT_BANNER); dis(ed(0))
    click(consultarEd()); click(await findBtn(`Usar dados atuais de ${DC.nome}`)); dlgClick('Usar dados atuais')
    await until(() => noTxt(EDIT_BANNER)); expect(count('PUT')).toBe(1); await until(() => en(ed(0)))
    setItem.mockRestore(); cleanup(); clearAll()
    // Exclusão incerta com gravação falhando.
    setItem = failSet()
    const { count: count2 } = api((m, url) => {
      if (m === 'GET' && url === PATH) return [initial]
      if (m === 'GET' && url === `${PATH}/1`) return [DC]
      if (m === 'DELETE') netFail()
    })
    mount(); await findTxt(DC.nome); click(ex(0)); dlgClick('Excluir disciplina')
    await findTxt(AVISO); txt(DEL_BANNER); txt(/acompanhamento desta exclusão está apenas em memória/)
    expect(count2('DELETE')).toBe(1); expect(sessionStorage.getItem(DEL_KEY)).toBeNull()
    dis(btn('Cadastrar disciplina')); dis(ed(1)); dis(ex(1)); en(btn(`Consultar novamente a exclusão de ${DC.nome}`))
    press('Entendi, continuar'); txt(AVISO); en(btn('Cadastrar disciplina')); en(ed(1)); dis(ed(0)); dis(ex(0))
    click(btn(`Consultar novamente a exclusão de ${DC.nome}`)); click(await findBtn(`Manter disciplina ${DC.nome} e liberar edição`))
    dlgClick('Manter disciplina'); await until(() => noTxt(DEL_BANNER)); expect(count2('DELETE')).toBe(1); await until(() => en(ed(0)))
    setItem.mockRestore(); cleanup(); clearAll()
    // Leitura falhando: aviso mesmo sem recuperar a pendência gravada.
    seedDeletions([1])
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError') })
    restoredApi(() => undefined); mount(); await findTxt(AVISO); await findTxt(DC.nome)
    noTxt(DEL_BANNER); dis(btn('Cadastrar disciplina')); en(btn('Voltar ao concurso'))
    press('Entendi, continuar'); txt(AVISO); en(btn('Cadastrar disciplina'))
    getItem.mockRestore()
  })
})
