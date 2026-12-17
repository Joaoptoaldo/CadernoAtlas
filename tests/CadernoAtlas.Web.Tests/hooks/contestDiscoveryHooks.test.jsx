import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { apiGet as clientGet, apiPost as clientPost, apiPut, HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useContestDiscoveries } from '../../../src/CadernoAtlas.Web/src/features/contest-discovery/useContestDiscoveries'
import { useContestImport } from '../../../src/CadernoAtlas.Web/src/features/contest-discovery/useContestImport'
import { useImportedContestOrigins } from '../../../src/CadernoAtlas.Web/src/features/contest-discovery/useImportedContestOrigins'
import { runHookAction as run, expectCalledOnce as once, expectNotCalled as never, hookState as st, gate, contestPayload as cp, mockResolvedValue as ok, mockRejectedValue as bad } from '../helpers/ui.js'
const waitStatus = (r, s) => waitFor(() => expect(st(r).status).toBe(s))
const eq = (a, b) => expect(a).toEqual(b)
const val = async (p, v) => eq(await p, { value: v })
const http = (s, m = 'x') => new HttpError(m, s)
const mo = (r, o) => expect(st(r)).toMatchObject(o)
const isStatus = (r, s) => expect(st(r).status).toBe(s)
const seq = (...vs) => { const m = vi.fn(); vs.forEach((v) => m.mockImplementationOnce(() => v instanceof Error ? Promise.reject(v) : Promise.resolve(v))); return m }
const cw = (m, ...a) => expect(m).toHaveBeenCalledWith(...a)
const times = (m, n) => expect(m).toHaveBeenCalledTimes(n)
afterEach(() => vi.unstubAllGlobals())
it('apiClient: Accept/signal, validação, fallback sem JSON', async () => {
  const resp = (body, status = 200) => ({ ok: status < 300, status, json: ok(body) })
  const fetchMock = seq(resp([{ id: 1 }]), resp({ errors: { Titulo: ['O título é obrigatório.'] } }, 400))
  vi.stubGlobal('fetch', fetchMock)
  const { signal } = new AbortController()
  await clientGet('/api/teste', signal)
  cw(fetchMock, '/api/teste', { method: 'GET', headers: { Accept: 'application/json' }, credentials: 'same-origin', signal })
  await expect(clientPost('/api/teste', { titulo: '' })).rejects
    .toMatchObject({ name: 'HttpError', status: 400, message: 'O título é obrigatório.' })
  expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'POST', body: JSON.stringify({ titulo: '' }) })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503, json: bad(new Error('x')) }))
  eq(await apiPut('/api/teste/1', {}).catch((e) => e),
    expect.objectContaining({ status: 503, message: 'A API respondeu com o status 503.' }))
})

const empty = { pagina: 1, tamanhoPagina: 20, totalFiltrado: 0, totalPaginas: 0, concursos: [] }
const twoPages = { ...empty, totalFiltrado: 21, totalPaginas: 2 }
const renderDisc = (apiGet) => renderHook(() => useContestDiscoveries({ active: true, apiGet })).result
const lastQ = (apiGet, q) => waitFor(() => expect(apiGet)
  .toHaveBeenLastCalledWith(`/api/concursos/descobertas?${q}`, expect.any(AbortSignal)))
it('descobertas: filtros normalizam, página 1', async () => {
  const apiGet = ok(twoPages); const r = renderDisc(apiGet)
  await lastQ(apiGet, 'pagina=1&tamanhoPagina=20'); await waitStatus(r, 'success')
  act(() => r.current.goToPage(2)); await lastQ(apiGet, 'pagina=2&tamanhoPagina=20')
  act(() => { r.current.updateFilter('termo', ' IBGE '); r.current.updateFilter('uf', ' rs ')
    r.current.updateFilter('banca', 'Cesgranrio'); r.current.updateFilter('escolaridade', 'superior') })
  act(() => r.current.search())
  await lastQ(apiGet, 'termo=IBGE&uf=RS&banca=Cesgranrio&escolaridade=superior&pagina=1&tamanhoPagina=20')
})

it.each([['503', http(503, 'Fonte indisponível'), 'unavailable'],
  ['500', http(500, 'Erro interno'), 'error'], ['rede', new Error('Falha de rede'), 'error']])(
  'descobertas %s com retry', async (_l, error, status) => {
    const apiGet = seq(error, empty)
    const r = renderDisc(apiGet); await waitStatus(r, status)
    if (status === 'error') expect(st(r).error).toBe(error.message)
    act(() => r.current.retry()); await waitStatus(r, 'success')
  })
it('descobertas: ignora obsoleta (aborta anterior)', async () => {
  const resolvers = []; const signals = []
  const apiGet = vi.fn((_p, signal) => { signals.push(signal); return new Promise((res) => resolvers.push(res)) })
  const r = renderDisc(apiGet)
  act(() => { r.current.updateFilter('termo', 'IBGE'); r.current.search() })
  await waitFor(() => times(apiGet, 2)); expect(signals[0].aborted).toBe(true)
  await act(async () => resolvers[1](twoPages))
  await act(async () => resolvers[0]({ ...empty, totalFiltrado: 99 }))
  expect(st(r).data.totalFiltrado).toBe(21)
})

const request = cp({ orgao: 'Prefeitura' })
const imported = { id: 42, ...request, origensExternas: [{ codigoFonte: 'vagalix', identificadorExterno: 'pref-2027' }] }
const existing = { ...imported, id: 17 }
const renderImport = (apiPost, apiGet = vi.fn()) => renderHook(() => useContestImport({ apiGet, apiPost })).result
const start = (r) => run(() => r.current.importContest('pref-2027', request))
const reconcile = (r) => run(() => r.current.reconcile())
const dismiss = (r, id = 'pref-2027') => act(() => r.current.dismissRecoverableState(id))
async function importScenario(postError, getSequence) {
  const apiPost = bad(postError); const apiGet = seq(...getSequence)
  const r = renderImport(apiPost, apiGet)
  return [r, apiPost, apiGet, await start(r)]
}
it('importa uma vez, payload exato, trava simultânea', async () => {
  const [promise, resolve] = gate(); const apiPost = vi.fn(() => promise)
  const r = renderImport(apiPost)
  let first; act(() => { first = r.current.importContest('pref-2027', request) })
  expect((await start(r)).error.message).toContain('Já existe uma importação'); once(apiPost)
  expect(apiPost).toHaveBeenCalledWith('/api/concursos/descobertas/pref-2027/importar', request)
  const outcome = first.then((value) => ({ value }), (error) => ({ error }))
  await act(async () => { resolve(imported); await outcome })
  eq(st(r), { status: 'success', concurso: imported })
})

it.each([[400, 'validation-error'], [404, 'not-found'], [503, 'error']])(
  'importação %i conhecido: sem reconciliar, dispensa localizada, 503 repete', async (status, expected) => {
    const apiPost = seq(http(status, 'Falha conhecida'), imported)
    const apiGet = vi.fn(); const r = renderImport(apiPost, apiGet)
    await start(r); isStatus(r, expected); never(apiGet)
    dismiss(r, 'outro'); isStatus(r, expected)
    dismiss(r); eq(st(r), { status: 'idle' })
    if (status === 503) await val(start(r), imported)
    times(apiPost, status === 503 ? 2 : 1); never(apiGet)
  })

it.each([['rede', new TypeError('Falha')], ['408', http(408, 'Timeout')],
  ['429', http(429, 'Muitas')], ['500', http(500, 'Interno')]])(
  'importação %s incerta: reconcilia sem repetir, bloqueia POST/dispensa', async (_l, error) => {
    const [r, apiPost, apiGet, outcome] = await importScenario(error, [[]])
    expect(outcome.error).toBe(error); isStatus(r, 'uncertain')
    dismiss(r); isStatus(r, 'uncertain')
    expect((await start(r)).error.message).toContain('Reconcilie a importação pendente')
    once(apiPost); once(apiGet)
  })
it('409: sem correspondência, GET falho e localizado direto', async () => {
  const conflict = () => http(409, 'Já importado')
  const [getPromise, resolveGet] = gate()
  const apiPost = bad(conflict())
  const apiGet = vi.fn().mockImplementationOnce(() => getPromise).mockResolvedValueOnce([existing])
  const r = renderImport(apiPost, apiGet)
  let promise; act(() => { promise = r.current.importContest('pref-2027', request) })
  const outcome = promise.then((value) => ({ value }), (error) => ({ error }))
  await waitFor(() => once(apiGet))
  isStatus(r, 'conflict'); expect(r.current.isReconciling).toBe(true)
  await act(async () => { resolveGet([]); await outcome })
  mo(r, { status: 'uncertain', reconciliationSource: 'conflict' })
  await val(reconcile(r), existing); isStatus(r, 'already-imported'); once(apiPost)
  const [r2, post2, , out2] = await importScenario(conflict(), [new TypeError('Falha no GET'), [existing]])
  expect(out2.error.message).toBe('Já importado')
  mo(r2, { status: 'conflict', reconciliationError: 'Falha no GET' })
  await val(reconcile(r2), existing); eq(st(r2), { status: 'already-imported', concurso: existing }); once(post2)
  const [r3, post3, get3, out3] = await importScenario(conflict(), [[existing]])
  eq(out3, { value: existing }); cw(get3, '/api/concursos')
  eq(st(r3), { status: 'already-imported', concurso: existing }); once(post3)
})
it('rede no POST: GET falho/vazio preserva incerto, localiza', async () => {
  const [r, apiPost] = await importScenario(new TypeError('Falha no POST'),
    [new TypeError('Falha no GET'), [], [imported]])
  mo(r, { status: 'uncertain', reconciliationError: 'Falha no GET' })
  await reconcile(r); isStatus(r, 'uncertain')
  await val(reconcile(r), imported); eq(st(r), { status: 'reconciled', concurso: imported }); once(apiPost)
})
it('origens: ativa, retry, só Vagalix, desativar aborta/descarta', async () => {
  let signal; const [pendingPromise, resolvePending] = gate()
  const apiGet = seq(new Error('Falha de rede'), [])
    .mockImplementationOnce((_p, s) => { signal = s; return pendingPromise })
  const { result: r, rerender } = renderHook(({ a }) => useImportedContestOrigins({ active: a, apiGet }),
    { initialProps: { a: false } })
  const ids = () => r.current.importedIdentifiers
  never(apiGet); rerender({ a: true })
  await waitFor(() => mo(r, { status: 'error', error: 'Falha de rede' }))
  act(() => r.current.retry()); await waitStatus(r, 'success')
  act(() => r.current.registerImported({ id: 42, origensExternas: [{ codigoFonte: 'outra' }] }))
  eq(st(r).concursos, [])
  act(() => r.current.registerImported(imported)); expect(ids().has('pref-2027')).toBe(true)
  rerender({ a: false }); expect(ids().size).toBe(0)
  rerender({ a: true }); await waitFor(() => times(apiGet, 3))
  rerender({ a: false }); expect(signal.aborted).toBe(true)
  await act(async () => resolvePending([imported])); expect(ids().size).toBe(0)
})
