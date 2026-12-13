import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiGet as clientGet, apiPost as clientPost, apiPut, HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useContestDiscoveries } from '../../../src/CadernoAtlas.Web/src/features/contest-discovery/useContestDiscoveries'
import { useContestImport } from '../../../src/CadernoAtlas.Web/src/features/contest-discovery/useContestImport'
import { useImportedContestOrigins } from '../../../src/CadernoAtlas.Web/src/features/contest-discovery/useImportedContestOrigins'
import { runHookAction as run, expectCalledOnce, expectNotCalled, hookState, gate, contestPayload, mockResolvedValue, mockRejectedValue } from '../helpers/ui.js'
const waitStatus = (result, status) => waitFor(() => expect(hookState(result).status).toBe(status))
const expectStatus = (result, status) => expect(hookState(result).status).toBe(status)
afterEach(() => vi.unstubAllGlobals())

describe('apiClient', () => {
  const resp = (body, status = 200) => ({ ok: status < 300, status, json: mockResolvedValue(body) })
  it('Accept/signal, validação priorizada e fallback sem JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(resp([{ id: 1 }]))
      .mockResolvedValueOnce(resp({ errors: { Titulo: ['O título é obrigatório.'] } }, 400))
    vi.stubGlobal('fetch', fetchMock)
    const { signal } = new AbortController()
    await expect(clientGet('/api/teste', signal)).resolves.toEqual([{ id: 1 }])
    expect(fetchMock).toHaveBeenCalledWith('/api/teste', { method: 'GET', headers: { Accept: 'application/json' }, signal })
    await expect(clientPost('/api/teste', { titulo: '' })).rejects
      .toMatchObject({ name: 'HttpError', status: 400, message: 'O título é obrigatório.' })
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'POST', body: JSON.stringify({ titulo: '' }) })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503, json: mockRejectedValue(new Error('x')) }))
    const e = await apiPut('/api/teste/1', {}).catch((err) => err)
    expect(e).toMatchObject({ status: 503, message: 'A API respondeu com o status 503.' })
  })
})

describe('useContestDiscoveries', () => {
  const empty = { pagina: 1, tamanhoPagina: 20, totalFiltrado: 0, totalPaginas: 0, concursos: [] }
  const twoPages = { ...empty, totalFiltrado: 21, totalPaginas: 2 }
  const base = '/api/concursos/descobertas'
  const render = (apiGet) => renderHook(() => useContestDiscoveries({ active: true, apiGet }))
  const last = (apiGet, q) => waitFor(() => expect(apiGet).toHaveBeenLastCalledWith(`${base}?${q}`, expect.any(AbortSignal)))


  it('filtros normalizam, voltam à página 1, limpar e páginas inválidas', async () => {
    const apiGet = mockResolvedValue(twoPages); const { result } = render(apiGet)
    await last(apiGet, 'pagina=1&tamanhoPagina=20')
    await waitStatus(result, 'success')
    act(() => result.current.goToPage(2)); await last(apiGet, 'pagina=2&tamanhoPagina=20')
    act(() => { result.current.updateFilter('termo', ' IBGE '); result.current.updateFilter('uf', ' rs ')
      result.current.updateFilter('banca', 'Cesgranrio'); result.current.updateFilter('escolaridade', 'superior') })
    act(() => result.current.search())
    await last(apiGet, 'termo=IBGE&uf=RS&banca=Cesgranrio&escolaridade=superior&pagina=1&tamanhoPagina=20')
    act(() => result.current.clearFilters()); await last(apiGet, 'pagina=1&tamanhoPagina=20')
    await waitStatus(result, 'success')
    const calls = apiGet.mock.calls.length
    act(() => { for (const p of [0, 1.5, 3]) result.current.goToPage(p) })
    expect(apiGet).toHaveBeenCalledTimes(calls)
  })

  it.each([
    ['503 indisponível', new HttpError('Fonte indisponível', 503), 'unavailable'],
    ['500 genérico', new HttpError('Erro interno', 500), 'error'],
    ['rede genérico', new Error('Falha de rede'), 'error'],
  ])('%s com retry', async (_label, error, status) => {
    const apiGet = vi.fn().mockRejectedValueOnce(error).mockResolvedValueOnce(empty)
    const { result } = render(apiGet)
    await waitStatus(result, status)
    if (status === 'error') expect(hookState(result).error).toBe(error.message)
    act(() => result.current.retry())
    await waitStatus(result, 'success')
  })

  it('ignora resposta obsoleta', async () => {
    const resolvers = []; const signals = []
    const apiGet = vi.fn((_path, signal) => { signals.push(signal); return new Promise((r) => resolvers.push(r)) })
    const { result } = render(apiGet)
    act(() => { result.current.updateFilter('termo', 'IBGE'); result.current.search() })
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2))
    expect(signals[0].aborted).toBe(true)
    await act(async () => resolvers[1](twoPages))
    await act(async () => resolvers[0]({ ...empty, totalFiltrado: 99 }))
    expect(hookState(result).data.totalFiltrado).toBe(21)
  })
})

describe('useContestImport', () => {
  const request = contestPayload({ orgao: 'Prefeitura' })
  const imported = { id: 42, ...request, origensExternas: [{ codigoFonte: 'vagalix', identificadorExterno: 'pref-2027' }] }
  const existing = { ...imported, id: 17 }
  const renderImport = (apiPost, apiGet = vi.fn()) => renderHook(() => useContestImport({ apiGet, apiPost }))
  const start = (r) => run(() => r.current.importContest('pref-2027', request))
  const reconcile = (r) => run(() => r.current.reconcile())
  const conflictPost = () => mockRejectedValue(new HttpError('Já importado', 409))
  const dismiss = (r, id = 'pref-2027') => act(() => r.current.dismissRecoverableState(id))
  const expectState = (r, state) => expect(hookState(r)).toEqual(state)
  // POST falho + sequência de respostas do GET de reconciliação (valor ou erro).
  async function importScenario(postError, getSequence) {
    const apiPost = mockRejectedValue(postError); const apiGet = vi.fn()
    for (const item of getSequence) {
      apiGet.mockImplementationOnce(() => item instanceof Error ? Promise.reject(item) : Promise.resolve(item))
    }
    const { result } = renderImport(apiPost, apiGet)
    return { result, apiPost, apiGet, outcome: await start(result) }
  }

  it('importa uma vez e trava simultânea', async () => {
    const [postPromise, resolvePost] = gate(); const apiPost = vi.fn(() => postPromise)
    const { result } = renderImport(apiPost)
    let first; act(() => { first = result.current.importContest('pref-2027', request) })
    expect((await start(result)).error.message).toContain('Já existe uma importação')
    expectCalledOnce(apiPost)
    expect(apiPost).toHaveBeenCalledWith('/api/concursos/descobertas/pref-2027/importar', request)
    const outcome = first.then((value) => ({ value }), (error) => ({ error }))
    await act(async () => { resolvePost(imported); await outcome })
    expectState(result, { status: 'success', concurso: imported })
  })

  it.each([[400, 'validation-error'], [404, 'not-found'], [503, 'error']])(
    'HTTP %i conhecido: sem reconciliar, dispensa localizada, 503 repete', async (status, expected) => {
      const apiPost = vi.fn().mockRejectedValueOnce(new HttpError('Falha conhecida', status)).mockResolvedValueOnce(imported)
      const apiGet = vi.fn(); const { result } = renderImport(apiPost, apiGet)
      await start(result)
      expectStatus(result, expected); expectNotCalled(apiGet)
      dismiss(result, 'outro')
      expectStatus(result, expected)
      dismiss(result)
      expectState(result, { status: 'idle' })
      if (status === 503) expect(await start(result)).toEqual({ value: imported })
      expect(apiPost).toHaveBeenCalledTimes(status === 503 ? 2 : 1)
      expectNotCalled(apiGet)
    })

  it.each([['rede', new TypeError('Falha')], ['408', new HttpError('Timeout', 408)],
    ['429', new HttpError('Muitas', 429)], ['500', new HttpError('Interno', 500)]])(
    '%s incerto: reconcilia sem repetir, bloqueia POST/dispensa', async (_l, error) => {
      const { result, apiPost, apiGet, outcome } = await importScenario(error, [[]])
      expect(outcome.error).toBe(error)
      expectStatus(result, 'uncertain')
      dismiss(result)
      expectStatus(result, 'uncertain')
      expect((await start(result)).error.message).toContain('Reconcilie a importação pendente')
      expectCalledOnce(apiPost); expectCalledOnce(apiGet)
    })

  it('409 sem correspondência: conflict, incerto, já importado', async () => {
    const [getPromise, resolveGet] = gate()
    const apiPost = conflictPost()
    const apiGet = vi.fn().mockImplementationOnce(() => getPromise).mockResolvedValueOnce([existing])
    const { result } = renderImport(apiPost, apiGet)
    let promise; act(() => { promise = result.current.importContest('pref-2027', request) })
    const outcome = promise.then((value) => ({ value }), (error) => ({ error }))
    await waitFor(() => expectCalledOnce(apiGet))
    expectStatus(result, 'conflict'); expect(result.current.isReconciling).toBe(true)
    await act(async () => { resolveGet([]); await outcome })
    expect(hookState(result)).toMatchObject({ status: 'uncertain', reconciliationSource: 'conflict' })
    expect(await reconcile(result)).toEqual({ value: existing })
    expectStatus(result, 'already-imported'); expectCalledOnce(apiPost)
  })

  it('409 com GET falho reconcilia; localizado direto já importado', async () => {
    const { result, apiPost, outcome } = await importScenario(new HttpError('Já importado', 409),
      [new TypeError('Falha no GET'), [existing]])
    expect(outcome.error.message).toBe('Já importado')
    expect(hookState(result)).toMatchObject({ status: 'conflict', reconciliationError: 'Falha no GET' })
    expect(await reconcile(result)).toEqual({ value: existing })
    expectState(result, { status: 'already-imported', concurso: existing })
    expectCalledOnce(apiPost)
    const direto = await importScenario(new HttpError('Já importado', 409), [[existing]])
    expect(direto.outcome).toEqual({ value: existing })
    expect(direto.apiGet).toHaveBeenCalledWith('/api/concursos')
    expectState(direto.result, { status: 'already-imported', concurso: existing })
    expectCalledOnce(direto.apiPost)
  })

  it('rede no POST: GET falho/vazio preserva incerto, localiza', async () => {
    const { result, apiPost } = await importScenario(new TypeError('Falha no POST'),
      [new TypeError('Falha no GET'), [], [imported]])
    expect(hookState(result)).toMatchObject({ status: 'uncertain', reconciliationError: 'Falha no GET' })
    await reconcile(result); expectStatus(result, 'uncertain')
    expect(await reconcile(result)).toEqual({ value: imported })
    expectState(result, { status: 'reconciled', concurso: imported })
    expectCalledOnce(apiPost)
  })
})

describe('useImportedContestOrigins', () => {
  const imported = { id: 42, origensExternas: [{ codigoFonte: 'vagalix', identificadorExterno: 'pref-2027' }] }
  const render = (apiGet, active = true) => renderHook(({ a }) => useImportedContestOrigins({ active: a, apiGet }), { initialProps: { a: active } })
  const identifiers = (result) => result.current.importedIdentifiers

  it('ativa, falha, retry, registro Vagalix; desativar aborta/descarta', async () => {
    let signal; const [pendingPromise, resolvePending] = gate()
    const apiGet = vi.fn().mockRejectedValueOnce(new Error('Falha de rede')).mockResolvedValueOnce([])
      .mockImplementationOnce((_p, s) => { signal = s; return pendingPromise })
    const { result, rerender } = render(apiGet, false)
    expectNotCalled(apiGet)
    rerender({ a: true }); expectStatus(result, 'loading')
    await waitFor(() => expect(hookState(result)).toMatchObject({ status: 'error', error: 'Falha de rede' }))
    expect(identifiers(result).size).toBe(0)
    act(() => result.current.retry())
    await waitStatus(result, 'success')
    act(() => result.current.registerImported({ ...imported, origensExternas: [{ codigoFonte: 'outra', identificadorExterno: 'outro' }] }))
    expect(hookState(result).concursos).toEqual([])
    act(() => result.current.registerImported(imported))
    expect(identifiers(result).has('pref-2027')).toBe(true)
    rerender({ a: false })
    expectStatus(result, 'idle'); expect(identifiers(result).size).toBe(0)
    rerender({ a: true }); await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(3))
    rerender({ a: false }); expect(signal.aborted).toBe(true)
    await act(async () => resolvePending([imported]))
    expect(identifiers(result).size).toBe(0)
  })
})
