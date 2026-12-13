import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { clearAllUncertainTopicDeletions } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainDeletions'
import { clearAllUncertainTopicEdits } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainEdits'
import { CADASTRAR, CC, DF, add, cadastrarBtn, consultarDel, consultarEd, createForm, ed, editForm, encerrar, ex,
  contest, discipline, mountPanel, pend, reaplicar, t, topicos as initial, usarAtuais } from './contestTopicsTestHelpers.jsx'
import { DEL_BANNER as DEL, EDIT_BANNER as EDT, click, dis, dlgClick, en, expectCount, expectTexts, failStorage,
  findBtn, findTxt, memoryApi, mockFetchApi as api, netFail, noBtn, noTxt, press, seedRecords, setField, storedRecords,
  syncCreateApi, waitAssert } from '../contest-disciplines/contestTestHarness.jsx'
const PATH = '/api/concursos/10/disciplinas/2/topicos'
const created = t(7, null, 'Organização', 2, 'Pendente')
const DEL_KEY = 'cadernoatlas:uncertain-topic-deletions'; const EDIT_KEY = 'cadernoatlas:uncertain-topic-edits'
const seed = (ids) => seedRecords(DEL_KEY, ids.map((id) => ({ ...pend(id), operation: 'delete', timestamp: Date.now() })))
const stored = () => storedRecords(DEL_KEY); const storedEdits = () => storedRecords(EDIT_KEY)
const mount = () => mountPanel().unmount
const banners = (n) => expectTexts(DEL, n)
const clearAll = () => { clearAllUncertainTopicDeletions(); clearAllUncertainTopicEdits(); sessionStorage.clear() }
const reset = () => { cleanup(); clearAll() }
const servidor = () => memoryApi({ path: PATH, data: initial, created })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); clearAll(); vi.clearAllMocks() })
describe('integração tópicos (hooks reais)', () => {
  it('sync-failed sem repetir POST; cascata e incerta 404 sem repetir DELETE', async () => {
    const { count } = syncCreateApi({ path: PATH, initial, created })
    mount(); await findTxt(CC); press(CADASTRAR)
    const form = createForm()
    setField(form, 'Descrição do tópico', created.descricao)
    click(form.getByRole('button', { name: CADASTRAR }))
    await findTxt('Operação realizada, mas a lista não foi atualizada'); expectCount(count, 'POST', 1)
    press('Atualizar lista'); await findTxt(created.descricao); expectCount(count, 'POST', 1); cleanup()
    let phase = 1; let listCalls2 = 0; let consulted = false
    const { calls, count: count2 } = api((m, url) => {
      if (m === 'GET' && url === PATH) { listCalls2 += 1
        return [phase === 1 ? (listCalls2 === 1 ? initial : initial.filter((x) => x.id >= 5))
          : (consulted ? initial.filter((x) => x.id < 5) : initial)] }
      if (m === 'DELETE' && url === `${PATH}/1`) return [null, 204]
      if (m === 'DELETE' && url === `${PATH}/5`) netFail()
      if (m === 'GET' && url === `${PATH}/5`) { consulted = true; return [{ message: 'Tópico não encontrado.' }, 404] }
    })
    mount(); await findTxt('ADI'); click(ex(CC)); dlgClick('Excluir tópico')
    await waitAssert(() => noTxt(CC))
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.url)).toEqual([`${PATH}/1`])
    reset(); phase = 2
    mount(); await findTxt(DF); click(ex(DF)); dlgClick('Excluir tópico'); await findTxt(DEL)
    expectCount(count2, 'DELETE', 1, `${PATH}/5`)
    click(consultarDel(DF)); await waitAssert(() => noTxt(DF))
    noTxt('Direitos individuais')
    expectCount(count2, 'GET', 1, `${PATH}/5`); expectCount(count2, 'DELETE', 1, `${PATH}/5`)
  })
  it('liberação: 2 pendências restauradas, encerra só a selecionada', async () => {
    seed([1, 5]); const { count } = servidor()
    mount(); await waitAssert(() => banners(2))
    click(consultarDel(DF)); await findBtn(/Encerrar acompanhamento e liberar tópico Direitos/)
    click(consultarDel(CC)); await waitAssert(() => en(cadastrarBtn()))
    dis(ed(DF), ed(CC))
    click(encerrar(DF)); dlgClick('Cancelar'); banners(2)
    click(encerrar(DF)); dlgClick('Encerrar acompanhamento')
    await waitAssert(() => banners(1)); en(ed(DF), add(DF)); dis(ed(CC)) // região liberada, outra segue protegida
    expect(stored()[0].topicoId).toBe(1); expectCount(count, 'DELETE', 0)
  })
  it('persistência: gravação falhando na liberação reaparece ao recarregar', async () => {
    seed([5]); servidor()
    const unmount = mount(); await findTxt(DEL); click(consultarDel(DF))
    const release = await findBtn(/Encerrar acompanhamento e liberar tópico Direitos/)
    await waitAssert(() => en(release))
    const setItem = failStorage()
    try {
      click(release); dlgClick('Encerrar acompanhamento'); await waitAssert(() => noTxt(DEL))
      await findTxt(/pode reaparecer ao recarregar/); dis(cadastrarBtn())
    } finally { setItem.mockRestore() }
    expect(stored()).toHaveLength(1); unmount(); vi.resetModules()
    const { default: Reloaded } = await import('../../../src/CadernoAtlas.Web/src/features/contest-topics/ContestTopicsPanel')
    render(<Reloaded contest={contest} discipline={discipline} onBack={vi.fn()} />)
    await findTxt(DEL); dis(ed(DF))
  })
  it('edições incertas: PUT incerto, cancelar, keep só GET e retry um PUT', async () => {
    let putFails = true; let applied = false
    const { count } = api((m, url, body) => {
      const lista = applied ? initial.map((x) => x.id === 5 ? { ...x, descricao: 'Direitos revisados', status: 'Revisar' } : x) : initial
      if (m === 'GET' && url === PATH) return [lista]
      if (m === 'GET') return [lista.find((x) => url === `${PATH}/${x.id}`)]
      if (m === 'PUT' && url === `${PATH}/1`) netFail()
      if (m === 'PUT' && url === `${PATH}/5`) { if (putFails) netFail(); applied = true; return [{ ...initial[4], ...body }] }
    })
    const editTopic = async (path, descricao, status) => {
      click(ed(path)); const f = editForm()
      setField(f, 'Descrição do tópico', descricao)
      if (status) setField(f, 'Status de estudo', status)
      click(f.getByRole('button', { name: 'Salvar alterações' })); return f
    }
    mount(); await findTxt(CC)
    const f1 = await editTopic(CC, 'Controle revisado')
    await waitAssert(() => expectTexts(EDT, 2)); expectCount(count, 'PUT', 1, `${PATH}/1`)
    click(f1.getByRole('button', { name: 'Cancelar' }))
    await editTopic(DF, 'Direitos revisados', 'Revisar')
    await waitAssert(() => expect(storedEdits()).toHaveLength(2))
    click(consultarEd(CC)); await findBtn(/Usar dados atuais do servidor para Controle/)
    click(consultarEd(DF)); await findBtn(/Reaplicar minhas alterações em Direitos/)
    const putsBefore = count('PUT'); await waitAssert(() => en(usarAtuais(CC)))
    click(usarAtuais(CC)); dlgClick('Usar dados atuais')
    await waitAssert(() => expect(storedEdits()).toHaveLength(1))
    expectCount(count, 'PUT', putsBefore)
    await waitAssert(() => en(reaplicar(DF)))
    click(reaplicar(DF)); dlgClick('Reaplicar alterações')
    await findTxt(/Não foi possível confirmar o resultado da reaplicação/)
    noBtn(/Reaplicar minhas alterações em Direitos/)
    click(consultarEd(DF)); await findBtn(/Reaplicar minhas alterações em Direitos/)
    putFails = false; await waitAssert(() => en(reaplicar(DF)))
    click(reaplicar(DF)); dlgClick('Reaplicar alterações')
    await waitAssert(() => noTxt(EDT)); expect(storedEdits()).toEqual([])
    expectCount(count, 'PUT', 3, `${PATH}/5`); expectCount(count, 'PUT', 1, `${PATH}/1`)
  })
})
