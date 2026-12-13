import { act, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { MutationSyncError } from '../../../src/CadernoAtlas.Web/src/features/shared/mutationOutcome'
import { useContestDisciplineMutations as useMutations } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineMutations'
import { clearAllUncertainDisciplineDeletions as clearDel } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainDeletions'
import { clearAllUncertainDisciplineEdits as clearEdit } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainEdits'
import { bad, blockedDecisions, deferred, deleteSyncFailed, eq, expectSyncFailed, failStorage, http, makeGet, mo,
  mutationSetup, net, never, ok, once, reconciliationResults, rej, seedRecords, seq, storedIds, times,
  wrap } from '../contest-disciplines/contestTestHarness.jsx'
import { disciplinas as D, requestedDC as rq } from '../contest-disciplines/contestDisciplinesTestHelpers.jsx'
const L = '/api/concursos/10/disciplinas', p = (id) => `${L}/${id}`, NET = 'Failed to fetch'
const DEL = 'cadernoatlas:uncertain-discipline-deletions', EDIT = 'cadernoatlas:uncertain-discipline-edits'
const [d1, d2, d3] = D, req = { nome: 'Administrativo', ordem: 3 }, created = { id: 4, concursoId: 10, ...req }
const upd2 = { nome: 'Português Atualizado', ordem: 1 }, updated = { ...d1, ...rq }, nf = () => http(404, 'Não encontrada.')
const get = makeGet({ list: D, listKey: 'disciplinas', notFound: nf })
const { mount, again } = mutationSetup({ useHook: useMutations, clearDeletions: clearDel, clearEdits: clearEdit,
  get, props: { concursoId: 10 } })
const [create, update, remove, recCreate, recDel, keepDel, retryDel, recEdit, keepEdit, retryEdit] =
  ['createDiscipline', 'updateDiscipline', 'deleteDiscipline', 'reconcile', 'reconcileDelete',
    'keepDisciplineAfterUncertainDelete', 'retryDeleteAfterUncertain', 'reconcileEdit',
    'keepCurrentDisciplineAfterUncertainEdit', 'retryEditAfterUncertainOutcome'].map(wrap)
const unv = (pr) => expect(pr).resolves.toMatchObject({ status: 'unavailable' })
const { exists, different, kept, deleted, missing } = reconciliationResults('discipline')
const seedRec = (id, extra) => ({ concursoId: 10, disciplineId: id, disciplineName: D[id - 1].nome, timestamp: 1, ...extra })
const seedDel = (ids) => seedRecords(DEL, ids.map((id) => seedRec(id, { ordem: D[id - 1].ordem, operation: 'delete' })))
const seedEdit = (es) => seedRecords(EDIT, es.map(([id, r]) => seedRec(id, { requested: r, operation: 'edit' })))
const eqDel = (ids) => eq(storedIds(DEL, 'disciplineId'), ids), eqEdit = (ids) => eq(storedIds(EDIT, 'disciplineId'), ids)
it('cadastro confirmado: prévia/payload/refresh, concorrência', async () => {
  const pending = deferred(), g = get(), post = vi.fn(() => pending.promise), m = mount({ apiGet: g, apiPost: post }); let first
  await act(async () => { first = m.result.current.createDiscipline(req); await waitFor(() => once(post)) })
  eq(m.isSubmitting, true); once(post)
  await act(async () => { pending.resolve(created); await expect(first).resolves.toEqual(created) })
  eq(post.mock.calls, [[L, req]]); times(g, 2) })
it('cadastro incerto: 1 compatível só aceita explicitamente, sem repetir POST', async () => {
  const over = { list: D }, post = rej(net()), m = mount({ apiGet: get(over), apiPost: post })
  await bad(create(m, req), NET); over.list = [...D, created]
  await ok(recCreate(m), null); eq(m.state.possibleMatch, created)
  expect(m.state.message).toMatch(/não é possível confirmar/i)
  await bad(create(m, req), /reconcilie/i); once(post)
  let accepted; act(() => { accepted = m.result.current.acceptPossibleMatch() }); eq(accepted, created)
  await bad(recCreate(m), 'Não existe uma operação pendente de reconciliação.'); once(post) })
it('edição confirmada; incerta persiste várias/bloqueia, different/404/iguais sem PUT', async () => {
  seedEdit([[2, upd2]]); const over = { 1: d1 }
  const put = seq(updated, net(), updated, updated), m = mount({ apiGet: get(over), apiPut: put })
  await ok(update(m, 1, rq), updated); eq(put.mock.calls, [[p(1), rq]])
  await bad(update(m, 1, rq, d1.nome), NET); eqEdit([2, 1])
  await ok(recEdit(m, 1), different(d1)); await bad(update(m, 1, rq), /edição não reconciliada/i); times(put, 2)
  over[2] = nf(); await ok(recEdit(m, 2), missing)
  over[1] = updated; await ok(recEdit(m, 1), { status: 'updated', discipline: updated }); times(put, 2)
  await ok(update(m, 1, rq), updated); times(put, 3) // desbloqueia
  over.list = new Error('lista'); await bad(update(m, 1, rq), MutationSyncError)
  expectSyncFailed(m, 'edit'); times(put, 4) }) // confirmado, sem repetir
it('reaplicar edição: sem different recusado; iguais sem PUT, erro preserva, 1 PUT original, ausente', async () => {
  seedEdit([[1, rq], [2, upd2], [3, req]]); const over = { 1: d1, 2: d2, 3: d3 }
  const put = seq(http(400, 'Recusado.'), { ...d2, ...upd2 }), m = mount({ apiGet: get(over), apiPut: put })
  await bad(retryEdit(m, 1), /consulte/i)
  for (const id of [1, 2, 3]) await ok(recEdit(m, id), different(D[id - 1]))
  over[1] = updated; await ok(retryEdit(m, 1), { status: 'updated', discipline: updated }); never(put) // iguais: sem PUT
  await unv(retryEdit(m, 2)); once(put); await ok(recEdit(m, 2), different(d2)) // erro preserva, exige nova consulta
  await ok(retryEdit(m, 2), { status: 'updated', discipline: { ...d2, ...upd2 } })
  eq(put.mock.calls[1], [p(2), upd2]); times(put, 2)
  over[3] = nf(); await ok(retryEdit(m, 3), missing); eqEdit([]) }) // ausente: sem PUT
// Manter/usar atuais: exige consulta, reconfirma sem mutação; falha/404/200 só a sua.
async function keepFlow({ m, rec, keep, retry, found, gone, pending, mutation, g, getCalls }) {
  await ok(rec(m, 1), found(d1)); await unv(keep(m, 1)); pending([1, 2])
  await bad(keep(m, 1), /consulte/i); await bad(retry(m, 1), /consulte/i)
  await ok(rec(m, 1), found(d1)); await ok(keep(m, 1), gone); pending([2])
  await ok(rec(m, 2), found(d2)); await ok(keep(m, 2), kept(d2)); pending([]); never(mutation); times(g, getCalls) }
it.each([
  ['usar atuais (edição)', async () => { const put = vi.fn(); seedEdit([[1, rq], [2, upd2]])
    const g = seq(net(), d1, net(), d1, nf(), d2, d2), m = mount({ apiGet: g, apiPut: put })
    await bad(keepEdit(m, 1), /consulte/i); await unv(recEdit(m, 1)); eqEdit([1, 2])
    return { m, rec: recEdit, keep: keepEdit, retry: retryEdit, found: different, gone: missing, pending: eqEdit, mutation: put, g, getCalls: 7 } }],
  ['manter (exclusão)', async () => { const g = seq(d1, net(), d1, nf(), d2, d2), del = vi.fn()
    const first = mount({ apiGet: g, apiDelete: del })
    await bad(keepDel(first, 1), /não existe uma exclusão incerta/i); never(g); never(del); again()
    seedDel([1, 2]); const m = mount({ apiGet: g, apiDelete: del })
    await bad(keepDel(m, 1), /consulte/i); await bad(retryDel(m, 1), /consulte/i); never(g); never(del)
    return { m, rec: recDel, keep: keepDel, retry: retryDel, found: exists, gone: deleted, pending: eqDel, mutation: del, g, getCalls: 6 } }],
])('%s: exige consulta, reconfirma sem mutação; falha/404/200 só a sua', async (_n, make) => keepFlow(await make()))
it('exclusão confirmada; incerta persiste/bloqueia; reconcile falha/exists/404 e retry só o seu', async () => {
  const over = {}, g = get(over)
  const del = seq(undefined, net(), net(), net(), nf(), net(), net(), net(), http(400, 'Exclusão recusada.'), http(503, 'incerto'))
  const m = mount({ apiGet: g, apiDelete: del })
  await ok(remove(m, d1), undefined); eq(del.mock.calls, [[p(1)]])
  await bad(remove(m, d1), NET); await bad(remove(m, d1), /exclusão não reconciliada/i); times(del, 2)
  await bad(remove(m, d2), NET); await bad(remove(m, d3), NET); eqDel([1, 2, 3]); times(del, 4)
  over[1] = new Error('falha na consulta'); await ok(recDel(m, 1), { status: 'unavailable', message: 'falha na consulta' })
  await ok(recDel(m, 2), exists(d2)); over[3] = nf(); await ok(recDel(m, 3), deleted); eqDel([1, 2])
  over[1] = d1; await ok(recDel(m, 1), exists(d1)); over[1] = nf(); await ok(retryDel(m, 1), deleted)
  eqDel([2]); times(del, 4) // reconfirmação 404: sem DELETE
  await ok(retryDel(m, 2), deleted); eqDel([]); times(del, 5) // DELETE 404
  await bad(remove(m, d1), NET); await bad(remove(m, d2), NET); await bad(remove(m, d3), NET); eqDel([1, 2, 3])
  const renamed = { ...d1, nome: 'Constitucional Renomeado', ordem: 5 }
  over[1] = d1; await ok(recDel(m, 1), exists(d1)); over[1] = renamed
  await ok(retryDel(m, 1), { status: 'unavailable', message: 'Exclusão recusada.' })
  eq(m.deleteReconciliationResults[1], { status: 'exists', discipline: renamed, message: 'Exclusão recusada.' }) // dados frescos
  await ok(keepDel(m, 1), kept(renamed)); await ok(recDel(m, 2), exists(d2)); await unv(retryDel(m, 2)) // DELETE incerto
  eqDel([2, 3]); await bad(retryDel(m, 2), /consulte/i); times(del, 10); again()
  await deleteSyncFailed(mount, remove, d1, () => storedIds(DEL, 'disciplineId'), MutationSyncError) })
it('resolução em andamento bloqueia, indicador individual', async () => {
  seedDel([1]); const pendingDelete = deferred(), del = vi.fn(() => pendingDelete.promise), m = mount({ apiDelete: del })
  await ok(recDel(m, 1), exists(d1)); let retry
  act(() => { retry = m.result.current.retryDeleteAfterUncertain(1) })
  await waitFor(() => once(del)); eq(m.deleteResolutionInProgress, { disciplineId: 1, action: 'retry' })
  await bad(keepDel(m, 1), /em andamento/i); await bad(recDel(m, 1), /em andamento/i)
  await act(async () => { pendingDelete.resolve(undefined); await expect(retry).resolves.toEqual(deleted) })
  eq(m.deleteResolutionInProgress, null) })
it('decisões esperam sync-failed/cadastro incerto, sem API nem apagar estado/match', async () => {
  seedEdit([[1, rq]]); seedDel([2]); const over = { list: D, 1: d1, 2: d2 }, put = vi.fn(), del = vi.fn()
  const post = vi.fn().mockImplementationOnce(async () => { over.list = new Error('lista'); return created })
    .mockRejectedValueOnce(net())
  const m = mount({ apiGet: get(over), apiPost: post, apiPut: put, apiDelete: del })
  await ok(recEdit(m, 1), different(d1)); await ok(recDel(m, 2), exists(d2))
  const decisions = [() => keepEdit(m, 1), () => retryEdit(m, 1), () => keepDel(m, 2), () => retryDel(m, 2)]
  await bad(create(m, req), MutationSyncError); mo(m.state, { status: 'sync-failed' })
  await blockedDecisions(m, decisions, /atualize a lista/i)
  over.list = D; await bad(create(m, req), NET); over.list = [...D, created]; await ok(recCreate(m), null)
  mo(m.state, { status: 'uncertain', possibleMatch: created })
  await blockedDecisions(m, decisions, /reconcilie/i); eqEdit([1]); eqDel([2]); never(put); never(del)
  await ok(recDel(m, 2), exists(d2)); mo(m.state, { status: 'uncertain', possibleMatch: created }) })
it('independência/proteção cruzada/reset; recupera ao remontar', async () => {
  const del = seq(net(), undefined), put = rej(net()), m = mount({ apiPut: put, apiDelete: del })
  await bad(remove(m, d2), NET); await bad(update(m, 1, rq), NET)
  await bad(remove(m, d1), /edição/); await bad(update(m, 2, req), /exclusão/) // proteção cruzada
  once(put); once(del); act(() => m.result.current.reset()); eqDel([2]); eqEdit([1])
  await remove(m, d3); times(del, 2); again() // outra disciplina segue
  seedEdit([[2, upd2]]); const del2 = rej(net()), first = mount({ apiDelete: del2 })
  await bad(remove(first, d1), NET); first.unmount()
  const over = {}, put2 = vi.fn(), m3 = mount({ apiGet: get(over), apiPut: put2, apiDelete: del2 })
  eq(m3.uncertainDeletions, [expect.objectContaining({ disciplineId: 1 })]) // remontar recupera
  await bad(update(m3, 2, req), /não reconciliada/i); never(put2)
  over[1] = nf(); await ok(recDel(m3, 1), deleted); eqDel([]); once(del2) })
it('persistência indisponível: indicadores, memória protegida, independentes', async () => {
  failStorage(); const put = rej(net()), del = rej(net())
  const m = mount({ apiGet: get({ 1: d1 }), apiPut: put, apiDelete: del })
  await bad(update(m, 1, rq, d1.nome), NET)
  eq(m.uncertainEdits, [expect.objectContaining({ disciplineId: 1, requested: rq })]) // só em memória
  eq(m.isEditPersistenceUnavailable, true); eq(m.isDeletePersistenceUnavailable, false)
  await bad(remove(m, d2), NET); eq(m.isDeletePersistenceUnavailable, true)
  await bad(remove(m, d1), /edição não reconciliada/i); once(put); once(del)
  vi.restoreAllMocks(); await ok(recEdit(m, 1), different(d1)); eq(m.isEditPersistenceUnavailable, true) }) // latch
