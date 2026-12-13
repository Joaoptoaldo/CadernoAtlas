import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { clearAllUncertainTopicDeletions } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainDeletions'
import { clearAllUncertainTopicEdits } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainEdits'
import { CADASTRAR, CC, DF, cadastrarBtn, consultarDel, consultarEd, createForm, ed, editForm, encerrar, ex, contest, discipline, mountPanel, pend, reaplicar, t, topicos as initial, usarAtuais } from './contestTopicsTestHelpers.jsx'
import { DEL_BANNER as DEL, EDIT_BANNER as EDT, click, dis, dlgClick, en, expectCount, expectTexts, failStorage, findTxt, memoryApi, mockFetchApi as api, netFail, noTxt, press, seedRecords, setField, storedRecords, syncCreateApi, waitAssert } from '../contest-disciplines/contestTestHarness.jsx'
const PATH = '/api/concursos/10/disciplinas/2/topicos', created = t(7, null, 'Organização', 2)
const DEL_KEY = 'cadernoatlas:uncertain-topic-deletions', EDIT_KEY = 'cadernoatlas:uncertain-topic-edits'
const seed = (ids) => seedRecords(DEL_KEY, ids.map((id) => ({ ...pend(id), operation: 'delete', timestamp: Date.now() })))
const stored = () => storedRecords(DEL_KEY), storedEdits = () => storedRecords(EDIT_KEY)
const mount = () => mountPanel().unmount, banners = (n) => expectTexts(DEL, n)
const clearAll = () => { clearAllUncertainTopicDeletions(); clearAllUncertainTopicEdits(); sessionStorage.clear() }
const servidor = () => memoryApi({ path: PATH, data: initial, created })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); clearAll(); vi.clearAllMocks() })
describe('integração tópicos (hooks reais)', () => {
  it('sync-failed sem repetir POST; exclusão incerta 404 sem repetir DELETE', async () => {
    const { count } = syncCreateApi({ path: PATH, initial, created }); mount(); await findTxt(CC); press(CADASTRAR)
    const form = createForm(); setField(form, 'Descrição do tópico', created.descricao)
    click(form.getByRole('button', { name: CADASTRAR })); await findTxt('Operação realizada, mas a lista não foi atualizada')
    press('Atualizar lista'); await findTxt(created.descricao); expectCount(count, 'POST', 1)
    cleanup(); clearAll(); let data = [...initial]
    const { count: count2 } = api((m, url) => {
      if (m === 'GET' && url === PATH) return [data]
      if (m === 'DELETE' && url === `${PATH}/5`) netFail()
      if (m === 'GET' && url === `${PATH}/5`) { data = data.filter((x) => x.id < 5); return [{ message: 'Tópico não encontrado.' }, 404] } })
    mount(); await findTxt(DF)
    click(ex(DF)); dlgClick('Excluir tópico'); await findTxt(DEL); expectCount(count2, 'DELETE', 1, `${PATH}/5`)
    click(consultarDel(DF)); await waitAssert(() => noTxt(DF)); noTxt('Direitos individuais')
    expectCount(count2, 'GET', 1, `${PATH}/5`); expectCount(count2, 'DELETE', 1, `${PATH}/5`) })
  it('liberação: 2 pendências restauradas, encerra só a selecionada', async () => {
    seed([1, 5]); const { count } = servidor(); mount(); await waitAssert(() => banners(2))
    click(consultarDel(DF)); await waitAssert(() => en(encerrar(DF)))
    click(consultarDel(CC)); await waitAssert(() => en(cadastrarBtn())); dis(ed(CC))
    click(encerrar(DF)); dlgClick('Encerrar acompanhamento'); await waitAssert(() => banners(1))
    en(ed(DF)); dis(ed(CC)); expect(stored()[0].topicoId).toBe(1); expectCount(count, 'DELETE', 0) })
  it('persistência: gravação falhando na liberação reaparece ao recarregar', async () => {
    seed([5]); servidor(); const unmount = mount(); await findTxt(DEL); click(consultarDel(DF))
    await waitAssert(() => en(encerrar(DF)))
    const setItem = failStorage()
    try { click(encerrar(DF)); dlgClick('Encerrar acompanhamento'); await waitAssert(() => noTxt(DEL))
      await findTxt(/pode reaparecer ao recarregar/) } finally { setItem.mockRestore() }
    expect(stored()).toHaveLength(1); unmount(); vi.resetModules()
    const { default: Reloaded } = await import('../../../src/CadernoAtlas.Web/src/features/contest-topics/ContestTopicsPanel')
    render(<Reloaded contest={contest} discipline={discipline} onBack={vi.fn()} />); await findTxt(DEL); dis(ed(DF)) })
  it('edições incertas: keep só GET e retry um PUT por vez, com contadores', async () => {
    let putFails = true, applied = false
    const { count } = api((m, url, body) => {
      const lista = applied ? initial.map((x) => x.id === 5 ? { ...x, descricao: 'Direitos revisados' } : x) : initial
      if (m === 'GET' && url === PATH) return [lista]
      if (m === 'GET') return [lista.find((x) => url === `${PATH}/${x.id}`)]
      if (m === 'PUT' && url === `${PATH}/1`) netFail()
      if (m === 'PUT' && url === `${PATH}/5`) { if (putFails) netFail(); applied = true; return [{ ...initial[4], ...body }] } })
    const editTopic = async (path, descricao) => { click(ed(path)); const f = editForm()
      setField(f, 'Descrição do tópico', descricao)
      click(f.getByRole('button', { name: 'Salvar alterações' })); return f }
    mount(); await findTxt(CC); const f1 = await editTopic(CC, 'Controle revisado')
    await waitAssert(() => expect(storedEdits()).toHaveLength(1)); expectCount(count, 'PUT', 1, `${PATH}/1`)
    click(f1.getByRole('button', { name: 'Cancelar' })); await editTopic(DF, 'Direitos revisados')
    await waitAssert(() => expect(storedEdits()).toHaveLength(2))
    click(consultarEd(CC)); await waitAssert(() => en(usarAtuais(CC)))
    click(consultarEd(DF)); await waitAssert(() => en(reaplicar(DF))); const putsBefore = count('PUT')
    await waitAssert(() => en(usarAtuais(CC))); click(usarAtuais(CC)); dlgClick('Usar dados atuais')
    await waitAssert(() => expect(storedEdits()).toHaveLength(1)); expectCount(count, 'PUT', putsBefore)
    await waitAssert(() => en(reaplicar(DF))); click(reaplicar(DF)); dlgClick('Reaplicar alterações'); await findTxt(/Não foi possível confirmar o resultado da reaplicação/)
    click(consultarEd(DF)); await waitAssert(() => en(reaplicar(DF))); putFails = false
    click(reaplicar(DF)); dlgClick('Reaplicar alterações'); await waitAssert(() => noTxt(EDT))
    expectCount(count, 'PUT', 3, `${PATH}/5`); expectCount(count, 'PUT', 1, `${PATH}/1`) }) })
