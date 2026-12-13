import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
const E = expect, SS = sessionStorage, byRole = (r, n) => screen.getByRole(r, n ? { name: n } : undefined)
const doc = (e) => E(e).toBeInTheDocument(), noDoc = (e) => E(e).not.toBeInTheDocument()
export const eq = (a, b) => E(a).toEqual(b), mo = (a, b) => E(a).toMatchObject(b),
  oc = (v) => expect.objectContaining(v), ok = (p, v) => E(p).resolves.toEqual(v),
  okm = (p, v) => E(p).resolves.toMatchObject(v), bad = (p, e) => E(p).rejects.toThrow(e),
  times = (f, n) => E(f).toHaveBeenCalledTimes(n), once = (f) => E(f).toHaveBeenCalledOnce(),
  never = (f) => E(f).not.toHaveBeenCalled(), called = (f, ...a) => E(f).toHaveBeenCalledWith(...a),
  net = () => new TypeError('Failed to fetch'), http = (s, m = 'Não encontrado.') => new HttpError(m, s),
  res = (v) => vi.fn().mockResolvedValue(v), rej = (e) => vi.fn().mockRejectedValue(e)
export const seq = (...vs) => { const f = vi.fn()
  vs.forEach((v) => (v instanceof Error ? f.mockRejectedValueOnce(v) : f.mockResolvedValueOnce(v))); return f }
export const deferred = () => { let resolve, reject
  return { promise: new Promise((r, j) => { resolve = r; reject = j }), resolve, reject } }
export const makeGet = ({ list, listKey, notFound }) => (over = {}) => vi.fn(async (path) => {
  const id = path.split('/').at(-1)
  const raw = id === listKey ? (over.list ?? list) : (over[id] ?? list.find((x) => x.id == id))
  if (raw instanceof Error) throw raw; if (!raw) throw notFound(); return raw })
function mountHook(useHook, api, props) {
  const r = renderHook((pr) => useHook({ ...pr, ...api }), { initialProps: props })
  return new Proxy(r, { get: (t, prop) => { if (prop in t) return t[prop]
    const v = r.result.current[prop]; if (typeof v !== 'function') return v
    return async (...a) => { let out, err
      await act(async () => { try { out = await v(...a) } catch (e) { err = e } })
      if (err) throw err; return out } } }) }
export const wrap = (name) => (m, ...a) => m[name](...a)
function mountList(useHook, get, props) {
  const v = renderHook((pr) => useHook({ ...pr, apiGet: get }), { initialProps: props })
  return { unmount: v.unmount, get state() { return v.result.current.state },
    retry: () => act(() => v.result.current.retry()), rerender: (n) => v.rerender(n) } }
function deferredCalls() { const calls = []
  return { calls, get: vi.fn((path, signal) => new Promise((resolve, reject) => calls.push({ path, signal, resolve, reject }))) } }
export const settle = (c, v) => act(async () => { if (v instanceof Error) c.reject(v); else c.resolve(v) })
export const until = (m, s) => waitFor(() => E(m.state.status).toBe(s))
export const storedRecords = (k) => JSON.parse(SS.getItem(k) ?? '[]'), seedRecords = (k, r) => SS.setItem(k, JSON.stringify(r))
export const storedIds = (k, f) => storedRecords(k).map((r) => r[f])
export function uncertainAdapter({ domain, idField, kinds: raw }) {
  const kinds = raw.map((k) => ({ ...k, operation: k.singular.toLowerCase(),
    key: `cadernoatlas:uncertain-${domain.toLowerCase()}-${k.plural.toLowerCase()}`,
    hook: `useContest${domain}Uncertain${k.plural}`, clearAllName: `clearAllUncertain${domain}${k.plural}` }))
  const seed = (k, v) => SS.setItem(k.key, typeof v === 'string' ? v : JSON.stringify(v)),
    fail = (m) => vi.spyOn(Storage.prototype, m).mockImplementation(() => { throw new Error('SecurityError') }),
    clearAll = (k) => act(() => k.mod[k.clearAllName]()),
    restart = () => { cleanup(); vi.restoreAllMocks(); kinds.forEach((k) => k.mod[k.clearAllName]()); SS.clear() }
  function mount(k, mod = k.mod) {
    const v = renderHook(() => mod[k.hook]()), cur = () => v.result.current
    return { get list() { return cur()[`uncertain${k.plural}`] }, get ids() { return this.list.map((r) => r[idField]) },
      get unavailable() { return cur().isPersistenceUnavailable }, get hasAny() { return cur()[`hasAny${k.singular}Uncertain`] },
      register: (...rs) => { let r; act(() => rs.forEach((x) => { r = cur()[`register${k.singular}Uncertain`](x) })); return r },
      clear: (...ids) => act(() => cur()[`clear${k.singular}Uncertain`](...ids)),
      is: (...ids) => cur()[`is${k.singular}Uncertain`](...ids) } }
  const corrupted = (k) => { restart(); seed(k, '{quebrado')
    const m = mount(k); eq([m.list, m.unavailable], [[], true]) }
  const removeFailure = (k) => { restart(); const e = mount(k); e.register(k.rec); fail('removeItem')
    clearAll(k); eq([e.list, e.unavailable], [[], true]); vi.restoreAllMocks()
    const f = mount(k); eq([f.list, f.unavailable], [[], true]) }
  const lateFailure = (k, assertLate) => { for (const t of ['is', 'duplicate']) {
    restart(); const g = mount(k), h = mount(k); g.register(k.rec); fail('getItem')
    if (t === 'is') act(() => eq(g.is(...k.isArgs), true)); else g.register(k.rec)
    assertLate(g, h, mount) } }
  beforeEach(restart); afterEach(restart)
  const withId = (k, id) => ({ ...k.rec, [idField]: id }),
    syncPersist = (k) => { const a = mount(k), b = mount(k); a.register(k.rec)
    eq([b.list, storedRecords(k.key)], [[oc({ ...k.rec, operation: k.operation })], b.list])
    b.register(k.rec); eq(a.ids, [1]); return { a, b } }
  // Latch: storage voltando grava, mas não relê nem apaga o aviso.
  const writeFailure = (k, { clearArgs, secondId, thirdId, assertFirst }) => {
    const a = mount(k), b = mount(k); fail('setItem'); a.register(k.rec)
    eq([a.ids, b.ids, a.unavailable, b.unavailable, SS.getItem(k.key)], [[1], [1], true, true, null])
    assertFirst(a); a.clear(...clearArgs); eq(b.list, [])
    a.register(k.rec, withId(k, secondId)); vi.restoreAllMocks(); eq(SS.getItem(k.key), null)
    a.register(withId(k, thirdId))
    eq([a.unavailable, b.unavailable, storedIds(k.key, idField)], [true, true, [1, secondId, thirdId]])
    seed(k, [{ ...withId(k, 9), operation: k.operation, timestamp: 1 }])
    const nova = mount(k); eq([nova.ids, nova.unavailable], [[1, secondId, thirdId], true])
    restart(); eq(mount(k).unavailable, false) }
  return { kinds, seed, fail, clearAll, restart, mount, corrupted, removeFailure, lateFailure, syncPersist, writeFailure } }
export const btn = (n) => byRole('button', n), btns = (n) => screen.getAllByRole('button', { name: n }),
  click = (el) => fireEvent.click(el), press = (n) => click(btn(n)),
  dlg = (n) => byRole('dialog', n), dlgClick = (n) => click(within(dlg()).getByRole('button', { name: n })),
  txt = (t) => doc(screen.getByText(t)), noTxt = (t) => noDoc(screen.queryByText(t)),
  dis = (...els) => els.forEach((e) => E(e).toBeDisabled()), en = (...els) => els.forEach((e) => E(e).toBeEnabled()),
  formOf = (n) => within(byRole('form', n)), noForm = (n) => noDoc(screen.queryByRole('form', { name: n }))
export const DEL_BANNER = 'Resultado da exclusão ainda não confirmado'
export const EDIT_BANNER = 'Resultado da edição ainda não confirmado', AVISO_PERSISTENCIA = 'Armazenamento da aba indisponível'
export const reconhecerAviso = () => { press('Entendi, continuar'); txt(AVISO_PERSISTENCIA) }, netFail = () => { throw net() }
export function mockFetchApi(handler) {
  const calls = []; vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url, method = init.method ?? 'GET'
    const body = init.body ? JSON.parse(init.body) : null; calls.push({ method, url, body })
    const result = handler(method, url, body); if (!result) throw new Error(`fetch inesperado: ${method} ${url}`)
    const [data, status = 200] = result
    return { ok: status >= 200 && status < 300, status, json: async () => data } }))
  return { calls, count: (m, url) => calls.filter((c) => c.method === m && (!url || c.url === url)).length } }
export const failStorage = (m = 'setItem') => vi.spyOn(Storage.prototype, m)
  .mockImplementation(() => { throw new Error('QuotaExceededError') })
export const expectSyncFailed = (m, mode) => mo(m.state, { status: 'sync-failed', mode })
export function reconciliationResults(field) {
  const withItem = (status) => (item) => ({ status, [field]: item })
  return { exists: withItem('exists'), different: withItem('different'), kept: withItem('kept'),
    updated: withItem('updated'), deleted: { status: 'deleted' }, missing: { status: 'missing' } } }
export function mutationSetup({ useHook, clearDeletions, clearEdits, get, props }) {
  const clearAll = () => { clearDeletions(); clearEdits(); SS.clear() }
  beforeEach(clearAll); afterEach(() => { cleanup(); vi.restoreAllMocks(); clearAll() })
  return { mount: (api = {}, next = props) => mountHook(useHook, { apiGet: get(), ...api }, next),
    again: () => { cleanup(); clearAll() } } }
export async function blockedDecisions(m, decisions, error) {
  const before = m.state; for (const d of decisions) await bad(d(), error); eq(m.state, before) }
export async function listCase({ useHook, path, response, props, status, error }) {
  const get = response instanceof Error ? rej(response) : res(response)
  const m = mountList(useHook, get, props); eq(m.state.status, 'loading')
  if (status === 'loading') { never(get); eq(m.state.data, null); return }
  await until(m, status); called(get, path, expect.any(AbortSignal)); mo(m.state, { status, data: null, error }) }
export async function listWithData(useHook, props, list) {
  const { get, calls } = deferredCalls(), m = mountList(useHook, get, props)
  await settle(calls[0], new Error('Falha de rede')); await until(m, 'error')
  mo(m.state, { data: null, error: 'Falha de rede' })
  m.retry(); await settle(calls[1], list); await until(m, 'success'); eq(m.state.data, list)
  m.retry(); mo(m.state, { status: 'loading', data: list }); return { m, calls } }
export function mutationsMock(methods, over = {}, result) {
  const m = { state: { status: 'idle' }, uncertainDeletions: [], deleteReconciliationResults: {},
    unverifiedDeletionIds: [], uncertainEdits: [], editReconciliationResults: {}, reset: vi.fn() }
  methods.forEach((n) => { m[n] = res(result) }); return { ...m, ...over } }
export function mountPanelComponent(Panel, props) {
  const onBack = vi.fn(), el = () => <Panel {...props} onBack={onBack} />, view = render(el())
  return { onBack, unmount: view.unmount, rerender: () => view.rerender(el()) } }
export function formTester(Form, defaults, submitName) {
  const renderForm = (over = {}) => { const props = { ...defaults, onSubmit: res(), onReconcile: res(), ...over }
    render(<Form {...props} />); return props }
  const submit = () => press(submitName)
  const run = async (props, setup, assert) => { const { onSubmit } = renderForm(props); setup?.(); submit()
    await assert(onSubmit); cleanup(); return onSubmit }
  const invalid = (props, setup, trecho) => run(props, setup, async (onSubmit) => {
    E(await screen.findByRole('alert')).toHaveTextContent(trecho); never(onSubmit) })
  const valid = (props, setup, esperado) => run(props, setup, (onSubmit) => waitFor(() => called(onSubmit, esperado)))
  return { renderForm, submit, invalid, valid } }
export const findTxt = (t) => screen.findByText(t), findBtn = (n) => screen.findByRole('button', { name: n }),
  noBtn = (n) => noDoc(screen.queryByRole('button', { name: n })), noDialog = () => noDoc(screen.queryByRole('dialog')),
  expectTexts = (t, n) => E(screen.getAllByText(t)).toHaveLength(n),
  expectCount = (count, method, n, url) => E(count(method, url)).toBe(n),
  waitAssert = (a) => waitFor(a), calledSoon = (f, ...a) => waitFor(() => called(f, ...a))
export function memoryApi({ path, data: initial, created, failMethods = [] }) {
  let data = [...initial]
  return mockFetchApi((method, url, body) => {
    if (failMethods.includes(method)) netFail()
    const item = data.find((x) => url === `${path}/${x.id}`)
    if (method === 'GET') return url === path ? [data] : item ? [item] : [{ message: 'Não encontrado.' }, 404]
    if (method === 'POST') { if (!data.some((x) => x.id === created.id)) data = [...data, created]; return [created, 201] }
    if (method === 'PUT') { const u = { ...item, ...body }; data = data.map((x) => (x.id === item.id ? u : x)); return [u] }
    if (method === 'DELETE') { data = data.filter((x) => x.id !== item.id); return [null, 204] } }) }
export const setField = (form, label, v) => fireEvent.change(form.getByLabelText(label), { target: { value: v } })
export async function deleteSyncFailed(mount, remove, item, pendingIds, MutationSyncError) {
  const del = res(undefined), m = mount({ apiGet: rej(new Error('lista')), apiDelete: del })
  await bad(remove(m, item), MutationSyncError); expectSyncFailed(m, 'delete'); once(del); eq(pendingIds(m), []) }
export function syncCreateApi({ path, initial, created, afterList, extra }) {
  let listCalls = 0
  return mockFetchApi((method, url, body) => {
    if (method === 'GET' && url === path) { listCalls += 1; if (listCalls === 3) netFail()
      return [listCalls >= 4 ? (afterList?.() ?? [...initial, created]) : initial] }
    if (method === 'POST') return [created, 201]
    return extra?.(method, url, body) }) }
export function panelMount(mocks, listKey, mutKey, mountPanel, listState, m) {
  const onRetry = vi.fn(); mocks[listKey].mockReturnValue({ state: listState, retry: onRetry })
  mocks[mutKey].mockReturnValue(m); const { onBack, rerender } = mountPanel()
  return { onRetry, onBack, m, swap: (next) => { mocks[mutKey].mockReturnValue(next); rerender() } } }
