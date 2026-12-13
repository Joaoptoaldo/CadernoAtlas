import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { MutationSyncError } from '../../../src/CadernoAtlas.Web/src/features/shared/mutationOutcome'
import { useCadernos } from '../../../src/CadernoAtlas.Web/src/features/study-notebooks/useCadernos'
import { useCadernoMutations } from '../../../src/CadernoAtlas.Web/src/features/study-notebooks/useCadernoMutations'
import { runHookAction as run, expectCalledOnce as once, expectNotCalled as never, hookState as st, gate, mockResolvedValue as ok, mockRejectedValue as bad } from '../helpers/ui.js'
const request = { titulo: 'Matemática', descricao: 'Funções' }
const caderno = { id: 1, ...request }
const outro = { id: 2, titulo: 'História', descricao: null }
const anterior = { ...caderno, titulo: 'Matemática antiga', descricao: null }
const R = (o) => renderHook(() => useCadernoMutations(o)).result
const create = (r, req = request) => run(() => r.current.createCaderno(req))
const update = (r) => run(() => r.current.updateCaderno(1, request))
const remove = (r) => run(() => r.current.deleteCaderno(caderno))
const reconcile = (r) => run(() => r.current.reconcile())
const http = (s, m = 'x') => new HttpError(m, s)
const net = () => new TypeError('x')
const eq = (a, b) => expect(a).toEqual(b)
const mo = (r, o) => expect(st(r)).toMatchObject(o)
const val = async (p, v) => eq(await p, { value: v })
const err = async (p, re) => expect((await p).error.message).toMatch(re)
const seq = (...vs) => { const m = vi.fn(); vs.forEach((v) => m.mockImplementationOnce(() => v instanceof Error ? Promise.reject(v) : Promise.resolve(v))); return m }
const cw = (m, ...a) => expect(m).toHaveBeenCalledWith(...a)
const times = (m, n) => expect(m).toHaveBeenCalledTimes(n)
const invalidated = (r, mock) => { mo(r, { status: 'uncertain' })
  expect(st(r).possibleMatch ?? st(r).current).toBeUndefined(); once(mock) }
it('lista: só ao ativar; retry, erro preserva dados', async () => {
  const apiGet = seq([caderno], new Error('Falha ao atualizar'))
  const { result: r, rerender } = renderHook(({ a }) => useCadernos({ active: a, apiGet }), { initialProps: { a: false } })
  never(apiGet); rerender({ a: true })
  await waitFor(() => mo(r, { status: 'success', data: [caderno] }))
  act(() => r.current.retry())
  await waitFor(() => mo(r, { status: 'error', data: [caderno] }))
})
it('cadastro: base, POST normalizado; falha da base sem POST', async () => {
  const apiGet = seq([outro], [outro, caderno])
  const apiPost = ok(caderno); const r = R({ apiGet, apiPost })
  await val(create(r, { titulo: '  Matemática ', descricao: '  Funções ' }), caderno)
  cw(apiPost, '/api/cadernos', request); times(apiGet, 2)
  const blocked = vi.fn(); const falha = R({ apiGet: bad(new Error('Falha ao consultar')), apiPost: blocked })
  await err(create(falha), /Falha ao consultar/); never(blocked); mo(falha, { status: 'error' })
})
it.each([['único', [caderno]], ['nenhum', []], ['vários', [caderno, { ...caderno, id: 3 }]]])(
  'POST incerto (%s): sem escolha/repetição; aceite/encerramento explícitos', async (_l, found) => {
    const apiGet = seq([outro], found, found)
    const apiPost = bad(net()); const apiPut = vi.fn(); const apiDelete = vi.fn()
    const r = R({ apiGet, apiPost, apiPut, apiDelete })
    await create(r); mo(r, { status: 'uncertain', mode: 'create' })
    await err(update(r), /reconcilie/i); await err(remove(r), /reconcilie/i); never(apiPut); never(apiDelete)
    await val(reconcile(r), false)
    eq(st(r).possibleMatch ?? null, found.length === 1 ? caderno : null)
    once(apiPost)
    if (found.length === 1) {
      await val(run(() => r.current.acceptPossibleMatch()), true); mo(r, { status: 'reconciled', caderno }); return
    }
    let stopped; act(() => { stopped = r.current.stopTrackingUncertainMutation() })
    expect(stopped).toBe(true); eq(st(r), { status: 'idle' }); once(apiPost)
  })
it('invalidação: falha na reconciliação; candidato sumiu no aceite', async () => {
  const apiGet = seq([], [caderno], new Error('consulta fora'))
  const apiPost = bad(http(503)); const r = R({ apiGet, apiPost })
  await create(r); await reconcile(r); eq(st(r).possibleMatch, caderno)
  await err(reconcile(r), /consulta fora/); expect(st(r).reconciliationError).toBe('consulta fora')
  invalidated(r, apiPost); await val(run(() => r.current.acceptPossibleMatch()), false); once(apiPost)
  const get2 = seq([], [caderno], [])
  const post2 = bad(net()); const r2 = R({ apiGet: get2, apiPost: post2 })
  await create(r2); await reconcile(r2); eq(st(r2).possibleMatch, caderno)
  await val(run(() => r2.current.acceptPossibleMatch()), false)
  expect(st(r2).message).toMatch(/não está mais na lista/); invalidated(r2, post2)
})
it('edição: PUT confirmado atualiza lista; 404/400 terminais distintos', async () => {
  const apiGet = ok([caderno]); const apiPut = ok(caderno); const r = R({ apiGet, apiPut })
  await val(update(r), caderno)
  cw(apiPut, '/api/cadernos/1', request); once(apiGet)
  for (const [s, state] of [[404, { status: 'not-found' }],
    [400, { status: 'error', mode: 'edit', message: 'título inválido' }]]) {
    const x = R({ apiPut: bad(http(s, s === 404 ? 'não encontrado' : 'título inválido')) })
    await update(x); mo(x, state)
  }
})
async function uncertainEdit(putAfter) {
  const apiPut = vi.fn().mockRejectedValueOnce(net())
  if (putAfter) apiPut.mockImplementation(putAfter)
  const apiGet = vi.fn(); const r = R({ apiGet, apiPut })
  await update(r); mo(r, { status: 'uncertain', mode: 'edit', requested: request })
  return [r, apiGet, apiPut]
}
it('edição incerta igual sem PUT; 404 na consulta = não encontrado', async () => {
  const [r, get, put] = await uncertainEdit()
  get.mockImplementation(seq(caderno, [caderno]))
  await val(reconcile(r), true); once(put); mo(r, { status: 'success', mode: 'edit' })
  const [r2, get2, put2] = await uncertainEdit()
  get2.mockImplementation(seq(http(404))); await val(reconcile(r2), true)
  mo(r2, { status: 'not-found' }); once(put2)
})
it('diferentes: decisão exige consulta/nova consulta; manter sem PUT', async () => {
  const [r, apiGet, apiPut] = await uncertainEdit()
  const keep = () => run(() => r.current.keepCurrentAfterUncertainEdit())
  await err(keep(), /consulte/i); never(apiGet); once(apiPut)
  apiGet.mockImplementation(seq(anterior)); await val(reconcile(r), false); eq(st(r).current, anterior)
  apiGet.mockImplementation(seq(anterior, [anterior]))
  await val(keep(), true); times(apiGet, 3); once(apiPut)
  mo(r, { status: 'reconciled', caderno: anterior })
})
it('reaplicar: nova consulta, ≤1 PUT original; já iguais não envia PUT', async () => {
  const [r, apiGet, apiPut] = await uncertainEdit(async () => caderno)
  apiGet.mockImplementation(seq(anterior, anterior, [caderno]))
  await reconcile(r); await val(run(() => r.current.reapplyAfterUncertainEdit()), true)
  times(apiPut, 2); expect(apiPut).toHaveBeenLastCalledWith('/api/cadernos/1', request)
  const [r2, get2, put2] = await uncertainEdit()
  get2.mockImplementation(seq(anterior, caderno, [caderno]))
  await reconcile(r2); await val(run(() => r2.current.reapplyAfterUncertainEdit()), true); once(put2)
})
it('falha na decisão invalida consulta e exige nova; PUT falho preserva', async () => {
  const [r, apiGet, apiPut] = await uncertainEdit(async () => { throw net() })
  apiGet.mockImplementation(seq(anterior, new Error('consulta fora'))); await reconcile(r)
  await val(run(() => r.current.reapplyAfterUncertainEdit()), false); invalidated(r, apiPut)
  expect(st(r).reconciliationError).toMatch(/consulte.*novamente/i)
  const calls = apiGet.mock.calls.length
  await err(run(() => r.current.reapplyAfterUncertainEdit()), /consulte/i)
  times(apiGet, calls); once(apiPut)
  apiGet.mockImplementation(seq(anterior, anterior)); await reconcile(r)
  await val(run(() => r.current.reapplyAfterUncertainEdit()), false)
  times(apiPut, 2); expect(st(r).current).toBeUndefined(); mo(r, { status: 'uncertain', mode: 'edit' })
})
it('DELETE/404 resolvem; lista falha pós-POST/DELETE = MutationSyncError', async () => {
  const apiDelete = ok(undefined); const r = R({ apiGet: ok([]), apiDelete })
  await val(remove(r), undefined); cw(apiDelete, '/api/cadernos/1')
  mo(r, { status: 'deleted', cadernoId: 1 })
  const ja = R({ apiGet: ok([]), apiDelete: bad(http(404)) })
  await val(remove(ja), undefined); mo(ja, { status: 'deleted' })
  const syncDel = ok(undefined); const sd = R({ apiGet: bad(new Error('lista fora')), apiDelete: syncDel })
  expect((await remove(sd)).error).toBeInstanceOf(MutationSyncError); once(syncDel)
  mo(sd, { status: 'sync-failed', mode: 'delete' })
  const getPost = seq([], new Error('lista fora'))
  const apiPost = ok(caderno); const sp = R({ apiGet: getPost, apiPost })
  expect((await create(sp)).error).toBeInstanceOf(MutationSyncError); once(apiPost)
  mo(sp, { status: 'sync-failed', mode: 'create' })
})
async function uncertainDelete(deleteAfter) {
  const apiDelete = vi.fn().mockRejectedValueOnce(http(503))
  if (deleteAfter) apiDelete.mockImplementation(deleteAfter)
  const apiGet = vi.fn(); const r = R({ apiGet, apiDelete })
  await remove(r); mo(r, { status: 'uncertain', mode: 'delete', titulo: 'Matemática' })
  return [r, apiGet, apiDelete]
}
it('exclusão incerta: GET 404 confirma; 200+manter reconsulta', async () => {
  const [a, getA, delA] = await uncertainDelete()
  getA.mockImplementation(seq(http(404), []))
  await val(reconcile(a), true); mo(a, { status: 'deleted' }); once(delA)
  const [r, apiGet, apiDelete] = await uncertainDelete()
  await err(run(() => r.current.keepAfterUncertainDelete()), /consulte/i)
  apiGet.mockImplementation(seq(caderno)); await val(reconcile(r), false); eq(st(r).current, caderno)
  apiGet.mockImplementation(seq(caderno, [caderno]))
  await val(run(() => r.current.keepAfterUncertainDelete()), true); once(apiDelete)
  mo(r, { status: 'reconciled', caderno })
})
it('excluir de novo: reconsulta, 1 DELETE; 404 reconfirma sem DELETE; falha preserva', async () => {
  const [r, apiGet, apiDelete] = await uncertainDelete(async () => undefined)
  apiGet.mockImplementation(seq(caderno, caderno, []))
  await reconcile(r); await val(run(() => r.current.deleteAgainAfterUncertain()), true)
  times(apiDelete, 2); mo(r, { status: 'deleted' })
  const [s, getS, delS] = await uncertainDelete()
  getS.mockImplementation(seq(caderno, http(404), []))
  await reconcile(s); await val(run(() => s.current.deleteAgainAfterUncertain()), true); once(delS)
  const [f, getF, delF] = await uncertainDelete(async () => { throw net() })
  getF.mockImplementation(seq(caderno, caderno)); await reconcile(f)
  await val(run(() => f.current.deleteAgainAfterUncertain()), false)
  times(delF, 2); mo(f, { status: 'uncertain', mode: 'delete' })
  expect(st(f).current).toBeUndefined()
  await err(run(() => f.current.keepAfterUncertainDelete()), /consulte/i)
})
it('concorrência: em andamento bloqueia mutações/reconciliação', async () => {
  const [promise, resolve] = gate(); const apiPost = vi.fn(() => promise)
  const apiGet = seq([], [caderno])
  const r = R({ apiGet, apiPost, apiPut: vi.fn(), apiDelete: vi.fn() })
  let first
  await act(async () => { first = r.current.createCaderno(request); await waitFor(() => once(apiPost)) })
  await err(create(r), /em andamento/i); await err(reconcile(r), /antes de reconciliar/i); once(apiPost)
  await act(async () => { resolve(caderno); await first }); mo(r, { status: 'success' })
})
