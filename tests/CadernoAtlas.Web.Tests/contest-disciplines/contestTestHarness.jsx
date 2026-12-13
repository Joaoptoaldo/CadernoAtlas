import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'

// Harness comum disciplinas × tópicos: só a mecânica repetida.
export const eq = (a, b) => expect(a).toEqual(b); export const mo = (a, b) => expect(a).toMatchObject(b)
export const oc = (v) => expect.objectContaining(v); export const ok = (pr, v) => expect(pr).resolves.toEqual(v)
export const okm = (pr, v) => expect(pr).resolves.toMatchObject(v)
export const bad = (pr, e) => expect(pr).rejects.toThrow(e)
export const times = (fn, n) => expect(fn).toHaveBeenCalledTimes(n)
export const once = (fn) => expect(fn).toHaveBeenCalledOnce()
export const never = (fn) => expect(fn).not.toHaveBeenCalled()
export const called = (fn, ...a) => expect(fn).toHaveBeenCalledWith(...a)
export const net = () => new TypeError('Failed to fetch')
export const http = (s, m = 'Não encontrado.') => new HttpError(m, s)
export const res = (v) => vi.fn().mockResolvedValue(v); export const rej = (e) => vi.fn().mockRejectedValue(e)
// Fila: Error rejeita, outro valor (inclusive Promise) resolve.
export const seq = (...vs) => { const fn = vi.fn()
  vs.forEach((v) => (v instanceof Error ? fn.mockRejectedValueOnce(v) : fn.mockResolvedValueOnce(v))); return fn }
export const deferred = () => { let resolve; let reject
  const promise = new Promise((r, j) => { resolve = r; reject = j }); return { promise, resolve, reject } }
// GET stateful: over.list / over[id]; Error lança, ausente é 404.
export const makeGet = ({ list, listKey, notFound }) => (over = {}) => vi.fn(async (path) => {
  const id = path.split('/').at(-1)
  const raw = id === listKey ? (over.list ?? list) : (over[id] ?? list.find((x) => x.id == id))
  if (raw instanceof Error) throw raw; if (!raw) throw notFound(); return raw })
// API do hook direto (m.state), métodos async em act; resto do renderHook.
export function mountHook(useHook, api, props) {
  const r = renderHook((pr) => useHook({ ...pr, ...api }), { initialProps: props })
  return new Proxy(r, { get: (t, prop) => { if (prop in t) return t[prop]
    const v = r.result.current[prop]; if (typeof v !== 'function') return v
    return async (...a) => { let out; let err
      await act(async () => { try { out = await v(...a) } catch (e) { err = e } })
      if (err) throw err; return out } } })
}
export const wrap = (name) => (m, ...a) => m[name](...a)
// Listagens: GETs pendentes controlados pelo teste.
export function mountList(useHook, get, props) {
  const view = renderHook((pr) => useHook({ ...pr, apiGet: get }), { initialProps: props })
  return { unmount: view.unmount, get state() { return view.result.current.state },
    retry: () => act(() => view.result.current.retry()), rerender: (next) => view.rerender(next) }
}
export function deferredCalls() { const calls = []
  const get = vi.fn((path, signal) => new Promise((resolve, reject) =>
    calls.push({ path, signal, resolve, reject }))); return { get, calls } }
export const settle = (call, value) => act(async () => {
  if (value instanceof Error) call.reject(value); else call.resolve(value) })
export const until = (m, status) => waitFor(() => expect(m.state.status).toBe(status))
export const storedRecords = (key) => JSON.parse(sessionStorage.getItem(key) ?? '[]')
export const seedRecords = (key, records) => sessionStorage.setItem(key, JSON.stringify(records))
export const storedIds = (key, field) => storedRecords(key).map((r) => r[field])
// Persistência incerta: mesma forma; mudam domínio/chave/id/registro.
export function uncertainAdapter({ domain, idField, kinds: raw }) {
  const kinds = raw.map((k) => ({ ...k, operation: k.singular.toLowerCase(),
    key: `cadernoatlas:uncertain-${domain.toLowerCase()}-${k.plural.toLowerCase()}`,
    hook: `useContest${domain}Uncertain${k.plural}`,
    clearAllName: `clearAllUncertain${domain}${k.plural}` }))
  const seed = (k, value) => sessionStorage.setItem(k.key,
    typeof value === 'string' ? value : JSON.stringify(value))
  const fail = (method) => vi.spyOn(Storage.prototype, method)
    .mockImplementation(() => { throw new Error('SecurityError') })
  const clearAll = (k) => act(() => k.mod[k.clearAllName]())
  const restart = () => { cleanup(); vi.restoreAllMocks()
    kinds.forEach((k) => k.mod[k.clearAllName]()); sessionStorage.clear() }
  function mount(k, mod = k.mod) {
    const view = renderHook(() => mod[k.hook]()); const current = () => view.result.current
    return { get list() { return current()[`uncertain${k.plural}`] },
      get ids() { return this.list.map((r) => r[idField]) },
      get unavailable() { return current().isPersistenceUnavailable },
      get hasAny() { return current()[`hasAny${k.singular}Uncertain`] },
      register: (...records) => { let result
        act(() => records.forEach((r) => { result = current()[`register${k.singular}Uncertain`](r) })); return result },
      clear: (...ids) => act(() => current()[`clear${k.singular}Uncertain`](...ids)),
      is: (...ids) => current()[`is${k.singular}Uncertain`](...ids) }
  }
  // Fragmentos idênticos nos dois domínios (rec vem na config do kind).
  const corrupted = (k) => { for (const raw of ['{quebrado', { pendente: true }]) {
    restart(); seed(k, raw); const m = mount(k); eq([m.list, m.unavailable], [[], true]) } }
  const removeFailure = (k) => { restart(); const e = mount(k); e.register(k.rec); fail('removeItem')
    clearAll(k); eq([e.list, e.unavailable], [[], true]); vi.restoreAllMocks()
    expect(sessionStorage.getItem(k.key)).not.toBeNull()
    const f = mount(k); eq([f.list, f.unavailable], [[], true]) }
  // Leitura passa a falhar sem save (consulta ou duplicado): o aviso
  // esperado difere por domínio e é assertivado pelo chamador.
  const lateFailure = (k, assertLate) => { for (const trigger of ['is', 'duplicate']) {
    restart(); const g = mount(k); const h = mount(k); g.register(k.rec); fail('getItem')
    if (trigger === 'is') act(() => eq(g.is(...k.isArgs), true)); else g.register(k.rec)
    assertLate(g, h, mount) } }
  beforeEach(restart); afterEach(restart)
  const withId = (k, id) => ({ ...k.rec, [idField]: id })
  // Sincroniza entre instâncias, persiste e não duplica.
  const syncPersist = (k) => { const a = mount(k); const b = mount(k); a.register(k.rec)
    eq([b.list, storedRecords(k.key)], [[oc({ ...k.rec, operation: k.operation })], b.list])
    b.register(k.rec); eq(a.ids, [1]); return { a, b } }
  // Gravação indisponível: proteção em memória nas duas instâncias,
  // limpeza só em memória e latch após o storage voltar (grava, mas
  // não relê nem apaga o aviso; nova montagem segue avisada).
  const writeFailure = (k, { clearArgs, secondId, thirdId, assertFirst }) => {
    const a = mount(k); const b = mount(k); fail('setItem'); a.register(k.rec)
    eq([a.ids, b.ids, a.unavailable, b.unavailable, sessionStorage.getItem(k.key)],
      [[1], [1], true, true, null]); assertFirst(a)
    a.clear(...clearArgs); eq(b.list, [])
    a.register(k.rec, withId(k, secondId)); vi.restoreAllMocks()
    eq(sessionStorage.getItem(k.key), null)
    a.register(withId(k, thirdId))
    eq([a.unavailable, b.unavailable, storedIds(k.key, idField)], [true, true, [1, secondId, thirdId]])
    seed(k, [{ ...withId(k, 9), operation: k.operation, timestamp: 1 }])
    const nova = mount(k); eq([nova.ids, nova.unavailable], [[1, secondId, thirdId], true])
    restart(); eq(mount(k).unavailable, false) }
  return { kinds, seed, fail, clearAll, restart, mount, corrupted, removeFailure, lateFailure,
    syncPersist, writeFailure }
}

// UI dos painéis (click recebe o elemento, não o nome).
export const btn = (name) => screen.getByRole('button', { name })
export const btns = (name) => screen.getAllByRole('button', { name })
export const click = (el) => fireEvent.click(el); export const press = (name) => click(btn(name))
export const dlg = (name) => screen.getByRole('dialog', name ? { name } : undefined)
export const dlgClick = (name) => click(within(dlg()).getByRole('button', { name }))
export const txt = (t) => expect(screen.getByText(t)).toBeInTheDocument()
export const noTxt = (t) => expect(screen.queryByText(t)).not.toBeInTheDocument()
export const dis = (...els) => els.forEach((e) => expect(e).toBeDisabled())
export const en = (...els) => els.forEach((e) => expect(e).toBeEnabled())
export const formOf = (name) => within(screen.getByRole('form', { name }))
export const noForm = (name) => expect(screen.queryByRole('form', { name })).not.toBeInTheDocument()
export const DEL_BANNER = 'Resultado da exclusão ainda não confirmado'
export const EDIT_BANNER = 'Resultado da edição ainda não confirmado'
export const AVISO_PERSISTENCIA = 'Armazenamento da aba indisponível'
export const reconhecerAviso = () => { press('Entendi, continuar'); txt(AVISO_PERSISTENCIA) }
// Integrações: fetch mockado; handler -> [data, status?] ou lança (rede).
export const netFail = () => { throw net() }; export function mockFetchApi(handler) {
  const calls = []; vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url; const method = init.method ?? 'GET'
    const body = init.body ? JSON.parse(init.body) : null; calls.push({ method, url, body })
    const result = handler(method, url, body); if (!result) throw new Error(`fetch inesperado: ${method} ${url}`)
    const [data, status = 200] = result
    return { ok: status >= 200 && status < 300, status, json: async () => data }
  })); return { calls, count: (m, url) => calls.filter((c) => c.method === m && (!url || c.url === url)).length }
}

// Storage de pendências e falha de gravação, iguais nos domínios.
export const failStorage = (method = 'setItem') => vi.spyOn(Storage.prototype, method)
  .mockImplementation(() => { throw new Error('QuotaExceededError') })
export const expectSyncFailed = (m, mode) => mo(m.state, { status: 'sync-failed', mode })
// Resultados de reconciliação: mesmo formato, muda o campo do item.
export function reconciliationResults(field) {
  const withItem = (status) => (item) => ({ status, [field]: item })
  return { exists: withItem('exists'), different: withItem('different'), kept: withItem('kept'),
    updated: withItem('updated'), deleted: { status: 'deleted' }, missing: { status: 'missing' } }
}
// Setup dos hooks de mutação: limpa pendências entre testes e monta
// com a API injetada; again() remonta do zero no meio do teste.
export function mutationSetup({ useHook, clearDeletions, clearEdits, get, props }) {
  const clearAll = () => { clearDeletions(); clearEdits(); sessionStorage.clear() }
  beforeEach(clearAll); afterEach(() => { cleanup(); vi.restoreAllMocks(); clearAll() })
  return { mount: (api = {}, nextProps = props) => mountHook(useHook, { apiGet: get(), ...api }, nextProps),
    again: () => { cleanup(); clearAll() } }
}
// Decisões recusadas pelo estado global, sem sobrescrevê-lo.
export async function blockedDecisions(m, decisions, error) {
  const before = m.state
  for (const decide of decisions) await bad(decide(), error)
  eq(m.state, before)
}
// Listagens: caso da tabela (sem contexto não chama; erro vira estado)
// e prefixo comum erro -> retry -> sucesso -> retry preservando dados.
export async function listCase({ useHook, path, response, props, status, error }) {
  const get = vi.fn(() => (response instanceof Error ? Promise.reject(response) : Promise.resolve(response)))
  const m = mountList(useHook, get, props); eq(m.state.status, 'loading')
  if (status === 'loading') { never(get); eq(m.state.data, null); return }
  await until(m, status); called(get, path, expect.any(AbortSignal))
  mo(m.state, { status, data: null, error })
}
export async function listWithData(useHook, props, list) {
  const { get, calls } = deferredCalls(); const m = mountList(useHook, get, props)
  await settle(calls[0], new Error('Falha de rede')); await until(m, 'error')
  mo(m.state, { data: null, error: 'Falha de rede' })
  m.retry(); await settle(calls[1], list); await until(m, 'success'); eq(m.state.data, list)
  m.retry(); mo(m.state, { status: 'loading', data: list })
  return { m, calls }
}
// Mock das mutações do painel: estado ocioso, sem pendências, métodos
// resolvendo o mesmo resultado salvo sobrescrita em over.
export function mutationsMock(methods, over = {}, result) {
  const m = { state: { status: 'idle' }, uncertainDeletions: [], deleteReconciliationResults: {},
    unverifiedDeletionIds: [], uncertainEdits: [], editReconciliationResults: {}, reset: vi.fn() }
  for (const name of methods) m[name] = res(result)
  return { ...m, ...over }
}
export function mountPanelComponent(Panel, props) {
  const onBack = vi.fn(); const el = () => <Panel {...props} onBack={onBack} />
  const view = render(el())
  return { onBack, unmount: view.unmount, rerender: () => view.rerender(el()) }
}
// Formulário isolado: render com defaults, inválido não submete e
// mostra o alerta, válido submete o payload esperado.
export function formTester(Form, defaults, submitName) {
  const renderForm = (over = {}) => { const props = { ...defaults, onSubmit: res(), onReconcile: res(), ...over }
    render(<Form {...props} />); return props }
  const submit = () => press(submitName)
  const invalid = async (props, setup, trecho) => { const { onSubmit } = renderForm(props); setup?.(); submit()
    expect(await screen.findByRole('alert')).toHaveTextContent(trecho); never(onSubmit); cleanup() }
  const valid = async (props, setup, esperado) => { const { onSubmit } = renderForm(props); setup?.(); submit()
    await waitFor(() => called(onSubmit, esperado)); cleanup(); return onSubmit }
  return { renderForm, submit, invalid, valid }
}
export const findTxt = (t) => screen.findByText(t)
export const findBtn = (name) => screen.findByRole('button', { name })
export const noBtn = (name) => expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
export const noDialog = () => expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
export const expectTexts = (t, n) => expect(screen.getAllByText(t)).toHaveLength(n)
export const expectCount = (count, method, n, url) => expect(count(method, url)).toBe(n)
export const waitAssert = (assert) => waitFor(assert)
export const calledSoon = (fn, ...a) => waitFor(() => called(fn, ...a))
// Servidor em memória das integrações: CRUD sobre a lista, 404 no item
// ausente; failMethods derruba métodos como falha de rede.
export function memoryApi({ path, data: initial, created, failMethods = [] }) {
  let data = [...initial]
  return mockFetchApi((method, url, body) => {
    if (failMethods.includes(method)) netFail()
    const item = data.find((x) => url === `${path}/${x.id}`)
    if (method === 'GET' && url === path) return [data]
    if (method === 'GET') return item ? [item] : [{ message: 'Não encontrado.' }, 404]
    if (method === 'POST') { if (!data.some((x) => x.id === created.id)) data = [...data, created]
      return [created, 201] }
    if (method === 'PUT') { const updated = { ...item, ...body }
      data = data.map((x) => (x.id === item.id ? updated : x)); return [updated] }
    if (method === 'DELETE') { data = data.filter((x) => x.id !== item.id); return [null, 204] }
  })
}
export const setField = (form, label, v) => fireEvent.change(form.getByLabelText(label), { target: { value: v } })
// DELETE confirmado + refresh falhando: sync-failed, sem repetir nem virar incerto.
export async function deleteSyncFailed(mount, remove, item, pendingIds, MutationSyncError) {
  const del = res(undefined); const m = mount({ apiGet: rej(new Error('lista')), apiDelete: del })
  await bad(remove(m, item), MutationSyncError); expectSyncFailed(m, 'delete')
  once(del); eq(pendingIds(m), [])
}
// Cadastro com sync-failed: a 3ª listagem (refresh) falha, a 4ª traz o criado.
export function syncCreateApi({ path, initial, created, afterList, extra }) {
  let listCalls = 0
  return mockFetchApi((method, url, body) => {
    if (method === 'GET' && url === path) { listCalls += 1; if (listCalls === 3) netFail()
      return [listCalls >= 4 ? (afterList?.() ?? [...initial, created]) : initial] }
    if (method === 'POST') return [created, 201]
    return extra?.(method, url, body)
  })
}
// Mount do painel com hooks mockados: lista + mutações, swap troca as mutações.
export function panelMount(mocks, listKey, mutKey, mountPanel, listState, m) {
  const onRetry = vi.fn(); mocks[listKey].mockReturnValue({ state: listState, retry: onRetry })
  mocks[mutKey].mockReturnValue(m); const { onBack, rerender } = mountPanel()
  return { onRetry, onBack, m, swap: (next) => { mocks[mutKey].mockReturnValue(next); rerender() } }
}
