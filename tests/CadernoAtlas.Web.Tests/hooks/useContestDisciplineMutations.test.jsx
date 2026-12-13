import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { MutationSyncError } from '../../../src/CadernoAtlas.Web/src/features/shared/mutationOutcome'
import { useContestDisciplineMutations as useMutations } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineMutations'
import { clearAllUncertainDisciplineDeletions as clearDel } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainDeletions'
import { clearAllUncertainDisciplineEdits as clearEdit } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainEdits'

const L = '/api/concursos/10/disciplinas'
const p = (id) => `${L}/${id}`
const DEL = 'cadernoatlas:uncertain-discipline-deletions'
const EDIT = 'cadernoatlas:uncertain-discipline-edits'
const D = ['Constitucional', 'Português', 'Lógico']
  .map((nome, i) => ({ id: i + 1, concursoId: 10, nome, ordem: i }))
const [d1, d2, d3] = D
const req = { nome: 'Administrativo', ordem: 3 }
const created = { id: 4, concursoId: 10, ...req }
const requested = { nome: 'Constitucional Atualizado', ordem: 5 }
const upd2 = { nome: 'Português Atualizado', ordem: 1 }
const updated = { ...d1, ...requested }
const NET = 'Failed to fetch'
const net = () => new TypeError(NET)
const res = (status) => (discipline) => ({ status, discipline })
const exists = res('exists'); const different = res('different'); const kept = res('kept')
const deleted = { status: 'deleted' }; const missing = { status: 'missing' }
const http = (status, message = 'Erro HTTP.') => new HttpError(message, status)
const nf = () => http(404, 'Não encontrada.')
// Fila: Error rejeita, outro valor (inclusive Promise) resolve.
const seq = (...values) => { const fn = vi.fn(); values.forEach((v) => (v instanceof Error ? fn.mockRejectedValueOnce(v) : fn.mockResolvedValueOnce(v))); return fn }
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r }); return { promise, resolve } }
// get/post/put/del são os mocks de apiGet/apiPost/apiPut/apiDelete.
const setup = ({ get, post, put, del } = {}) =>
  renderHook(() => useMutations({ concursoId: 10, apiGet: get, apiPost: post, apiPut: put, apiDelete: del })).result
// Métodos já dentro de act; ok/fails/unavailable conferem o desfecho.
const call = (method) => async (r, ...args) => {
  let value; let error; await act(async () => { try { value = await r.current[method](...args) } catch (e) { error = e } })
  if (error) throw error
  return value
}
const [create, update, remove, recCreate, recDel, keepDel, retryDel, recEdit, keepEdit, retryEdit] = [
  'createDiscipline', 'updateDiscipline', 'deleteDiscipline', 'reconcile', 'reconcileDelete',
  'keepDisciplineAfterUncertainDelete', 'retryDeleteAfterUncertain', 'reconcileEdit',
  'keepCurrentDisciplineAfterUncertainEdit', 'retryEditAfterUncertainOutcome',
].map(call)
const ok = (promise, expected) => expect(promise).resolves.toEqual(expected)
const fails = (promise, error) => expect(promise).rejects.toThrow(error)
const unavailable = (promise) => expect(promise).resolves.toMatchObject({ status: 'unavailable' })
const seed = (key, records) => sessionStorage.setItem(key, JSON.stringify(records))
const seedBase = (id) => ({ concursoId: 10, disciplineId: id, disciplineName: D[id - 1].nome, timestamp: 1 })
const seedDel = (ids) => seed(DEL, ids.map((id) => ({ ...seedBase(id), ordem: D[id - 1].ordem, operation: 'delete' })))
const seedEdit = (entries) => seed(EDIT, entries.map(([id, requested]) => ({ ...seedBase(id), requested, operation: 'edit' })))
const stored = (key) => JSON.parse(sessionStorage.getItem(key))
const expectIds = (key, ids) => expect(stored(key)?.map((r) => r.disciplineId) ?? []).toEqual(ids)
const expectDel = (ids) => expectIds(DEL, ids); const expectEdit = (ids) => expectIds(EDIT, ids)
const st = (r) => r.current.state
const stateIs = (r, state) => expect(st(r)).toMatchObject(state)
const delResult = (r, id) => r.current.deleteReconciliationResults[id]
const editResult = (r, id) => r.current.editReconciliationResults[id]
const calls = (fn, expected) => expect(fn.mock.calls).toEqual(expected)
const times = (fn, n) => expect(fn).toHaveBeenCalledTimes(n)
const never = (fn) => expect(fn).not.toHaveBeenCalled()
const idle = (r) => expect(st(r)).toEqual({ status: 'idle' })
const isUnavail = (result) => expect(result.status).toBe('unavailable')
const needsQuery = (promise) => fails(promise, /consulte/i)
// Decisões bloqueadas pelo estado global, sem sobrescrevê-lo.
const blocked = async (r, decisions, error) => {
  const before = st(r)
  for (const decide of decisions) await fails(decide(), error)
  expect(st(r)).toEqual(before)
}
const resetStorage = () => { clearDel(); clearEdit(); sessionStorage.clear() }
beforeEach(resetStorage)
afterEach(() => { cleanup(); vi.restoreAllMocks(); resetStorage(); vi.clearAllMocks() })
describe('cadastro', () => {
  it('confirmado/prévia/404: payload, 1 POST, refresh, 2ª bloqueada, prévia sem POST', async () => {
    const pending = deferred(); const get = seq(D, D); const post = vi.fn(() => pending.promise); const r = setup({ get, post }); let first
    await act(async () => { first = r.current.createDiscipline(req); await waitFor(() => times(post, 1)) }); expect(r.current.isSubmitting).toBe(true)
    await fails(create(r, req), /em andamento/i); times(post, 1)
    await act(async () => { pending.resolve(created); await expect(first).resolves.toEqual(created) }); expect(r.current.isSubmitting).toBe(false)
    calls(post, [[L, req]]); calls(get, [[L], [L]]); stateIs(r, { status: 'success', mode: 'create' }); const post2 = seq(http(404, 'concurso NF'))
    const r2 = setup({ get: seq(new Error('falha na consulta'), D), post: post2 })
    await fails(create(r2, req), 'falha na consulta'); never(post2); stateIs(r2, { status: 'error', mode: 'create' })
    await fails(create(r2, req), 'concurso NF'); times(post2, 1)
    stateIs(r2, { status: 'not-found', message: expect.stringMatching(/concurso selecionado não foi encontrado/i) })
  })
  const recreated = { id: 4, concursoId: 10, nome: d1.nome, ordem: 0 }
  it.each([
    ['1 compatível: possibleMatch, só aceita explicitamente', { after: [...D, created], match: created }],
    ['nenhum compatível mantém', { after: D, message: /ainda não confirmou/i }],
    ['vários compatíveis não identificam', { after: [...D, created, { ...created, id: 5 }], message: /vários cadastros/i }],
    ['fantasma mesmo nome/ordem: só o novo é match', { seed: [1], request: { nome: d1.nome, ordem: 0 }, after: [...D, recreated], match: recreated }],
  ])('incerto: %s', async (_n, { seed: seedIds, request = req, after, match, message = /não é possível confirmar/i }) => {
    if (seedIds) seedDel(seedIds)
    const post = seq(net()); const r = setup({ get: seq(D, after), post })
    await fails(create(r, request), NET); stateIs(r, { status: 'uncertain', mode: 'create' }); await ok(recCreate(r), null)
    stateIs(r, { status: 'uncertain', ...(match ? { possibleMatch: match } : {}) })
    if (!match) expect(st(r).possibleMatch).toBeUndefined()
    expect(st(r).message).toMatch(message); await fails(create(r, req), /reconcilie/i); await fails(update(r, 2, req), /reconcilie/i); times(post, 1)
    if (match) {
      let accepted; act(() => { accepted = r.current.acceptPossibleMatch() })
      expect(accepted).toEqual(match); stateIs(r, { status: 'reconciled', discipline: match }); expect(r.current.acceptPossibleMatch()).toBeNull()
      await fails(recCreate(r), 'Não existe uma operação pendente de reconciliação.')
    }
    if (seedIds) expectDel(seedIds)
    times(post, 1)
  })
})
describe('MutationSyncError: confirmado, lista não atualiza', () => {
  it.each([
    ['create', created, (r) => create(r, req), true],
    ['edit', updated, (r) => update(r, 1, requested)],
    ['delete', undefined, (r) => remove(r, d1)],
  ])('%s', async (mode, value, run, preview) => {
    const mutation = seq(value); const get = seq(...(preview ? [D] : []), new Error('lista'))
    const r = setup({ get, post: mutation, put: mutation, del: mutation })
    await fails(run(r), MutationSyncError); times(mutation, 1); stateIs(r, { status: 'sync-failed', mode })
    expect(st(r).message).toMatch(/lista não pôde ser atualizada/i)
  })
})
describe('edição', () => {
  // Edição incerta reconciliada como 'different'.
  const setupDifferent = async (get, put = vi.fn(), extra = {}) => {
    seedEdit([[1, requested]]); const r = setup({ get, put, ...extra })
    await ok(recEdit(r, 1), different(d1))
    return r
  }
  it('confirmada/400/404; incerta persiste/bloqueia, different/404/iguais sem PUT', async () => {
    const get = seq(D, D); const put = seq(updated, http(400, 'Nome inválido.'), http(404, 'disciplina NF'), updated)
    const r = setup({ get, put }); await ok(update(r, 1, requested), updated)
    calls(put, [[p(1), requested]]); calls(get, [[L]]); stateIs(r, { status: 'success', mode: 'edit' })
    await fails(update(r, 1, requested), 'Nome inválido.')
    stateIs(r, { status: 'error', mode: 'edit', message: 'Nome inválido.' }); expect(r.current.uncertainEdits).toEqual([])
    await fails(update(r, 1, requested), 'disciplina NF'); stateIs(r, { status: 'not-found' }); expectEdit([])
    await ok(update(r, 1, requested), updated) // não bloqueia
    times(put, 4)
    seedEdit([[2, upd2]]); const put2 = seq(net(), updated); const get2 = seq(d1, nf(), updated, D)
    const r2 = setup({ get: get2, put: put2 }); await fails(update(r2, 1, requested, d1.nome), NET)
    idle(r2); expectEdit([2, 1]) // várias coexistem
    expect(stored(EDIT)).toEqual([
      expect.objectContaining({ disciplineId: 2 }),
      expect.objectContaining({ disciplineId: 1, requested, operation: 'edit' }),
    ])
    await ok(recEdit(r2, 1), different(d1)); expect(editResult(r2, 1)).toEqual(different(d1))
    await fails(update(r2, 1, requested), /edição não reconciliada/i); times(put2, 1)
    await ok(recEdit(r2, 2), missing); idle(r2); expectEdit([1])
    await ok(recEdit(r2, 1), { status: 'updated', discipline: updated }); times(put2, 1); expectEdit([])
    await ok(update(r2, 1, requested), updated); times(put2, 2) // desbloqueia
    calls(get2, [[p(1)], [p(2)], [p(1)], [L]])
  })
  it('reaplicar: sem different recusado, iguais sem PUT, senão 1 PUT original', async () => {
    const put = vi.fn(); seedEdit([[1, requested]]); const first = setup({ get: seq(d1, updated, D), put })
    await needsQuery(retryEdit(first, 1)); await ok(recEdit(first, 1), different(d1))
    await ok(retryEdit(first, 1), { status: 'updated', discipline: updated }); never(put); expectEdit([])
    const put2 = seq(updated); const get2 = seq(d1, d1, D)
    const r = await setupDifferent(get2, put2); await ok(retryEdit(r, 1), { status: 'updated', discipline: updated })
    calls(put2, [[p(1), requested]]); calls(get2, [[p(1)], [p(1)], [L]]); expectEdit([]); stateIs(r, { status: 'success', mode: 'edit' })
  })
  it.each([
    ['HTTP 400', 400], ['HTTP 503', 503], ['PUT 404', 404], ['reconfirmação 404', 'reconf'],
  ])('reaplicar %s: erro preserva/exige consulta; 404 ausente sem repetir', async (_n, kind) => {
    const put = kind === 'reconf' ? vi.fn() : seq(http(kind, 'Recusado.')); const r = await setupDifferent(seq(d1, kind === 'reconf' ? nf() : d1, D), put)
    if (kind === 400 || kind === 503) {
      await unavailable(retryEdit(r, 1)); expectEdit([1]); isUnavail(editResult(r, 1)); await needsQuery(retryEdit(r, 1))
    } else {
      await ok(retryEdit(r, 1), missing); expectEdit([])
    }
    times(put, kind === 'reconf' ? 0 : 1)
  })
  it('decisão espera sync-failed/cadastro incerto, sem apagar estado/match', async () => {
    const put = vi.fn(); const get = seq(d1, D, net(), D, [...D, created], d1); const post = seq(created, net())
    const r = await setupDifferent(get, put, { post }); await fails(create(r, req), MutationSyncError)
    stateIs(r, { status: 'sync-failed' }); await blocked(r, [() => keepEdit(r, 1), () => retryEdit(r, 1)], /atualize a lista/i)
    expectEdit([1]); never(put); await fails(create(r, req), NET)
    await ok(recCreate(r), null); stateIs(r, { status: 'uncertain', possibleMatch: created })
    await ok(recEdit(r, 1), different(d1)); stateIs(r, { status: 'uncertain', possibleMatch: created })
    await blocked(r, [() => keepEdit(r, 1)], /reconcilie/i); expectEdit([1])
  })
})
describe('manter/usar atuais', () => {
  // Adaptador: [r, rec, keep, retry, found, gone, pending, result, mutation, get, getCalls].
  it.each([
    ['usar atuais (edição)', async () => {
      const put = vi.fn(); seedEdit([[1, requested], [2, upd2]]); const get = seq(net(), d2, d1, net(), d1, nf(), d2, d2); const r = setup({ get, put })
      await needsQuery(keepEdit(r, 1))
      await unavailable(recEdit(r, 1)); await unavailable(recEdit(r, 1)) // falha e id divergente preservam
      expectEdit([1, 2]); isUnavail(editResult(r, 1))
      return [r, recEdit, keepEdit, retryEdit, different, missing, expectEdit, editResult, put, get, 8]
    }],
    ['manter (exclusão)', async () => {
      const get = seq(d1, net(), d1, nf(), d2, d2); const del = vi.fn(); const first = setup({ get, del })
      await fails(keepDel(first, 1), /não existe uma exclusão incerta/i)
      await fails(retryDel(first, 1), /não existe uma exclusão incerta/i); never(get); never(del)
      seedDel([1, 2]); const r = setup({ get, del })
      await needsQuery(keepDel(r, 1)); await needsQuery(retryDel(r, 1)); never(get); never(del); expectDel([1, 2])
      return [r, recDel, keepDel, retryDel, exists, deleted, expectDel, delResult, del, get, 6]
    }],
  ])('%s: exige consulta, reconfirma sem mutação; falha/404/200 só a sua', async (_n, makeCase) => {
    const [r, rec, keep, retry, found, gone, pending, result, mutation, get, getCalls] = await makeCase()
    await ok(rec(r, 1), found(d1)); expect(result(r, 2)).toBeUndefined()
    await unavailable(keep(r, 1)); pending([1, 2]); isUnavail(result(r, 1))
    await needsQuery(keep(r, 1)); await needsQuery(retry(r, 1)); await ok(rec(r, 1), found(d1)); await ok(keep(r, 1), gone); pending([2])
    await ok(rec(r, 2), found(d2)); await ok(keep(r, 2), kept(d2)); pending([]); never(mutation); times(get, getCalls)
  })
})
describe('exclusão', () => {
  it('confirmada/DELETE 404; incerta persiste/bloqueia; reconcile falha/exists/404 só o seu', async () => {
    const get = seq(D, new Error('falha na consulta'), d2, nf()) // DELETE 404 não faz refresh
    const del = seq(undefined, nf(), net(), net(), net()); const r = setup({ get, del })
    await ok(remove(r, d1), undefined); calls(del, [[p(1)]]); calls(get, [[L]])
    stateIs(r, { status: 'deleted', disciplineId: 1 }); await ok(remove(r, d1), undefined); stateIs(r, { status: 'deleted', disciplineId: 1 })
    expect(st(r).message).toMatch(/já havia sido excluída/i); expectDel([])
    await fails(remove(r, d1), NET); idle(r); expect(stored(DEL)).toEqual([expect.objectContaining({
      concursoId: 10, disciplineId: 1, disciplineName: d1.nome, ordem: 0, operation: 'delete',
    })])
    await fails(remove(r, d1), /exclusão não reconciliada/i); times(del, 3)
    await fails(remove(r, d2), NET); await fails(remove(r, d3), NET); expectDel([1, 2, 3]); times(del, 5)
    // Sem registro, reconcile não consulta a API.
    await fails(recDel(r, 999), /não existe uma exclusão incerta/i)
    await fails(recCreate(r), 'Não existe uma operação pendente de reconciliação.'); times(get, 1)
    await ok(recDel(r, 1), { status: 'unavailable', message: 'falha na consulta' })
    isUnavail(delResult(r, 1)); await ok(recDel(r, 2), exists(d2))
    expect(delResult(r, 2)).toEqual(exists(d2)); await ok(recDel(r, 3), deleted)
    calls(get, [[L], [p(1)], [p(2)], [p(3)]]); expectDel([1, 2]); idle(r)
  })
  it('excluir novamente: 1 DELETE/refresh; DELETE/reconfirmação 404; erro preserva; sync-fail', async () => {
    seedDel([1, 2, 3]); const get = seq(d1, d1, D, d2, d2, D, d3, nf(), D); const del = seq(undefined, nf())
    const r = setup({ get, del }); await ok(recDel(r, 1), exists(d1)); await ok(retryDel(r, 1), deleted)
    expectDel([2, 3]); stateIs(r, { status: 'deleted', disciplineId: 1 }); await ok(recDel(r, 2), exists(d2))
    await ok(retryDel(r, 2), deleted); expect(st(r).message).toMatch(/já havia sido excluída/i); expectDel([3])
    await ok(recDel(r, 3), exists(d3)); await ok(retryDel(r, 3), deleted); expectDel([]); expect(delResult(r, 3)).toBeUndefined()
    // Consulta, reconfirmação, DELETE e refresh; a 3ª sem DELETE.
    calls(del, [[p(1)], [p(2)]]); calls(get, [[p(1)], [p(1)], [L], [p(2)], [p(2)], [L], [p(3)], [p(3)], [L]])
    // Erro definido/incerto e falha de reconfirmação preservam a pendência.
    seedDel([1, 2, 3]); const renamed = { ...d1, nome: 'Constitucional Renomeado', ordem: 5 }
    const get2 = seq(d1, renamed, renamed, d2, net(), d2, d2, d3, d3, net())
    const del2 = seq(http(400, 'Exclusão recusada.'), http(503, 'incerto'), undefined); const r2 = setup({ get: get2, del: del2 })
    await ok(recDel(r2, 1), exists(d1)); await ok(retryDel(r2, 1), { status: 'unavailable', message: 'Exclusão recusada.' })
    expectDel([1, 2, 3]) // exists preservado, com dados frescos e mensagem:
    expect(delResult(r2, 1)).toEqual({ status: 'exists', discipline: renamed, message: 'Exclusão recusada.' })
    await ok(keepDel(r2, 1), kept(renamed)); expectDel([2, 3]); await ok(recDel(r2, 2), exists(d2))
    await unavailable(retryDel(r2, 2)) // reconfirmação falhou
    times(del2, 1); expectDel([2, 3]); isUnavail(delResult(r2, 2))
    await ok(recDel(r2, 2), exists(d2)); await unavailable(retryDel(r2, 2)) // DELETE incerto
    times(del2, 2); expectDel([2, 3]); isUnavail(delResult(r2, 2))
    await needsQuery(retryDel(r2, 2)); times(del2, 2); await ok(recDel(r2, 3), exists(d3))
    await fails(retryDel(r2, 3), MutationSyncError); stateIs(r2, { status: 'sync-failed', mode: 'delete' }); expectDel([2]); times(del2, 3)
  })
  it('resolução em andamento bloqueia, indicador individual; cadastro×exclusão independentes', async () => {
    seedDel([1]); const pendingGet = deferred(); const pendingDelete = deferred()
    const get = seq(pendingGet.promise, d1, D); const del = vi.fn(() => pendingDelete.promise); const post = vi.fn()
    const r = setup({ get, post, del }); let reconciliation
    act(() => { reconciliation = r.current.reconcileDelete(1) }); times(get, 1)
    expect(r.current.isReconciling).toBe(true); expect(r.current.deleteResolutionInProgress).toEqual({ disciplineId: 1, action: 'reconcile' })
    await fails(create(r, req), /reconciliação em andamento/i); never(post)
    await act(async () => { pendingGet.resolve(d1); await expect(reconciliation).resolves.toEqual(exists(d1)) })
    expect(r.current.deleteResolutionInProgress).toBeNull(); let retry; act(() => { retry = r.current.retryDeleteAfterUncertain(1) })
    await waitFor(() => times(del, 1)); expect(r.current.isSubmitting).toBe(true)
    expect(r.current.deleteResolutionInProgress).toEqual({ disciplineId: 1, action: 'retry' })
    await fails(create(r, req), /em andamento/i); await fails(keepDel(r, 1), /em andamento/i); await fails(recDel(r, 1), /em andamento/i); never(post)
    await act(async () => { pendingDelete.resolve(undefined); await expect(retry).resolves.toEqual(deleted) })
    expect(r.current.deleteResolutionInProgress).toBeNull(); expectDel([])
    // Cadastro×exclusão incertos não se apagam.
    seedDel([1, 2]); const get2 = seq(d1, D, [...D, created], nf()); const del2 = vi.fn()
    const r2 = setup({ get: get2, post: seq(net()), del: del2 }); await ok(recDel(r2, 1), exists(d1))
    await fails(create(r2, req), NET); stateIs(r2, { status: 'uncertain', mode: 'create' }); expectDel([1, 2])
    await ok(recCreate(r2), null); stateIs(r2, { status: 'uncertain', possibleMatch: created }); expectDel([1, 2])
    await blocked(r2, [() => keepDel(r2, 1), () => retryDel(r2, 1)], /reconcilie/i); never(del2); expectDel([1, 2])
    await ok(recDel(r2, 2), deleted); expectDel([1]); stateIs(r2, { status: 'uncertain', possibleMatch: created })
  })
  it.each([
    ['sync-failed', () => seq(d1, D, new Error('lista'), d1), () => seq(created)],
    ['not-found', () => seq(d1, D, d1), () => seq(http(404, 'concurso NF'))],
  ])('manter/excluir novamente esperam %s global, sem API/estado', async (globalStatus, makeGet, makePost) => {
    seedDel([1]); const get = makeGet(); const del = vi.fn(); const r = setup({ get, post: makePost(), del })
    await ok(recDel(r, 1), exists(d1)); await fails(create(r, req), /./); stateIs(r, { status: globalStatus })
    const before = st(r); const getCalls = get.mock.calls.length
    await blocked(r, [() => keepDel(r, 1), () => retryDel(r, 1)], /atualize a lista/i); times(get, getCalls); never(del); expectDel([1])
    await ok(recDel(r, 1), exists(d1)); expect(st(r)).toEqual(before)
  })
})
describe('independência e persistência', () => {
  it('independência/proteção cruzada/reset; recupera remontar/módulos/troca', async () => {
    const del = seq(net(), undefined); const put = seq(net(), { ...d3, nome: 'Lógico Atualizado' }); const post = seq(created)
    const r = setup({ get: seq(D, D, D, D), post, put, del }); await fails(remove(r, d2), NET) // exclusão incerta
    await fails(update(r, 1, requested), NET) // edição incerta
    expectDel([2]); expectEdit([1]); await fails(remove(r, d1), /edição não reconciliada/i)
    await fails(update(r, 1, requested), /edição não reconciliada/i); await fails(update(r, 2, req), /exclusão não reconciliada/i)
    await fails(remove(r, d2), /exclusão não reconciliada/i); times(put, 1); times(del, 1)
    act(() => r.current.reset()); expectDel([2]); expectEdit([1])
    await create(r, req); await update(r, 3, { nome: 'Lógico Atualizado', ordem: 2 }); await remove(r, d3)
    times(post, 1); times(put, 2); times(del, 2); expectDel([2]); expectEdit([1])
    cleanup(); resetStorage()
    seedEdit([[2, upd2]]); const del2 = seq(net())
    const first = renderHook(() => useMutations({ concursoId: 10, apiDelete: del2 })); await fails(remove(first.result, d1), NET); first.unmount()
    const get2 = seq(D, D, D, nf()); const post2 = seq(created); const put2 = seq(updated)
    const { result: r3, rerender } = renderHook(
      ({ concursoId }) => useMutations({ concursoId, apiGet: get2, apiPost: post2, apiPut: put2, apiDelete: del2 }),
      { initialProps: { concursoId: 20 } },
    )
    expect(r3.current.uncertainDeletions).toEqual([]); expect(r3.current.uncertainEdits).toEqual([])
    await ok(update(r3, 1, requested), updated); calls(put2, [['/api/concursos/20/disciplinas/1', requested]])
    await ok(create(r3, req), created); calls(post2, [['/api/concursos/20/disciplinas', req]]); expectDel([1]); expectEdit([2])
    rerender({ concursoId: 10 }); idle(r3)
    expect(r3.current.uncertainDeletions).toEqual([expect.objectContaining({ disciplineId: 1 })])
    await fails(update(r3, 2, req), /não reconciliada/i); times(put2, 1); await ok(recDel(r3, 1), deleted); expectDel([]); expectEdit([2]); times(del2, 1)
    // Módulos recarregados: só o sessionStorage sustenta.
    seedDel([1]); vi.resetModules()
    const { useContestDisciplineMutations: freshHook } = await import(
      '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineMutations'
    )
    const fresh = renderHook(() => freshHook({ concursoId: 10, apiGet: seq(nf()) })).result
    expect(fresh.current.uncertainDeletions).toEqual([expect.objectContaining({ disciplineId: 1 })])
    await ok(recDel(fresh, 1), deleted); expectDel([]); expectEdit([2])
  })
  it('persistência indisponível: indicadores, memória protegida, independentes', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError') })
    const put = seq(net()); const del = seq(net()); const post = seq(created)
    const get = seq(d1, D, D); const r = setup({ get, post, put, del })
    expect(r.current.isDeletePersistenceUnavailable).toBe(false); expect(r.current.isEditPersistenceUnavailable).toBe(false)
    await fails(update(r, 1, requested, d1.nome), NET) // edição incerta só em memória
    expect(r.current.uncertainEdits).toEqual([expect.objectContaining({ disciplineId: 1, requested })])
    expect(r.current.isEditPersistenceUnavailable).toBe(true); expect(r.current.isDeletePersistenceUnavailable).toBe(false)
    await fails(remove(r, d2), NET) // exclusão incerta só em memória
    expect(r.current.uncertainDeletions).toEqual([expect.objectContaining({ disciplineId: 2 })])
    expect(r.current.isDeletePersistenceUnavailable).toBe(true)
    // Proteção cruzada continua valendo para os registros em memória.
    await fails(update(r, 2, req), /exclusão não reconciliada/i)
    await fails(remove(r, d1), /edição não reconciliada/i); times(put, 1); times(del, 1)
    // Consulta da pendência continua disponível; latch não some.
    vi.restoreAllMocks(); await ok(recEdit(r, 1), different(d1)); expect(r.current.isEditPersistenceUnavailable).toBe(true)
    expect(r.current.uncertainEdits).toHaveLength(1)
    // Outra disciplina segue as regras normais no hook (o bloqueio
    // até reconhecer o aviso é do painel).
    await ok(create(r, req), created); times(post, 1)
    cleanup(); resetStorage()
    // Leitura falha: os dois indicadores nascem verdadeiros, sem
    // presumir coleção vazia confiável.
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError') })
    const r2 = setup({})
    expect(r2.current.isDeletePersistenceUnavailable).toBe(true); expect(r2.current.isEditPersistenceUnavailable).toBe(true)
    expect(r2.current.uncertainDeletions).toEqual([]); expect(r2.current.uncertainEdits).toEqual([]); idle(r2)
  })
})
