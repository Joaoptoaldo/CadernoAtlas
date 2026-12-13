import { act } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { MutationSyncError } from '../../../src/CadernoAtlas.Web/src/features/shared/mutationOutcome'
import { useContestTopicMutations } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicMutations'
import { clearAllUncertainTopicDeletions as clearDel } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainDeletions'
import { clearAllUncertainTopicEdits as clearEdit } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainEdits'
import { bad, blockedDecisions, deleteSyncFailed, eq, expectSyncFailed, failStorage, http, makeGet, mutationSetup, net, never, ok,
  okm, once, reconciliationResults, rej, res, seedRecords, seq, storedRecords, times,
  wrap } from '../contest-disciplines/contestTestHarness.jsx'
const LP = '/api/concursos/10/disciplinas/2/topicos'
const DEL = 'cadernoatlas:uncertain-topic-deletions'; const EDIT = 'cadernoatlas:uncertain-topic-edits'; const E = 'Estudando'
const t = (id, pai, descricao, ordem = 0, status = 'Pendente') => ({ id, disciplinaEditalId: 2, topicoPaiId: pai, descricao, ordem, status })
// 1 Const > 2 Ctrl > 4 Conc; 3 Adm > 5 Atos.
const lista = [t(1, null, 'Const'), t(2, 1, 'Ctrl', 0, E), t(3, null, 'Adm', 1), t(4, 2, 'Conc'), t(5, 3, 'Atos')]
const rq = (descricao, pai = null, ordem = 0, status = 'Pendente') => ({ descricao, ordem, topicoPaiId: pai, status })
const req = rq('Fund', 1, 1); const created = t(6, 1, 'Fund', 1); const updReq = rq('Novo', null, 0, E)
const admReq = rq('Adm Novo', null, 1, E); const livreReq = rq('Livre', null, 2)
const updated = { ...lista[0], descricao: 'Novo', status: E }
const get = makeGet({ list: lista, listKey: 'topicos', notFound: () => http(404) })
const { mount, again } = mutationSetup({ useHook: useContestTopicMutations, clearDeletions: clearDel,
  clearEdits: clearEdit, get, props: { concursoId: 10, disciplinaId: 2 } })
const [create, update, remove, recCreate, recDel, recEdit, keepEdit, retryEdit] =
  ['createTopic', 'updateTopic', 'deleteTopic', 'reconcile', 'reconcileDelete', 'reconcileEdit',
    'keepCurrentTopicAfterUncertainEdit', 'retryEditAfterUncertainOutcome'].map(wrap)
const st = (status) => ({ status }); const { kept } = reconciliationResults('topic')
const delIds = (m) => m.uncertainDeletions.map((d) => d.topicoId); const editIds = (m) => m.uncertainEdits.map((d) => d.topicoId)
const releaseBad = (m, id, msg) => expect(() => act(() => m.result.current.releaseDeleteTracking(id))).toThrow(msg)
const release = (m, id) => act(() => m.result.current.releaseDeleteTracking(id))
const stored = (key = DEL) => storedRecords(key)
const seed = (...ids) => seedRecords(DEL, [...stored(),
  ...ids.map((id) => ({ concursoId: 10, disciplinaId: 2, topicoId: id, descricao: 'T', ordem: 0, operation: 'delete', timestamp: Date.now() }))])
const seedEdit = (id, requested, descricao = 'T') => seedRecords(EDIT, [...stored(EDIT),
  { concursoId: 10, disciplinaId: 2, topicoId: id, topicDescricao: descricao, requested, operation: 'edit', timestamp: Date.now() }])
async function pend(api = {}, topic = lista[0]) { const m = mount({ apiDelete: rej(net()), ...api }); await bad(remove(m, topic)); return m }
async function editPend(api = {}, id = 1, requested = updReq) { const m = mount({ apiPut: rej(net()), ...api }); await bad(update(m, id, requested)); return m }

it('confirmados/payloads, concorrência e MutationSyncError', async () => {
  const over = { list: lista }; let resolvePost
  const post = vi.fn().mockResolvedValueOnce(created)
    .mockImplementationOnce(() => new Promise((r) => { resolvePost = r }))
    .mockImplementationOnce(async () => { over.list = new Error('lista'); return created })
  const put = res(updated); const del = res(undefined); const m = mount({ apiGet: get(over), apiPost: post, apiPut: put, apiDelete: del })
  await ok(create(m, req), created); eq(post.mock.calls, [[LP, req]])
  await ok(update(m, 1, updReq), updated); eq(put.mock.calls, [[`${LP}/1`, updReq]])
  await ok(remove(m, lista[0]), undefined); eq(del.mock.calls, [[`${LP}/1`]]); expect(m.state.message).toMatch(/descendentes/i)
  let first; await act(async () => { first = m.result.current.createTopic(req); await vi.waitFor(() => times(post, 2)) })
  eq(m.isSubmitting, true); await bad(create(m, req), /operação de tópico em andamento/i); times(post, 2)
  await act(async () => { resolvePost(created); await expect(first).resolves.toEqual(created) })
  await bad(create(m, req), MutationSyncError); expectSyncFailed(m, 'create'); times(post, 3)
  await bad(update(m, 1, updReq), MutationSyncError); expectSyncFailed(m, 'edit'); again()
  await deleteSyncFailed(mount, remove, lista[0], delIds, MutationSyncError) })
it.each([
  ['1 compatível', { after: [...lista, created], match: created, message: /não é possível confirmar/i }],
  ['nenhum compatível', { after: lista, message: /ainda não confirmou/i }],
])('cadastro incerto %s: bloqueia/não assume/não repete POST', async (_n, { after, match, message }) => {
  const over = { list: lista }; const post = rej(net()); const put = vi.fn()
  const m = mount({ apiGet: get(over), apiPost: post, apiPut: put })
  await bad(create(m, req), 'Failed to fetch')
  await bad(update(m, 1, updReq), /reconcilie o cadastro/i); never(put)
  over.list = after; await ok(recCreate(m), null); eq(m.state.possibleMatch, match)
  expect(m.state.message).toMatch(message)
  if (match) { let accepted; act(() => { accepted = m.result.current.acceptPossibleMatch() }); eq(accepted, match) }
  else await bad(create(m, req), /reconcilie o cadastro/i)
  once(post) })
it('edição incerta: persiste/independentes; cadastro incerto bloqueia decidir, consultar não apaga', async () => {
  const over = { 1: lista[0] }; const put = seq(net(), { ...lista[2], ordem: 2 })
  const api = { apiGet: get(over), apiPut: put, apiPost: rej(net()) }; const m = mount(api)
  await bad(update(m, 1, updReq, 'Const'), 'Failed to fetch'); eq(stored(EDIT), [expect.objectContaining({ topicoId: 1, requested: updReq })])
  await okm(update(m, 3, rq('Adm', null, 2, E)), { id: 3 })
  const n = mount(api); await okm(recEdit(n, 1), st('different'))
  await bad(create(n, rq('Novo', null, 2))); eq(n.state.status, 'uncertain')
  await bad(keepEdit(n, 1), /cadastro anterior/); await bad(retryEdit(n, 1), /cadastro anterior/); eq(editIds(n), [1])
  over[1] = updated; await okm(recEdit(n, 1), { status: 'updated', topic: updated }); eq(n.state.status, 'uncertain'); eq(editIds(n), []); times(put, 2) })
it('exclusão incerta: registra/200/falha/404/recupera/contexto', async () => {
  const over = {}; const del = rej(net()); const m = await pend({ apiGet: get(over), apiDelete: del })
  eq(stored(), [expect.objectContaining({ topicoId: 1, descricao: 'Const', operation: 'delete' })])
  await bad(remove(m, lista[0]), /região/i); await okm(recDel(m, 1), st('exists'))
  over[1] = new Error('Falha consulta'); await okm(recDel(m, 1), { status: 'unavailable', message: 'Falha consulta' })
  over[1] = http(404); await ok(recDel(m, 1), st('deleted')); once(del); again()
  const m2 = await pend(); m2.unmount()
  const ctx = mount({ apiGet: get({ 1: http(404), list: lista.slice(2) }) }, { concursoId: 10, disciplinaId: 3 })
  eq(delIds(ctx), []); ctx.rerender({ concursoId: 10, disciplinaId: 2 }); eq(delIds(ctx), [1])
  await ok(recDel(ctx, 1), st('deleted')) })
it('região protegida: independentes/bloqueios/ancestral', async () => {
  const post = vi.fn(); const put = res({ ...lista[2], ordem: 2 }); const del = seq(net(), undefined)
  const m = await pend({ apiPost: post, apiPut: put, apiDelete: del }) // região: 1, 2, 4
  await okm(update(m, 3, rq('Adm', null, 2, E)), { id: 3 })
  const attempts = [() => create(m, rq('Filho', 1)), () => create(m, rq('Neto', 4)), () => update(m, 1, updReq),
    () => update(m, 2, rq('Ctrl', 1, 0, E)), () => update(m, 3, rq('Adm', 2, 1)), () => remove(m, lista[1])]
  for (const attempt of attempts) await bad(attempt(), /região/i)
  never(post); once(put); eq(editIds(m), []) // sem incerteza falsa
  await ok(remove(m, lista[2]), undefined); eq(delIds(m), [1]); again()
  const anc = await pend({}, lista[1]); await bad(remove(anc, lista[0]), /alcançaria/i) })
it('portão/liberação explícita: recusas/várias/retoma/persistência', async () => {
  const criada = await pend(); releaseBad(criada, 1, /Consulte novamente/); again() // criada na montagem nasce verificada, mas exige consulta p/ liberar
  seed(1, 3); const over = { list: lista, 1: net() }; const post = vi.fn(); const put = vi.fn(); const del = vi.fn()
  const m = mount({ apiGet: get(over), apiPost: post, apiPut: put, apiDelete: del }); eq(m.unverifiedDeletionIds, [1, 3])
  releaseBad(m, 1, /Consulte novamente/); await okm(recDel(m, 1), st('unavailable')); releaseBad(m, 1, /Consulte novamente/)
  over[1] = lista[0]; over.list = new Error('Falha na lista') // item ok, lista falhando: portão continua
  await okm(recDel(m, 1), st('unavailable')); eq(m.unverifiedDeletionIds, [1, 3]); releaseBad(m, 1, /Consulte novamente/)
  await bad(create(m, livreReq), /consulte novamente/i); never(post)
  over.list = lista; await okm(recDel(m, 1), st('exists')); eq(m.unverifiedDeletionIds, [3])
  await bad(create(m, livreReq), /consulte novamente/i) // 3 segue não verificado
  release(m, 1); eq(delIds(m), [3]); never(post); never(put); never(del)
  await okm(recDel(m, 3), st('exists')); del.mockResolvedValue(undefined)
  await remove(m, lista[3]); await remove(m, lista[0]); eq(del.mock.calls, [[`${LP}/4`], [`${LP}/1`]])
  await bad(update(m, 5, rq('Atos Novo', 3)), /região/); await bad(create(m, { ...req, topicoPaiId: 3 }), /região/); again()
  seed(1, 3); const varias = mount({ apiGet: get({ 1: http(404) }), apiPost: vi.fn() })
  eq(varias.unverifiedDeletionIds, [1, 3]); await ok(recDel(varias, 1), st('deleted')); eq(delIds(varias), [3])
  await bad(create(varias, livreReq), /consulte novamente/i) // a outra segue bloqueando
  await okm(recDel(varias, 3), st('exists')); eq(varias.unverifiedDeletionIds, []); again()
  failStorage()
  const delMem = rej(net()); const putMem = rej(net())
  const p1 = mount({ apiDelete: delMem, apiPut: putMem }); await bad(remove(p1, lista[0]))
  eq(p1.isDeletePersistenceUnavailable, true); eq(delIds(p1), [1]); await bad(update(p1, 3, rq('Adm Atualizado', null, 1, E)))
  eq(p1.isEditPersistenceUnavailable, true); eq(editIds(p1), [3]) // edição incerta só em memória
  await bad(update(p1, 3, rq('Adm Atualizado', null, 1, E)), /edição não reconciliada/)
  await bad(remove(p1, lista[2]), /edição não reconciliada|região/) // próprio tópico protegido em memória
  once(putMem); once(delMem); vi.restoreAllMocks(); again()
  seed(1); seedEdit(3, rq('Adm Novo', null, 1, E), 'Adm') // not-found global: decisões/liberação esperam
  const g = get(); const put404 = rej(http(404)); const delNf = vi.fn()
  const nf = mount({ apiGet: g, apiPut: put404, apiDelete: delNf })
  await okm(recDel(nf, 1), st('exists')); await okm(recEdit(nf, 3), st('different'))
  await bad(update(nf, 5, rq('Atos Novo', 3)), 'Não encontrado.'); eq(nf.state.status, 'not-found')
  const before = nf.state; const gets = g.mock.calls.length
  await blockedDecisions(nf, [() => keepEdit(nf, 3), () => retryEdit(nf, 3)], /Atualize a lista/)
  releaseBad(nf, 1, /Atualize a lista/); eq(nf.state, before); eq(g.mock.calls.length, gets); once(put404); never(delNf)
  eq(delIds(nf), [1]); eq(editIds(nf), [3])
  eq(nf.deleteReconciliationResults[1].status, 'exists'); eq(nf.editReconciliationResults[3].status, 'different')
  await okm(recDel(nf, 1), st('exists')); await okm(recEdit(nf, 3), st('different')) // consultar livre
  eq(nf.state, before); act(() => nf.result.current.reset()); eq(nf.state.status, 'idle') // reset libera decisões e liberação
  release(nf, 1); eq(delIds(nf), []); await okm(keepEdit(nf, 3), st('kept')); eq(editIds(nf), []); once(put404); never(delNf) })
it('usar atuais × reaplicar: exige different, nova consulta, iguais/erro/1 PUT/ausente/sync', async () => {
  seedEdit(1, updReq, 'Const'); seedEdit(2, rq('Ctrl Novo', 1, 0, E), 'Ctrl')
  seedEdit(3, admReq, 'Adm'); seedEdit(5, rq('Atos Novo', 3, 0, E), 'Atos')
  const over = { list: lista, 1: lista[0] }; const admNovo = { ...lista[2], descricao: 'Adm Novo', status: E }
  const put = seq(http(400, 'Pai inválido.'), admNovo); const g = get(over); const m = mount({ apiGet: g, apiPut: put })
  await bad(keepEdit(m, 2), /Consulte o tópico/); never(put)
  for (const id of [1, 2, 3, 5]) await okm(recEdit(m, id), st('different'))
  over[1] = updated; await okm(retryEdit(m, 1), { status: 'updated', topic: updated }); never(put) // iguais: sem PUT
  over[2] = new Error('Falha consulta'); await okm(keepEdit(m, 2), { status: 'unavailable', message: 'Falha consulta' })
  await bad(keepEdit(m, 2), /Consulte o tópico/); await okm(recEdit(m, 2), st('unavailable')); delete over[2]
  await okm(recEdit(m, 2), st('different')); const getsBefore = g.mock.calls.filter(([path]) => path === `${LP}/2`).length
  await okm(keepEdit(m, 2), kept(lista[1])); eq(editIds(m), [3, 5]); never(put)
  eq(g.mock.calls.filter(([path]) => path === `${LP}/2`).length, getsBefore + 1) // nova consulta na decisão
  await okm(retryEdit(m, 3), st('unavailable')); once(put) // erro preserva
  await okm(recEdit(m, 3), st('different')); await okm(retryEdit(m, 3), { status: 'updated', topic: admNovo })
  eq(put.mock.calls, [[`${LP}/3`, admReq], [`${LP}/3`, admReq]])
  over[5] = http(404); await ok(retryEdit(m, 5), st('missing')); eq(editIds(m), []); again() // ausente: sem PUT
  const over2 = { list: lista }; const put2 = vi.fn().mockRejectedValueOnce(net())
    .mockImplementation(async () => { over2.list = new Error('Falha lista'); return updated })
  const m2 = await editPend({ apiGet: get(over2), apiPut: put2 }); await okm(recEdit(m2, 1), st('different'))
  await bad(retryEdit(m2, 1), MutationSyncError); expectSyncFailed(m2, 'edit'); eq(editIds(m2), []); times(put2, 2) })
it('reaplicar valida hierarquia e região; keep bloqueado por exclusão', async () => {
  seedEdit(1, rq('Novo', 2, 0, E), 'Const'); seedEdit(5, rq('Novo', 999, 0, E), 'Atos')
  const put = vi.fn(); const m = mount({ apiPut: put })
  for (const [id, msg] of [[1, /descendente.*ciclo/i], [5, /não existe mais/i]]) {
    await okm(recEdit(m, id), st('different'))
    await okm(retryEdit(m, id), { status: 'unavailable', message: expect.stringMatching(msg) }); never(put)
    await okm(keepEdit(m, id), st('kept')) } // different preservado: usar atuais segue disponível
  again(); seed(1); seedEdit(2, rq('Ctrl Novo', 1, 0, E), 'Ctrl'); const m3 = mount({ apiGet: get() })
  await okm(recEdit(m3, 2), st('different')); await bad(keepEdit(m3, 2), /exclusão pendente/)
  await okm(recDel(m3, 1), st('exists'))
  await okm(retryEdit(m3, 2), { status: 'unavailable', message: expect.stringMatching(/região de uma exclusão/i) })
  eq(editIds(m3), [2]) }); it('resolução de edição em andamento bloqueia', async () => {
  let resolvePut; const put = vi.fn().mockRejectedValueOnce(net()).mockImplementationOnce(() => new Promise((r) => { resolvePut = r }))
  const m = await editPend({ apiPut: put }); await okm(recEdit(m, 1), st('different')); let first
  await act(async () => { first = m.result.current.retryEditAfterUncertainOutcome(1); await vi.waitFor(() => times(put, 2)) })
  eq(m.editResolutionInProgress, { topicoId: 1, action: 'retry' })
  await bad(retryEdit(m, 1), /em andamento/); await bad(keepEdit(m, 1), /em andamento/); await bad(update(m, 3, rq('Adm', null, 2, E)), /em andamento/)
  await act(async () => { resolvePut(updated); await expect(first).resolves.toMatchObject(st('updated')) })
  eq(m.editResolutionInProgress, null) })
