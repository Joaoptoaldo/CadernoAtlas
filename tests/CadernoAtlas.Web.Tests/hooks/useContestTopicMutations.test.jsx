import { act } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { MutationSyncError } from '../../../src/CadernoAtlas.Web/src/features/shared/mutationOutcome'
import { useContestTopicMutations } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicMutations'
import { clearAllUncertainTopicDeletions as clearDel } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainDeletions'
import { clearAllUncertainTopicEdits as clearEdit } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainEdits'
import { bad, blockedDecisions, deleteSyncFailed, eq, expectSyncFailed, failStorage, http, makeGet, mutationSetup, net, never, ok, okm, once, reconciliationResults, rej, res, seedRecords, seq, storedRecords, times, wrap } from '../contest-disciplines/contestTestHarness.jsx'
const LP = '/api/concursos/10/disciplinas/2/topicos', E = 'Estudando'
const DEL = 'cadernoatlas:uncertain-topic-deletions', EDIT = 'cadernoatlas:uncertain-topic-edits'
const t = (id, pai, descricao, ordem = 0, status = 'Pendente') => ({ id, disciplinaEditalId: 2, topicoPaiId: pai, descricao, ordem, status })
const lista = [t(1, null, 'Const'), t(2, 1, 'Ctrl', 0, E), t(3, null, 'Adm', 1), t(4, 2, 'Conc'), t(5, 3, 'Atos')]
const rq = (descricao, pai = null, ordem = 0, status = 'Pendente') => ({ descricao, ordem, topicoPaiId: pai, status })
const req = rq('Fund', 1, 1), created = t(6, 1, 'Fund', 1), updReq = rq('Novo', null, 0, E)
const admReq = rq('Adm Novo', null, 1, E), updated = { ...lista[0], descricao: 'Novo', status: E }
const get = makeGet({ list: lista, listKey: 'topicos', notFound: () => http(404) })
const { mount, again } = mutationSetup({ useHook: useContestTopicMutations, clearDeletions: clearDel, clearEdits: clearEdit, get, props: { concursoId: 10, disciplinaId: 2 } })
const [create, update, remove, recCreate, recDel, recEdit, keepEdit, retryEdit] = ['createTopic', 'updateTopic', 'deleteTopic', 'reconcile', 'reconcileDelete', 'reconcileEdit', 'keepCurrentTopicAfterUncertainEdit', 'retryEditAfterUncertainOutcome'].map(wrap)
const st = (status) => ({ status }), { kept } = reconciliationResults('topic')
const ids = (list) => list.map((d) => d.topicoId), delIds = (m) => ids(m.uncertainDeletions), editIds = (m) => ids(m.uncertainEdits)
const release = (m, id) => act(() => m.result.current.releaseDeleteTracking(id))
const releaseBad = (m, id, msg) => expect(() => release(m, id)).toThrow(msg), stored = (key = DEL) => storedRecords(key)
const seedRec = (key, rec) => seedRecords(key, [...stored(key), { concursoId: 10, disciplinaId: 2, timestamp: Date.now(), ...rec }])
const seed = (...topicoIds) => topicoIds.forEach((id) => seedRec(DEL, { topicoId: id, descricao: 'T', ordem: 0, operation: 'delete' }))
const seedEdit = (id, requested, descricao = 'T') => seedRec(EDIT, { topicoId: id, topicDescricao: descricao, requested, operation: 'edit' })
async function pend(api = {}, topic = lista[0]) { const m = mount({ apiDelete: rej(net()), ...api }); await bad(remove(m, topic)); return m }
async function editPend(api = {}) { const m = mount({ apiPut: rej(net()), ...api }); await bad(update(m, 1, updReq)); return m }
it('cadastro confirmado/payload, concorrência e MutationSyncError', async () => {
  const over = { list: lista }; let resolvePost
  const post = vi.fn().mockResolvedValueOnce(created).mockImplementationOnce(() => new Promise((r) => { resolvePost = r }))
    .mockImplementationOnce(async () => { over.list = new Error('lista'); return created })
  const m = mount({ apiGet: get(over), apiPost: post })
  await ok(create(m, req), created); eq(post.mock.calls, [[LP, req]])
  let first; await act(async () => { first = m.result.current.createTopic(req); await vi.waitFor(() => times(post, 2)) })
  await bad(create(m, req), /operação de tópico em andamento/i); times(post, 2)
  await act(async () => { resolvePost(created); await expect(first).resolves.toEqual(created) })
  await bad(create(m, req), MutationSyncError); expectSyncFailed(m, 'create'); times(post, 3); again()
  await deleteSyncFailed(mount, remove, lista[0], delIds, MutationSyncError) })
it('cadastro incerto: bloqueia, não assume, não repete POST, usa compatível', async () => {
  const over = { list: lista }, post = rej(net()), put = vi.fn(), m = mount({ apiGet: get(over), apiPost: post, apiPut: put })
  await bad(create(m, req), 'Failed to fetch'); await bad(update(m, 1, updReq), /reconcilie o cadastro/i); never(put)
  over.list = [...lista, created]; await ok(recCreate(m), null); eq(m.state.possibleMatch, created)
  once(post) })
it('edição incerta persiste; cadastro incerto bloqueia decidir, consultar não apaga', async () => {
  const over = { 1: lista[0] }, put = rej(net())
  const api = { apiGet: get(over), apiPut: put, apiPost: rej(net()) }, m = mount(api)
  await bad(update(m, 1, updReq, 'Const'), 'Failed to fetch')
  eq(stored(EDIT), [expect.objectContaining({ topicoId: 1, requested: updReq })])
  const n = mount(api); await okm(recEdit(n, 1), st('different'))
  await bad(create(n, rq('Novo', null, 2))); eq(n.state.status, 'uncertain')
  await bad(keepEdit(n, 1), /cadastro anterior/); await bad(retryEdit(n, 1), /cadastro anterior/)
  eq(editIds(n), [1]); once(put) })
it('exclusão incerta: registra e 404 sem repetir DELETE', async () => {
  const over = { 1: http(404) }, del = rej(net()), m = await pend({ apiGet: get(over), apiDelete: del })
  eq(stored(), [expect.objectContaining({ topicoId: 1, descricao: 'Const', operation: 'delete' })])
  await ok(recDel(m, 1), st('deleted')); once(del) })
it('região protegida: independentes/bloqueios/ancestral', async () => {
  const post = vi.fn(), put = res({ ...lista[2], ordem: 2 }), del = seq(net(), undefined)
  const m = await pend({ apiPost: post, apiPut: put, apiDelete: del })
  await okm(update(m, 3, rq('Adm', null, 2, E)), { id: 3 })
  for (const attempt of [() => create(m, rq('Neto', 4)), () => update(m, 3, rq('Adm', 2, 1)),
    () => remove(m, lista[1])]) await bad(attempt(), /região/i)
  never(post)
  await ok(remove(m, lista[2]), undefined); eq(delIds(m), [1]); again()
  const anc = await pend({}, lista[1]); await bad(remove(anc, lista[0]), /alcançaria/i) })
it('portão/liberação explícita: recusas/retoma/persistência', async () => {
  seed(1, 3); const over = { list: lista, 1: net() }, post = vi.fn(), put = vi.fn(), del = vi.fn()
  const m = mount({ apiGet: get(over), apiPost: post, apiPut: put, apiDelete: del }); eq(m.unverifiedDeletionIds, [1, 3])
  releaseBad(m, 1, /Consulte novamente/)
  over[1] = lista[0]; over.list = new Error('Falha na lista')
  await okm(recDel(m, 1), st('unavailable')); eq(m.unverifiedDeletionIds, [1, 3]); releaseBad(m, 1, /Consulte novamente/)
  await bad(create(m, rq('Livre', null, 2)), /consulte novamente/i); never(post)
  over.list = lista; await okm(recDel(m, 1), st('exists')); eq(m.unverifiedDeletionIds, [3])
  release(m, 1); eq(delIds(m), [3]); never(post); never(put); never(del) // liberar não chama a API
  await okm(recDel(m, 3), st('exists')); del.mockResolvedValue(undefined)
  await remove(m, lista[0]); eq(del.mock.calls, [[`${LP}/1`]]); again()
  failStorage(); const delMem = rej(net()), putMem = rej(net()), p1 = mount({ apiDelete: delMem, apiPut: putMem })
  await bad(remove(p1, lista[0])); eq([p1.isDeletePersistenceUnavailable, delIds(p1)], [true, [1]])
  await bad(update(p1, 3, rq('Adm Atualizado', null, 1, E)))
  eq([p1.isEditPersistenceUnavailable, editIds(p1)], [true, [3]])
  once(putMem); once(delMem)
  vi.restoreAllMocks(); again(); seed(1); seedEdit(3, admReq, 'Adm')
  const g = get(), put404 = rej(http(404)), delNf = vi.fn(), nf = mount({ apiGet: g, apiPut: put404, apiDelete: delNf })
  await okm(recDel(nf, 1), st('exists')); await okm(recEdit(nf, 3), st('different'))
  await bad(update(nf, 5, rq('Atos Novo', 3)), 'Não encontrado.')
  const gets = g.mock.calls.length
  await blockedDecisions(nf, [() => keepEdit(nf, 3), () => retryEdit(nf, 3)], /Atualize a lista/)
  releaseBad(nf, 1, /Atualize a lista/); eq(g.mock.calls.length, gets)
  once(put404); never(delNf)
  act(() => nf.result.current.reset()); eq(nf.state.status, 'idle') // reset libera decisões e liberação
  release(nf, 1); eq(delIds(nf), []); await okm(keepEdit(nf, 3), st('kept')); eq(editIds(nf), []) })
it('usar atuais × reaplicar: exige different, nova consulta, iguais/1 PUT', async () => {
  seedEdit(1, updReq, 'Const'); seedEdit(2, rq('Ctrl Novo', 1, 0, E), 'Ctrl'); seedEdit(3, admReq, 'Adm')
  const over = { list: lista, 1: lista[0] }, admNovo = { ...lista[2], descricao: 'Adm Novo', status: E }
  const put = res(admNovo), g = get(over), m = mount({ apiGet: g, apiPut: put })
  const gets2 = () => g.mock.calls.filter(([path]) => path === `${LP}/2`).length
  await bad(keepEdit(m, 2), /Consulte o tópico/); never(put)
  for (const id of [1, 2, 3]) await okm(recEdit(m, id), st('different'))
  over[1] = updated; await okm(retryEdit(m, 1), { status: 'updated', topic: updated }); never(put) // iguais: sem PUT
  const antes = gets2()
  await okm(keepEdit(m, 2), kept(lista[1])); eq(editIds(m), [3]); never(put); eq(gets2(), antes + 1) // nova consulta
  await okm(retryEdit(m, 3), { status: 'updated', topic: admNovo })
  eq(put.mock.calls, [[`${LP}/3`, admReq]]) }) // um único PUT no retry
it('keep/retry bloqueados por exclusão pendente na região', async () => {
  seed(1); seedEdit(2, rq('Ctrl Novo', 1, 0, E), 'Ctrl'); const m3 = mount({ apiGet: get() })
  await okm(recEdit(m3, 2), st('different')); await bad(keepEdit(m3, 2), /exclusão pendente/)
  await okm(recDel(m3, 1), st('exists'))
  await okm(retryEdit(m3, 2), { status: 'unavailable', message: expect.stringMatching(/região de uma exclusão/i) })
  eq(editIds(m3), [2]) })
it('resolução de edição em andamento bloqueia concorrência', async () => {
  let resolvePut; const put = vi.fn().mockRejectedValueOnce(net()).mockImplementationOnce(() => new Promise((r) => { resolvePut = r }))
  const m = await editPend({ apiPut: put }); await okm(recEdit(m, 1), st('different')); let first
  await act(async () => { first = m.result.current.retryEditAfterUncertainOutcome(1); await vi.waitFor(() => times(put, 2)) })
  eq(m.editResolutionInProgress, { topicoId: 1, action: 'retry' })
  await bad(retryEdit(m, 1), /em andamento/); await bad(keepEdit(m, 1), /em andamento/)
  await act(async () => { resolvePut(updated); await expect(first).resolves.toMatchObject(st('updated')) })
  eq(m.editResolutionInProgress, null) })
