import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { MutationSyncError } from '../../../src/CadernoAtlas.Web/src/features/shared/mutationOutcome'
import { useContestTopicMutations } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicMutations'
import { clearAllUncertainTopicDeletions } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainDeletions'
import { clearAllUncertainTopicEdits } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainEdits'
const eq=(a,b)=>expect(a).toEqual(b); const mo=(a,b)=>expect(a).toMatchObject(b)
const once=(m)=>expect(m).toHaveBeenCalledOnce(); const never=(m)=>expect(m).not.toHaveBeenCalled()
const E='Estudando'; const st=(x)=>({status:x}); const oc=(v)=>expect.objectContaining(v)
const LP='/api/concursos/10/disciplinas/2/topicos'
const DEL='cadernoatlas:uncertain-topic-deletions'; const EDIT='cadernoatlas:uncertain-topic-edits'
const t=(id,pai,descricao,ordem=0,status='Pendente')=>({id,disciplinaEditalId:2,topicoPaiId:pai,descricao,ordem,status})
// 1 Const > 2 Ctrl > 4 Conc; 3 Adm > 5 Atos.
const lista=[t(1,null,'Const'),t(2,1,'Ctrl',0,E),t(3,null,'Adm',1),t(4,2,'Conc'),t(5,3,'Atos')]
const rq=(descricao,pai=null,ordem=0,status='Pendente')=>({descricao,ordem,topicoPaiId:pai,status})
const req=rq('Fund',1,1); const created=t(6,1,'Fund',1); const updReq=rq('Novo',null,0,E)
const updated={...lista[0],descricao:'Novo',status:E}
const net=()=>new TypeError('Failed to fetch'); const http=(s,m='Não encontrado.')=>new HttpError(m,s)
const res=(v)=>vi.fn().mockResolvedValue(v); const rej=(e)=>vi.fn().mockRejectedValue(e)
const clearAll=()=>{clearAllUncertainTopicDeletions();clearAllUncertainTopicEdits();sessionStorage.clear()}
beforeEach(clearAll); afterEach(()=>{cleanup();vi.restoreAllMocks();clearAll()})
const again=()=>{cleanup();clearAll()}
// GET lista/individuais; over {list,[id]} valor ou Error (ausente: 404).
const get=(over={})=>vi.fn(async(path)=>{const id=path.split('/').at(-1)
  const raw=id==='topicos'?(over.list??lista):(over[id]??lista.find((x)=>x.id==id))
  if(raw instanceof Error)throw raw; if(!raw)throw http(404); return raw})
const ASYNC=['createTopic','updateTopic','deleteTopic','reconcile','reconcileDelete','reconcileEdit','keepCurrentTopicAfterUncertainEdit','retryEditAfterUncertainOutcome']
function mount(api={},props={concursoId:10,disciplinaId:2}){
  const r=renderHook((p)=>useContestTopicMutations({apiGet:get(),...p,...api}),{initialProps:props})
  // API do hook direto (m.createTopic/m.state), async em act; resto do renderHook.
  return new Proxy(r,{get:(target,prop)=>{if(prop in target)return target[prop]
    const value=r.result.current[prop]; if(!ASYNC.includes(prop))return value
    return async(...args)=>{let out,err
      await act(async()=>{try{out=await value(...args)}catch(e){err=e}})
      if(err)throw err; return out}}})}
const run=(fn)=>act(async()=>{await fn()}); const ok=(p,v)=>expect(p).resolves.toEqual(v)
const okm=(p,v)=>expect(p).resolves.toMatchObject(v); const bad=(p,m)=>expect(p).rejects.toThrow(m)
const delIds=(m)=>m.uncertainDeletions.map((d)=>d.topicoId); const unv=(m)=>m.unverifiedDeletionIds
const editIds=(m)=>m.uncertainEdits.map((d)=>d.topicoId)
const release=(m,id)=>act(()=>m.releaseDeleteTracking(id))
const releaseBad=(m,id,msg)=>expect(()=>m.releaseDeleteTracking(id)).toThrow(msg)
const cw=(mock,...args)=>expect(mock).toHaveBeenCalledWith(...args)
const times=(mock,n)=>expect(mock).toHaveBeenCalledTimes(n)
const stored=(key=DEL)=>JSON.parse(sessionStorage.getItem(key)??'[]')
const seed=(...ids)=>sessionStorage.setItem(DEL,JSON.stringify([...stored(),
  ...ids.map((id)=>({concursoId:10,disciplinaId:2,topicoId:id,descricao:'T',ordem:0,
    operation:'delete',timestamp:Date.now()}))]))
const seeded=(ids,api={})=>{seed(...ids);return mount(api)}
async function pend(api={},topic=lista[0]){
  const m=mount({apiDelete:rej(net()),...api}); await bad(m.deleteTopic(topic)); return m}
it('confirmados, MutationSyncError e erros definitivos', async () => {
  const getMock = get(); const postMock = res(created); const putMock = res(updated); const delMock = res(undefined)
  const m = mount({ apiGet: getMock, apiPost: postMock, apiPut: putMock, apiDelete: delMock }); await ok(m.createTopic(req), created)
  once(postMock); cw(postMock, LP, req); await ok(m.updateTopic(1, updReq), updated)
  once(putMock); cw(putMock, `${LP}/1`, updReq); await ok(m.deleteTopic(lista[0]), undefined)
  once(delMock); cw(delMock, `${LP}/1`); expect(m.state.message).toMatch(/descendentes/i); times(getMock, 4)

again(); {
  async function syncFails(api, call, mode, mock) {
    const m = mount(api); await bad(call(m), MutationSyncError)
    mo(m.state, { status: 'sync-failed', mode }); once(mock) }; const postMock = res(created)
  await syncFails({ apiGet: vi.fn().mockResolvedValueOnce(lista).mockRejectedValueOnce(new Error('lista')), apiPost: postMock },
    (h) => h.createTopic(req), 'create', postMock); const putMock = res(updated)
  await syncFails({ apiGet: rej(new Error('lista')), apiPut: putMock }, (h) => h.updateTopic(1, updReq), 'edit', putMock)
  const delMock = res(undefined)
  await syncFails({ apiGet: rej(new Error('lista')), apiDelete: delMock }, (h) => h.deleteTopic(lista[0]), 'delete', delMock)
again(); {
  const postMock = vi.fn(); const previa = mount({ apiGet: rej(new Error('Falha consulta')), apiPost: postMock })
  await bad(previa.createTopic(req), 'Falha consulta'); never(postMock)
  const post400 = mount({ apiPost: rej(http(400, 'Pai inválido.')) })
  await bad(post400.createTopic(req), 'Pai inválido.')
  const put400 = mount({ apiPut: rej(http(400, 'Pai inválido.')) })
  await bad(put400.updateTopic(1, updReq), 'Pai inválido.'); eq(editIds(put400), [])
  const post404 = mount({ apiPost: rej(http(404, 'Disciplina não encontrada.')) })
  await bad(post404.createTopic(req), 'Disciplina não encontrada.'); mo(post404.state, { status: 'not-found',
    message: expect.stringMatching(/disciplina selecionada não foi encontrada/i) })
  const put404 = mount({ apiPut: rej(http(404)) }); await bad(put404.updateTopic(1, updReq))
  expect(put404.state.message).toMatch(/tópico não foi encontrado/i)
  const del404 = mount({ apiDelete: rej(http(404)) }); await ok(del404.deleteTopic(lista[0]), undefined)
  expect(del404.state.message).toMatch(/já havia sido excluído/i); const sem = mount()
  for (const fn of [() => sem.reconcile(), () => sem.reconcileDelete(1), () => sem.reconcileEdit(1)])
    await bad(fn(), /Não existe/)
} } })
it('duplicidade concorrente: 2ª createTopic bloqueada, 1 POST, libera após concluir', async () => {
  let resolvePost; const postMock = vi.fn(() => new Promise((r) => { resolvePost = r }))
  const m = mount({ apiPost: postMock }); let first
  await act(async () => { first = m.result.current.createTopic(req); await vi.waitFor(() => once(postMock)) })
  expect(m.isSubmitting).toBe(true)
  await bad(m.createTopic(req), /operação de tópico em andamento/i); once(postMock)
  await act(async () => { resolvePost(created); await expect(first).resolves.toEqual(created) })
  expect(m.isSubmitting).toBe(false); once(postMock); cw(postMock, LP, req)
  postMock.mockResolvedValue(created); await ok(m.createTopic(req), created); times(postMock, 2)
})
it.each([
  ['1 compatível', [...lista, created], /não é possível confirmar/i, true],
  ['nenhum compatível', lista, /ainda não confirmou/i, false],
  ['vários compatíveis', [...lista, created, { ...created, id: 7 }], /vários cadastros/i, false],
])('cadastro incerto %s: bloqueia/não assume/não repete POST', async (_n, novaLista, mensagem, possible) => {
  const postMock = rej(net()); const putMock = vi.fn()
  const m = mount({ apiGet: vi.fn().mockResolvedValueOnce(lista).mockResolvedValueOnce(novaLista),
    apiPost: postMock, apiPut: putMock }); await bad(m.createTopic(req), 'Failed to fetch')
  await bad(m.updateTopic(1, updReq), /reconcilie o cadastro/i); never(putMock)
  await ok(m.reconcile(), null); expect(m.state.message).toMatch(mensagem); if (possible) {
    eq(m.state.possibleMatch, created)
    let accepted; act(() => { accepted = m.acceptPossibleMatch() }); eq(accepted, created)
  } else {
    expect(m.state.possibleMatch).toBeUndefined(); await bad(m.createTopic(req), /reconcilie o cadastro/i)
  }; once(postMock)
})
it('edição incerta: persiste/independentes/iguais/diferentes/404', async () => {
  const putMock = vi.fn().mockRejectedValueOnce(net()).mockResolvedValue({ ...lista[2], ordem: 2 })
  const api = { apiGet: get({ 1: updated }), apiPut: putMock }; const m = mount(api)
  await bad(m.updateTopic(1, updReq, 'Const'), 'Failed to fetch')
  eq(stored(EDIT), [oc({ topicoId: 1, requested: updReq })])
  await okm(m.updateTopic(3, rq('Adm', null, 2, E)), { id: 3 })
  await expect(m.updateTopic(1, updReq)).rejects.toThrow(/não reconciliada/i); const n = mount(api); eq(editIds(n), [1])
  await okm(n.reconcileEdit(1), { status: 'updated', topic: updated }); eq(editIds(n), []); times(putMock, 2)
again(); {
  const putMock = rej(net()); const dif = mount({ apiPut: putMock }); await bad(dif.updateTopic(1, updReq))
  await okm(dif.reconcileEdit(1), st('different')); eq(editIds(dif), [1])
  await expect(dif.updateTopic(1, updReq)).rejects.toThrow(/não reconciliada/i); once(putMock); again()
  const apiPut2 = vi.fn().mockRejectedValueOnce(net()).mockResolvedValue(updated)
  const nf = mount({ apiGet: get({ 1: http(404) }), apiPut: apiPut2 }); await bad(nf.updateTopic(1, updReq))
  await ok(nf.reconcileEdit(1), st('missing'))

  await ok(nf.updateTopic(1, updReq), updated)
} })
it('exclusão incerta: registra/200/falha/404/recupera/contexto', async () => {
  const over = {}; const delMock = rej(net()); const m = await pend({ apiGet: get(over), apiDelete: delMock })
  eq(stored(), [oc({ concursoId: 10, disciplinaId: 2, topicoId: 1,
    descricao: 'Const', ordem: 0, operation: 'delete' })])
  await expect(m.deleteTopic(lista[0])).rejects.toThrow(/região/i)
  await okm(m.reconcileDelete(1), st('exists')); eq(delIds(m), [1]); over[1] = new Error('Falha consulta')
  await okm(m.reconcileDelete(1), { status: 'unavailable', message: 'Falha consulta' })

  await expect(m.createTopic(req)).rejects.toThrow(/consulte novamente/i); over[1] = http(404)
  await ok(m.reconcileDelete(1), st('deleted')); once(delMock); eq(stored(), []); again(); {
  const getMock = () => get({ 1: http(404), list: lista.slice(2) }); const m = await pend(); m.unmount()
  const n = mount({ apiGet: getMock() }); await ok(n.reconcileDelete(1), st('deleted')); cleanup()
  const s = seeded([1], { apiGet: getMock() })
  await ok(s.reconcileDelete(1), st('deleted')); cleanup()
  seed(1); const apiGet2 = vi.fn(async (path) => { if (path.endsWith('/topicos')) return lista; throw http(404) })
  const postMock = res(created); const ctx = mount({ apiGet: apiGet2, apiPost: postMock }); eq(delIds(ctx), [1])
  ctx.rerender({ concursoId: 10, disciplinaId: 3 }); eq(delIds(ctx), []); await ok(ctx.createTopic(req), created)
  cw(postMock, '/api/concursos/10/disciplinas/3/topicos', req)
  ctx.rerender({ concursoId: 20, disciplinaId: 2 }); await ok(ctx.createTopic(req), created)
  expect(postMock).toHaveBeenLastCalledWith('/api/concursos/20/disciplinas/2/topicos', req)
  ctx.rerender({ concursoId: 10, disciplinaId: 2 }); eq(delIds(ctx), [1])
  await ok(ctx.reconcileDelete(1), st('deleted')); eq(stored(), [])
} })
it('região protegida: independentes/bloqueios/portão/várias/global', async () => {
  const delMock = vi.fn().mockRejectedValueOnce(net()).mockResolvedValue(undefined)
  const m = await pend({ apiDelete: delMock, apiPost: res(created), apiPut: res({ ...lista[2], ordem: 2 }) })
  await ok(m.createTopic(rq('Novo', null, 2)), created); await ok(m.createTopic(rq('Sub', 3, 1)), created)
  await okm(m.updateTopic(3, rq('Adm', null, 2, E)), { id: 3 })
  await ok(m.deleteTopic(lista[2]), undefined); eq(delIds(m), [1]); again(); {
  const delMock = rej(net()); const postMock = vi.fn(); const putMock = vi.fn()
  const m = await pend({ apiDelete: delMock, apiPost: postMock, apiPut: putMock }) // região: 1, 2, 4
  const attempts = [
    () => m.createTopic(rq('Filho', 1)), () => m.createTopic(rq('Neto', 4)),
    () => m.updateTopic(1, updReq), () => m.updateTopic(2, rq('Ctrl', 1, 0, E)),
    () => m.updateTopic(3, rq('Adm', 2, 1)), () => m.deleteTopic(lista[1]),
  ]; for (const attempt of attempts) await bad(attempt(), /região/i); never(postMock); never(putMock); once(delMock)
  eq(delIds(m), [1]); eq(editIds(m), []); cleanup(); clearAll() // sem incerteza falsa
  const apiDelete2 = rej(net()); const anc = await pend({ apiDelete: apiDelete2 }, lista[1])
  await expect(anc.deleteTopic(lista[0])).rejects.toThrow(/alcançaria/i); eq(delIds(anc), [2]); again()
  const apiDelete3 = rej(net()); const apiPut3 = vi.fn(); let listFails = false
  const getMock = vi.fn(async () => { if (listFails) throw net(); return lista })
  const previa = await pend({ apiGet: getMock, apiPut: apiPut3, apiDelete: apiDelete3 }); listFails = true
  await bad(previa.updateTopic(3, rq('Adm', null, 2, E)), 'Failed to fetch')
  await bad(previa.deleteTopic(lista[2]), 'Failed to fetch'); never(apiPut3); once(apiDelete3)
  eq(editIds(previa), []); eq(delIds(previa), [1]); again(); {
  seed(1); let mode = 'query-fails'; const getMock = vi.fn(async (path) => {
    if (path === LP) { if (mode === 'list-fails') throw new Error('Falha na lista'); return lista }
    if (mode === 'list-fails') return lista[0]
    if (mode === 'query-fails') throw new Error('Falha consulta'); return lista[0]
  }); const postMock = res(created); const m = mount({ apiGet: getMock, apiPost: postMock }); eq(unv(m), [1])
  await expect(m.createTopic(rq('Livre', null, 2))).rejects.toThrow(/consulte novamente/i)
  await okm(m.reconcileDelete(1), st('unavailable'))
  mode = 'list-fails'; await okm(m.reconcileDelete(1), st('unavailable'))
 mode = 'ok'; await okm(m.reconcileDelete(1), st('exists'))
  await ok(m.createTopic(rq('Livre', null, 2)), created); again(); {
  const m = seeded([1, 3], { apiGet: get({ 1: http(404) }) }); eq(unv(m), [1, 3])
  await ok(m.reconcileDelete(1), st('deleted')); eq(delIds(m), [3])
  await expect(m.createTopic(rq('Livre', null, 2))).rejects.toThrow(/consulte novamente/i)
  await okm(m.reconcileDelete(3), st('exists')); again(); {
  let refreshFails = false; const getMock = vi.fn(async (path) => {
    if (path !== LP) throw http(404); if (refreshFails) throw new Error('Falha lista'); return lista
  }); const postMock = vi.fn(async () => { refreshFails = true; return created })
  const m = await pend({ apiGet: getMock, apiPost: postMock }); await bad(m.createTopic(rq('Novo', null, 2)), MutationSyncError)
  mo(m.state, { status: 'sync-failed', mode: 'create' }); refreshFails = false
  await ok(m.reconcileDelete(1), st('deleted')); mo(m.state, { status: 'sync-failed', mode: 'create' })
  const putMock = rej(net()); const apiPost2 = rej(net())
  const n = mount({ apiGet: get({ 1: updated }), apiPost: apiPost2, apiPut: putMock })
  await bad(n.updateTopic(1, updReq, 'Const'))
  await bad(n.createTopic(rq('Novo', null, 2))); eq(n.state.status, 'uncertain')
  await okm(n.reconcileEdit(1), st('updated')); eq(n.state.status, 'uncertain')

} } } } })
it('liberação explícita: recusas/retoma/outra instância/sync/persistência', async () => {
  const criada = await pend(); eq(unv(criada), []); releaseBad(criada, 1, /Consulte novamente/)
  cleanup(); clearAll(); seed(1, 3); let mode = 'query-fails'; const getMock = vi.fn(async (path) => {
    if (path === LP) { if (mode === 'list-fails') throw net(); return lista }
    if (mode === 'query-fails') throw net(); return lista.find((x) => path.endsWith(`/${x.id}`))
  }); const postMock = vi.fn(); const putMock = vi.fn(); const delMock = vi.fn()
  const m = mount({ apiGet: getMock, apiPost: postMock, apiPut: putMock, apiDelete: delMock })
  releaseBad(m, 1, /Consulte novamente/); await okm(m.reconcileDelete(1), st('unavailable'))
  releaseBad(m, 1, /Consulte novamente/); mode = 'list-fails'
  await okm(m.reconcileDelete(1), st('unavailable')); releaseBad(m, 1, /Consulte novamente/); mode = 'ok'
  await okm(m.reconcileDelete(1), st('exists')); release(m, 1); eq(delIds(m), [3])
  never(postMock); never(putMock); never(delMock); await okm(m.reconcileDelete(3), st('exists'))
  postMock.mockResolvedValue(created); putMock.mockImplementation(async (_p, body) => ({ ...lista[0], ...body }))
  delMock.mockResolvedValue(undefined); await run(async () => {
    await m.createTopic({ ...req, topicoPaiId: 1 }); await m.createTopic({ ...req, topicoPaiId: 2 })
    await m.updateTopic(1, updReq); await m.updateTopic(2, rq('Ctrl Novo', 1, 0, E))
    await m.deleteTopic(lista[3]); await m.deleteTopic(lista[0])
  }); times(postMock, 2); times(putMock, 2); eq(delMock.mock.calls, [[`${LP}/4`], [`${LP}/1`]])
  await bad(m.updateTopic(5, rq('Atos Novo', 3)), /região/)
  await bad(m.createTopic({ ...req, topicoPaiId: 3 }), /região/); again(); {
  seed(1); const delMock = rej(net()); const api = { apiGet: get(), apiDelete: delMock }
  const first = mount(api); const second = mount(api); await okm(first.reconcileDelete(1), st('exists'))
  await okm(second.reconcileDelete(1), st('exists')); release(first, 1)
  await bad(first.deleteTopic(lista[0])); eq(delIds(second), [1])
  eq(second.deleteReconciliationResults, {}); eq(unv(second), [1]); releaseBad(second, 1, /Consulte novamente/)
  await okm(second.reconcileDelete(1), st('exists')); release(second, 1); again()
  for (const trigger of ['sync-failed', 'not-found']) {
    seed(1); let listFails = false; const getMock = vi.fn(async (path) => {
      if (path === LP) { if (listFails) throw net(); return lista }; return lista.find((x) => path.endsWith(`/${x.id}`))
    }); const putMock = trigger === 'sync-failed'
      ? vi.fn(async (_p, body) => { listFails = true; return { ...lista[2], ...body } }) : rej(http(404))
    const m = mount({ apiGet: getMock, apiPut: putMock }); await okm(m.reconcileDelete(1), st('exists'))
    await bad(m.updateTopic(3, rq('Adm Atualizado', null, 1, E)))
    eq(m.state.status, trigger); releaseBad(m, 1, /Atualize a lista/)
    eq(m.state.status, trigger); act(() => m.reset()); release(m, 1); eq(delIds(m), []); cleanup() }
again(); {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Quota') })
  const m = mount({ apiDelete: rej(net()), apiPut: rej(net()) }); await bad(m.deleteTopic(lista[0]))
  eq(m.isDeletePersistenceUnavailable, true); eq(delIds(m), [1])
  await expect(m.updateTopic(2, rq('Ctrl Atualizado', 1, 0, E))).rejects.toThrow(/região/)
  await bad(m.updateTopic(3, rq('Adm Atualizado', null, 1, E)))
  eq(m.isEditPersistenceUnavailable, true); eq(editIds(m), [3])
  cleanup(); vi.restoreAllMocks(); clearAll(); const n = seeded([1], { apiGet: get({ 1: http(404) }) })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Quota') })
  await okm(n.reconcileDelete(1), st('deleted')); eq(n.isDeletePersistenceUnavailable, true)
  vi.restoreAllMocks(); eq(stored().length, 1)
} } })

const seedEdit=(id,requested,descricao='T')=>sessionStorage.setItem(EDIT,JSON.stringify([...stored(EDIT),
  {concursoId:10,disciplinaId:2,topicoId:id,topicDescricao:descricao,requested,operation:'edit',timestamp:Date.now()}]))
async function editPend(api={},id=1,requested=updReq){
  const m=mount({apiPut:rej(net()),...api}); await bad(m.updateTopic(id,requested)); return m}
it('usar dados atuais: exige different, reconsulta, sem PUT, falha/404', async () => {
  const putMock=rej(net()); const over={}; const getMock=get(over)
  const m=await editPend({apiGet:getMock,apiPut:putMock})
  await bad(m.keepCurrentTopicAfterUncertainEdit(1),/Consulte o tópico/)
  await bad(m.retryEditAfterUncertainOutcome(1),/Consulte o tópico/); once(putMock)
  await okm(m.reconcileEdit(1),st('different'))
  over[1]=new Error('Falha consulta')
  await okm(m.keepCurrentTopicAfterUncertainEdit(1),{status:'unavailable',message:'Falha consulta'})
  eq(editIds(m),[1]); await bad(m.keepCurrentTopicAfterUncertainEdit(1),/Consulte o tópico/)
  await okm(m.reconcileEdit(1),st('unavailable')); delete over[1]
  await okm(m.reconcileEdit(1),st('different'))
  const getsBefore=getMock.mock.calls.filter(([path])=>path===`${LP}/1`).length
  await okm(m.keepCurrentTopicAfterUncertainEdit(1),{status:'kept',topic:lista[0]})
  eq(editIds(m),[]); eq(stored(EDIT),[]); once(putMock)
  expect(getMock.mock.calls.filter(([path])=>path===`${LP}/1`).length).toBe(getsBefore+1); again(); {
  const over={}; const m=await editPend({apiGet:get(over)})
  await okm(m.reconcileEdit(1),st('different')); over[1]=http(404)
  await ok(m.keepCurrentTopicAfterUncertainEdit(1),st('missing')); eq(editIds(m),[])
  eq(m.state.status,'not-found'); again(); {
  // sync-failed na atualização da lista após keep confirmado
  let listFails=false; const getMock=vi.fn(async(path)=>{
    if(path===LP){if(listFails)throw new Error('Falha lista');return lista}
    return lista[0]})
  const m=await editPend({apiGet:getMock})
  await okm(m.reconcileEdit(1),st('different')); listFails=true
  // lista falha já na conferência de região: preserva e exige nova consulta
  await okm(m.keepCurrentTopicAfterUncertainEdit(1),st('unavailable')); eq(editIds(m),[1])
} } })
it('reaplicar: iguais/ausente/um PUT/falhas/sync sem repetir', async () => {
  const over={1:updated}; const putMock=vi.fn()
  const m=await editPend({apiGet:get(over),apiPut:vi.fn().mockRejectedValueOnce(net()).mockImplementation(putMock)})
  // reconcile com iguais já resolve; para different, volta ao atual
  over[1]=lista[0]; await okm(m.reconcileEdit(1),st('different')); over[1]=updated
  await okm(m.retryEditAfterUncertainOutcome(1),{status:'updated',topic:updated}); never(putMock); eq(editIds(m),[]); again(); {
  const over={}; const putMock=vi.fn()
  const m=await editPend({apiGet:get(over),apiPut:vi.fn().mockRejectedValueOnce(net()).mockImplementation(putMock)})
  await okm(m.reconcileEdit(1),st('different')); over[1]=http(404)
  await ok(m.retryEditAfterUncertainOutcome(1),st('missing')); never(putMock); eq(editIds(m),[]); again(); {
  const putMock=vi.fn().mockRejectedValueOnce(net()).mockResolvedValue(updated)
  const m=await editPend({apiPut:putMock})
  await okm(m.reconcileEdit(1),st('different'))
  await okm(m.retryEditAfterUncertainOutcome(1),{status:'updated',topic:updated})
  times(putMock,2); cw(putMock,`${LP}/1`,updReq); eq(editIds(m),[]); again(); {
  for(const falha of [net(),http(400,'Pai inválido.')]){
    const putMock=vi.fn().mockRejectedValueOnce(net()).mockRejectedValueOnce(falha)
    const m=await editPend({apiPut:putMock})
    await okm(m.reconcileEdit(1),st('different'))
    await okm(m.retryEditAfterUncertainOutcome(1),st('unavailable')); eq(editIds(m),[1])
    await bad(m.retryEditAfterUncertainOutcome(1),/Consulte o tópico/); times(putMock,2); cleanup();clearAll()}
  let listFails=false; const getMock=vi.fn(async(path)=>{
    if(path===LP){if(listFails)throw new Error('Falha lista');return lista}
    return lista[0]})
  const putMock=vi.fn().mockRejectedValueOnce(net()).mockImplementation(async()=>{listFails=true;return updated})
  const m=await editPend({apiGet:getMock,apiPut:putMock})
  await okm(m.reconcileEdit(1),st('different'))
  await bad(m.retryEditAfterUncertainOutcome(1),MutationSyncError)
  mo(m.state,{status:'sync-failed',mode:'edit'}); eq(editIds(m),[]); times(putMock,2)
} } } })
it('reaplicar valida hierarquia e região; keep bloqueado por exclusão', async () => {
  for(const [requested,msg] of [
    [rq('Novo',2,0,E),/descendente.*ciclo/i],
    [rq('Novo',1,0,E),/próprio tópico/i],
    [rq('Novo',999,0,E),/não existe mais/i],
  ]){
    const putMock=vi.fn().mockRejectedValueOnce(net())
    const m=await editPend({apiPut:putMock},1,requested)
    await okm(m.reconcileEdit(1),st('different'))
    await okm(m.retryEditAfterUncertainOutcome(1),{status:'unavailable',message:expect.stringMatching(msg)})
    once(putMock); eq(editIds(m),[1])
    // different preservado: usar dados atuais continua disponível
    await okm(m.keepCurrentTopicAfterUncertainEdit(1),st('kept')); eq(editIds(m),[]); cleanup();clearAll()}
  // pai em região protegida por exclusão incerta verificada
  const putMock=vi.fn().mockRejectedValueOnce(net())
  const m=await editPend({apiPut:putMock,apiDelete:rej(net())},1,rq('Novo',5,0,E))
  await okm(m.reconcileEdit(1),st('different'))
  await bad(m.deleteTopic(lista[2])); eq(delIds(m),[3])
  await okm(m.retryEditAfterUncertainOutcome(1),{status:'unavailable',message:expect.stringMatching(/região de uma exclusão/i)})
  once(putMock); eq(editIds(m),[1]); again(); {
  // tópico na região de ancestral com exclusão pendente: keep e retry recusam
  seed(1); seedEdit(2,rq('Ctrl Novo',1,0,E),'Ctrl')
  const m=mount({apiGet:get()})
  await okm(m.reconcileEdit(2),st('different'))
  await bad(m.keepCurrentTopicAfterUncertainEdit(2),/exclusão pendente/)
  await okm(m.reconcileDelete(1),st('exists'))
  await okm(m.keepCurrentTopicAfterUncertainEdit(2),{status:'unavailable',message:expect.stringMatching(/região de uma exclusão/i)})
  await okm(m.retryEditAfterUncertainOutcome(2),{status:'unavailable',message:expect.stringMatching(/região de uma exclusão/i)})
  eq(editIds(m),[2]); eq(delIds(m),[1])
} })
it('resolução isolada: outras pendências, globais e concorrência', async () => {
  seedEdit(1,updReq,'Const'); seedEdit(3,rq('Adm Novo',null,1,E),'Adm')
  const putMock=res({...lista[2],descricao:'Adm Novo',status:E})
  const m=mount({apiGet:get(),apiPut:putMock})
  await okm(m.reconcileEdit(1),st('different')); await okm(m.reconcileEdit(3),st('different'))
  await okm(m.keepCurrentTopicAfterUncertainEdit(1),st('kept')); eq(editIds(m),[3])
  await okm(m.retryEditAfterUncertainOutcome(3),st('updated')); eq(editIds(m),[]); once(putMock); again(); {
  // cadastro incerto e not-found bloqueiam decidir; consultar segue
  const m=await editPend({apiPost:rej(net())})
  await okm(m.reconcileEdit(1),st('different'))
  await bad(m.createTopic(rq('Novo',null,2))); eq(m.state.status,'uncertain')
  await bad(m.keepCurrentTopicAfterUncertainEdit(1),/cadastro anterior/)
  await bad(m.retryEditAfterUncertainOutcome(1),/cadastro anterior/); eq(editIds(m),[1]); again(); {
  const putMock=vi.fn().mockRejectedValueOnce(net()).mockRejectedValueOnce(http(404))
  const m=await editPend({apiPut:putMock})
  await okm(m.reconcileEdit(1),st('different'))
  await bad(m.updateTopic(3,rq('Adm',null,2,E))); eq(m.state.status,'not-found')
  await bad(m.keepCurrentTopicAfterUncertainEdit(1),/Atualize a lista/)
  eq(m.state.status,'not-found'); eq(editIds(m),[1]); again(); {
  let resolvePut; const putMock=vi.fn().mockRejectedValueOnce(net())
    .mockImplementationOnce(()=>new Promise((r)=>{resolvePut=r}))
  const m=await editPend({apiPut:putMock})
  await okm(m.reconcileEdit(1),st('different'))
  let first; await act(async()=>{first=m.result.current.retryEditAfterUncertainOutcome(1)
    await vi.waitFor(()=>times(putMock,2))})
  eq(m.editResolutionInProgress,{topicoId:1,action:'retry'})
  await bad(m.retryEditAfterUncertainOutcome(1),/em andamento/)
  await bad(m.keepCurrentTopicAfterUncertainEdit(1),/em andamento/)
  await bad(m.updateTopic(3,rq('Adm',null,2,E)),/em andamento/)
  await act(async()=>{resolvePut(updated);await expect(first).resolves.toMatchObject(st('updated'))})
  eq(m.editResolutionInProgress,null); times(putMock,2)
} } } })
