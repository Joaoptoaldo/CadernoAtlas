import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useContestManagement } from '../../../src/CadernoAtlas.Web/src/features/contest-management/useContestManagement'
import { useContestManagementMutations } from '../../../src/CadernoAtlas.Web/src/features/contest-management/useContestManagementMutations'
import { runHookAction as run, expectCalledOnce as once, expectNotCalled as never, hookState as st, gate, contestPayload as cp, mockResolvedValue as ok, mockRejectedValue as bad } from '../helpers/ui.js'
const request = cp({ banca: 'B', numeroEdital: '01', dataPublicacao: '2026-12-01' })
const manual = { id: 10, ...request, origensExternas: [] }
const imported = { id: 20, ...request, origensExternas: [{ codigoFonte: 'vagalix' }] }
const R = (o) => renderHook(() => useContestManagementMutations(o)).result
const create = (r) => run(() => r.current.createContest(request))
const update = (r) => run(() => r.current.updateContest(20, request))
const del = (r, c = manual) => run(() => r.current.deleteContest(c))
const reconcile = (r) => run(() => r.current.reconcile())
const http = (s, m = 'Não encontrado.') => new HttpError(m, s)
const net = () => new TypeError('x')
const eq = (a, b) => expect(a).toEqual(b)
const mo = (r, o) => expect(st(r)).toMatchObject(o)
const val = async (p, v) => eq(await p, { value: v })
const blocked = async (p) => expect((await p).error.message).toMatch(/reconcilie/i)
const seq = (...vs) => { const m = vi.fn(); vs.forEach((v) => m.mockImplementationOnce(() => v instanceof Error ? Promise.reject(v) : Promise.resolve(v))); return m }
const cw = (m, ...a) => expect(m).toHaveBeenCalledWith(...a)
const times = (m, n) => expect(m).toHaveBeenCalledTimes(n)
const stop = (r) => { let s; act(() => { s = r.current.stopTrackingUncertainMutation() }); return s }
async function uncertainCreate(found) {
  const apiGet = seq([], found, found)
  const apiPost = bad(net()); const r = R({ apiGet, apiPost })
  await create(r); return [r, apiGet, apiPost]
}
async function uncertainDelete(apiGet, apiDelete) {
  const r = R({ apiGet, apiDelete }); await del(r)
  mo(r, { status: 'uncertain', mode: 'delete', contestId: 10 }); return r
}
it('lista: só ao ativar; retry, erro preserva dados', async () => {
  const concursos = [{ id: 1 }, { id: 2 }]
  const apiGet = seq(new Error('Falha de rede'), concursos, new Error('Falha ao atualizar'))
  const { result: r, rerender } = renderHook(({ a }) => useContestManagement({ active: a, apiGet }),
    { initialProps: { a: false } })
  never(apiGet); rerender({ a: true })
  await waitFor(() => mo(r, { status: 'error' }))
  act(() => r.current.retry()); await waitFor(() => mo(r, { status: 'success' }))
  act(() => r.current.retry()); await waitFor(() => mo(r, { status: 'error', data: concursos }))
})
it('cadastro: consulta antes, falha sem POST, duplicidade bloqueada', async () => {
  const apiPost = ok(manual); const r = R({ apiGet: ok([]), apiPost })
  await val(create(r), manual); cw(apiPost, '/api/concursos', request)
  const blockedPost = vi.fn()
  const falha = R({ apiGet: bad(new Error('Falha ao consultar')), apiPost: blockedPost })
  expect((await create(falha)).error).toBeTruthy(); never(blockedPost)
  const [promise, resolve] = gate(); const pendingPost = vi.fn(() => promise)
  const pending = R({ apiGet: ok([]), apiPost: pendingPost })
  let first
  await act(async () => { first = pending.current.createContest(request); await waitFor(() => once(pendingPost)) })
  expect((await create(pending)).error.message).toMatch(/em andamento/i); once(pendingPost)
  await act(async () => { resolve(manual); await first })
})
it.each([['único', [manual]], ['nenhum', []], ['vários', [manual, { ...manual, id: 11 }]]])(
  'cadastro incerto (%s): só único, aceite explícito, sem repetir POST', async (_l, found) => {
    const [r, apiGet, apiPost] = await uncertainCreate(found)
    await val(reconcile(r), null)
    eq(st(r).possibleMatch ?? null, found.length === 1 ? manual : null)
      await blocked(create(r)); once(apiPost)
    if (found.length === 1) {
      act(() => r.current.acceptPossibleMatch()); mo(r, { status: 'reconciled', contest: manual }); return
    }
    expect(stop(r)).toBe(true); once(apiPost)
    apiPost.mockResolvedValueOnce(manual); await val(create(r), manual)
  })
it('edição: PUT sem origens, gate, incerta/divergente, encerrar, 404', async () => {
  const [promise, resolve] = gate(); const getEdicao = vi.fn(); const apiPut = vi.fn(() => promise)
  const r = R({ apiGet: getEdicao, apiPut })
  let updatePromise
  await act(async () => { updatePromise = r.current.updateContest(20, request); await waitFor(() => once(apiPut)) })
  expect((await reconcile(r)).error.message).toMatch(/antes de reconciliar/); never(getEdicao)
  await act(async () => { resolve(imported); await updatePromise })
  eq(apiPut.mock.calls[0], ['/api/concursos/20', request])
  const putIncerto = bad(net()); const apiGet = ok(imported)
  const uncertain = R({ apiGet, apiPut: putIncerto })
  await update(uncertain); await val(reconcile(uncertain), imported)
  cw(apiGet, '/api/concursos/20'); once(putIncerto)
  const semRegistro = R({ apiPut: bad(http(404)) })
  await update(semRegistro); mo(semRegistro, { status: 'not-found' })
  const getDiv = ok({ ...imported, nome: 'Nome anterior' })
  const putDiv = seq(net(), imported)
  const divergente = R({ apiGet: getDiv, apiPut: putDiv })
  await update(divergente); await reconcile(divergente); await blocked(update(divergente)); once(putDiv)
  expect(stop(divergente)).toBe(true); once(putDiv)
  await val(update(divergente), imported)
})
it('exclusão/404 resolvem; 400 conhecido sem pendência', async () => {
  const apiGet = ok([]); const apiDelete = ok(undefined); const r = R({ apiGet, apiDelete })
  expect((await del(r)).error).toBeUndefined()
  cw(apiDelete, '/api/concursos/10'); once(apiDelete); cw(apiGet, '/api/concursos'); mo(r, { status: 'deleted', contestId: 10 })
  const delete404 = bad(http(404))
  const semRegistro = R({ apiGet: ok([]), apiDelete: delete404 })
  expect((await del(semRegistro)).error).toBeUndefined(); once(delete404)
  mo(semRegistro, { status: 'deleted', contestId: 10 })
  const delete400 = seq(http(400, 'Inválido.'), undefined)
  const conhecido = R({ apiGet: ok([]), apiDelete: delete400 })
  expect((await del(conhecido)).error.status).toBe(400); mo(conhecido, { status: 'error', mode: 'delete' })
  expect((await del(conhecido)).error).toBeUndefined(); times(delete400, 2)
})
it.each([['rede', net()], ['408', http(408)], ['429', http(429)], ['503', http(503)]])(
  'exclusão incerta (%s): não repete, bloqueia mutações, GET 404 reconcilia', async (_l, failure) => {
    const apiDelete = bad(failure)
    const apiGet = seq(http(404), [])
    const r = await uncertainDelete(apiGet, apiDelete)
    await blocked(del(r)); await blocked(create(r)); await blocked(update(r)); once(apiDelete)
    await val(reconcile(r), null); cw(apiGet, '/api/concursos/10')
    once(apiDelete); mo(r, { status: 'deleted', contestId: 10 })
  })
it('reconciliação 200: manter/excluir de novo reconsultam', async () => {
  const apiDelete = seq(net()); const apiGet = ok(manual)
  const manter = await uncertainDelete(apiGet, apiDelete)
  await reconcile(manter); eq(st(manter).current, manual)
  const gets = apiGet.mock.calls.length
  await val(run(() => manter.current.keepAfterUncertainDelete()), true)
  expect(apiGet.mock.calls.length).toBe(gets + 1); once(apiDelete)
  mo(manter, { status: 'reconciled', contest: manual })
  const deleteAgain = seq(net(), undefined)
  const getAgain = seq(manual, manual, [])
  const excluir = await uncertainDelete(getAgain, deleteAgain)
  await reconcile(excluir); await val(run(() => excluir.current.deleteAgainAfterUncertain()), true)
  eq(getAgain.mock.calls.map(([p]) => p), ['/api/concursos/10', '/api/concursos/10', '/api/concursos'])
  times(deleteAgain, 2); mo(excluir, { status: 'deleted', contestId: 10 })
})
it('reconfirmação 404 sem DELETE; falhas invalidam e exigem consulta', async () => {
  const apiDelete = seq(net())
  const apiGet = seq(manual, http(404), [])
  const r = await uncertainDelete(apiGet, apiDelete)
  await reconcile(r); await val(run(() => r.current.deleteAgainAfterUncertain()), true)
  once(apiDelete); mo(r, { status: 'deleted', contestId: 10 })
  const deleteFalha = seq(net(), http(503))
  const getFalha = seq(manual, manual, manual)
  const falha = await uncertainDelete(getFalha, deleteFalha)
  await reconcile(falha); await val(run(() => falha.current.deleteAgainAfterUncertain()), false)
  times(deleteFalha, 2); mo(falha, { status: 'uncertain', mode: 'delete' })
  expect(st(falha).current).toBeUndefined()
  expect((await run(() => falha.current.keepAfterUncertainDelete())).error.message).toMatch(/consulte/i)
  await reconcile(falha); eq(st(falha).current, manual)
  const getConsulta = seq(manual, new TypeError('sem rede'))
  const consulta = await uncertainDelete(getConsulta, bad(net()))
  await reconcile(consulta); eq(st(consulta).current, manual)
  expect((await reconcile(consulta)).error).toBeTruthy()
  expect(st(consulta).current).toBeUndefined(); expect(st(consulta).reconciliationError).toBeTruthy()
})
it('MutationSyncError pós-exclusão/reconciliação, sem repetir DELETE', async () => {
  const apiDelete = ok(undefined)
  const apiGet = seq(new Error('Falha ao atualizar'), [])
  const r = R({ apiGet, apiDelete, apiPost: ok(manual) })
  expect((await del(r)).error.name).toBe('MutationSyncError'); once(apiDelete)
  mo(r, { status: 'sync-failed', mode: 'delete', contestId: 10 }); await val(create(r), manual)
  const getSync = seq(http(404), new Error('Falha ao atualizar'))
  const sync = await uncertainDelete(getSync, bad(net()))
  expect((await reconcile(sync)).error.name).toBe('MutationSyncError')
  mo(sync, { status: 'sync-failed', mode: 'delete', contestId: 10 })
})
it('incerta não encerra sem decisão; manter+404 resolve', async () => {
  const apiDelete = seq(net())
  const apiGet = seq(manual, http(404), [])
  const r = await uncertainDelete(apiGet, apiDelete)
  expect(stop(r)).toBe(false); mo(r, { status: 'uncertain', mode: 'delete' })
  await reconcile(r); await val(run(() => r.current.keepAfterUncertainDelete()), true)
  once(apiDelete); mo(r, { status: 'deleted', contestId: 10 })
})
