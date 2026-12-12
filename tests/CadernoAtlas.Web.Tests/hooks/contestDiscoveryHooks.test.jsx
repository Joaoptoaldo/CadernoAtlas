import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiGet as clientGet, apiPost as clientPost, apiPut, HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useContestDiscoveries } from '../../../src/CadernoAtlas.Web/src/features/contest-discovery/useContestDiscoveries'
import { useContestImport } from '../../../src/CadernoAtlas.Web/src/features/contest-discovery/useContestImport'
import { useImportedContestOrigins } from '../../../src/CadernoAtlas.Web/src/features/contest-discovery/useImportedContestOrigins'
afterEach(() => vi.unstubAllGlobals())
// Ação de hook capturando valor/erro (nunca repete a mutação).
async function run(action) {
  let promise; act(() => { promise = action() })
  let outcome; await act(async () => { outcome = await promise.then((value) => ({ value }), (error) => ({ error })) })
  return outcome
}
describe('apiClient', () => {
  const resp = (body, status = 200) => ({ ok: status < 300, status, json: vi.fn().mockResolvedValue(body) })
  it('GET com Accept e signal', async () => {
    const fetchMock = vi.fn().mockResolvedValue(resp([{ id: 1 }])); vi.stubGlobal('fetch', fetchMock)
    const { signal } = new AbortController()
    await expect(clientGet('/api/teste', signal)).resolves.toEqual([{ id: 1 }])
    expect(fetchMock).toHaveBeenCalledWith('/api/teste', { method: 'GET', headers: { Accept: 'application/json' }, signal })
  })
  it('POST prioriza validação e envia JSON; PUT sem JSON usa fallback', async () => {
    const fetchMock = vi.fn().mockResolvedValue(resp({ errors: { Titulo: ['O título é obrigatório.'] } }, 400))
    vi.stubGlobal('fetch', fetchMock)
    await expect(clientPost('/api/teste', { titulo: '' })).rejects.toMatchObject({ name: 'HttpError', status: 400, message: 'O título é obrigatório.' })
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', body: JSON.stringify({ titulo: '' }) })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503, json: vi.fn().mockRejectedValue(new Error('x')) }))
    const e = await apiPut('/api/teste/1', {}).catch((err) => err)
    expect(e).toBeInstanceOf(HttpError)
    expect(e).toMatchObject({ status: 503, message: 'A API respondeu com o status 503.' })
  })
})
describe('useContestDiscoveries', () => {
  const empty = { metadados: { fonte: 'Vagalix' }, pagina: 1, tamanhoPagina: 20, totalFiltrado: 0, totalPaginas: 0, concursos: [] }
  const twoPages = { ...empty, totalFiltrado: 21, totalPaginas: 2 }
  const base = '/api/concursos/descobertas'
  const render = (apiGet, active = true) => renderHook(({ a }) => useContestDiscoveries({ active: a, apiGet }), { initialProps: { a: active } })
  const last = (apiGet, q) => waitFor(() => expect(apiGet).toHaveBeenLastCalledWith(`${base}?${q}`, expect.any(AbortSignal)))
  it('só consulta ao ativar (página 1/tamanho 20) e não ao sair', async () => {
    const apiGet = vi.fn().mockResolvedValue(empty)
    const { result, rerender } = render(apiGet, false)
    expect(apiGet).not.toHaveBeenCalled()
    rerender({ a: true }); expect(result.current.state.status).toBe('loading')
    await waitFor(() => expect(result.current.state.status).toBe('success'))
    expect(apiGet).toHaveBeenCalledWith(`${base}?pagina=1&tamanhoPagina=20`, expect.any(AbortSignal))
    rerender({ a: false }); expect(apiGet).toHaveBeenCalledTimes(1)
  })
  it('aborta ao desativar/desmontar e ignora AbortError', async () => {
    for (const end of ['rerender', 'unmount']) {
      let signal; const hook = render(vi.fn((_p, s) => { signal = s; return new Promise(() => {}) }))
      if (end === 'rerender') hook.rerender({ a: false }); else hook.unmount()
      expect(signal.aborted).toBe(true)
    }
    const { result } = render(vi.fn().mockRejectedValue(new DOMException('x', 'AbortError')))
    await act(async () => {}); expect(result.current.state.status).toBe('loading')
  })
  it('filtros combinados normalizam e voltam à página 1; limpar restaura', async () => {
    const apiGet = vi.fn().mockResolvedValue(twoPages); const { result } = render(apiGet)
    await waitFor(() => expect(result.current.state.status).toBe('success'))
    act(() => result.current.goToPage(2)); await last(apiGet, 'pagina=2&tamanhoPagina=20')
    act(() => { result.current.updateFilter('termo', ' IBGE '); result.current.updateFilter('uf', ' rs ')
      result.current.updateFilter('banca', 'Cesgranrio'); result.current.updateFilter('escolaridade', 'superior') })
    act(() => result.current.search())
    await last(apiGet, 'termo=IBGE&uf=RS&banca=Cesgranrio&escolaridade=superior&pagina=1&tamanhoPagina=20')
    act(() => result.current.clearFilters()); await last(apiGet, 'pagina=1&tamanhoPagina=20')
    expect(result.current.filters).toEqual({ termo: '', uf: '', banca: '', escolaridade: '' })
  })
  it('sem filtros vazios; páginas inválidas/acima do total ignoradas', async () => {
    const apiGet = vi.fn().mockResolvedValue(twoPages); const { result } = render(apiGet)
    await waitFor(() => expect(result.current.state.status).toBe('success'))
    act(() => { result.current.updateFilter('banca', '  '); result.current.updateFilter('termo', ' IBGE ') })
    act(() => result.current.search()); await last(apiGet, 'termo=IBGE&pagina=1&tamanhoPagina=20')
    await waitFor(() => expect(result.current.state.status).toBe('success'))
    const calls = apiGet.mock.calls.length
    act(() => { for (const p of [0, -1, 1.5, 3]) result.current.goToPage(p) })
    expect(apiGet).toHaveBeenCalledTimes(calls)
    act(() => result.current.goToPage(2)); await last(apiGet, 'termo=IBGE&pagina=2&tamanhoPagina=20')
  })
  it.each([
    ['503 indisponível', new HttpError('Fonte indisponível', 503), 'unavailable', 'indisponível'],
    ['500 genérico', new HttpError('Erro interno', 500), 'error', 'Erro interno'],
    ['rede genérico', new Error('Falha de rede'), 'error', 'Falha de rede'],
  ])('%s, com retry', async (_l, error, status, text) => {
    const apiGet = vi.fn().mockRejectedValueOnce(error).mockResolvedValueOnce(empty)
    const { result } = render(apiGet)
    await waitFor(() => expect(result.current.state.status).toBe(status))
    expect(result.current.state.error).toContain(text)
    act(() => result.current.retry()); expect(result.current.state.status).toBe('loading')
    await waitFor(() => expect(result.current.state.status).toBe('success'))
  })
  it('ignora resposta obsoleta; loading ao navegar', async () => {
    const resolvers = []; const apiGet = vi.fn(() => new Promise((r) => resolvers.push(r)))
    const { result } = render(apiGet)
    act(() => { result.current.updateFilter('termo', 'IBGE'); result.current.search() })
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2))
    await act(async () => resolvers[1](twoPages))
    await waitFor(() => expect(result.current.state.status).toBe('success'))
    await act(async () => resolvers[0]({ ...empty, totalFiltrado: 99 }))
    expect(result.current.state.data.totalFiltrado).toBe(21)
    act(() => result.current.goToPage(2)); expect(result.current.state.status).toBe('loading')
    await act(async () => resolvers[2](empty))
    await waitFor(() => expect(result.current.state.status).toBe('success'))
  })
})
describe('useContestImport', () => {
  const request = { nome: 'Concurso municipal', orgao: 'Prefeitura Municipal', banca: 'Banca Exemplo', numeroEdital: null, dataPublicacao: null, dataProva: '2027-03-15' }
  const imported = { id: 42, ...request, origensExternas: [{ codigoFonte: 'vagalix', identificadorExterno: 'prefeitura-2027' }] }
  const existing = { ...imported, id: 17 }
  const start = (r) => run(() => r.current.importContest('prefeitura-2027', request))
  const reconcile = (r) => run(() => r.current.reconcile())
  it('importa uma vez (id externo + revisados) e trava simultânea', async () => {
    let resolvePost; const apiPost = vi.fn(() => new Promise((r) => { resolvePost = r }))
    const { result } = renderHook(() => useContestImport({ apiPost }))
    let first; act(() => { first = result.current.importContest('prefeitura-2027', request) })
    expect((await start(result)).error.message).toContain('Já existe uma importação')
    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(apiPost).toHaveBeenCalledWith('/api/concursos/descobertas/prefeitura-2027/importar', request)
    const outcome = first.then((value) => ({ value }), (error) => ({ error }))
    await act(async () => { resolvePost(imported); await outcome })
    expect(await outcome).toEqual({ value: imported })
    expect(result.current.state).toEqual({ status: 'success', concurso: imported })
  })
  it.each([[400, 'validation-error'], [404, 'not-found'], [403, 'error'], [503, 'error']])(
    'HTTP %i conhecido: sem reconciliar, dispensa só do mesmo concurso', async (status, expected) => {
      const apiPost = vi.fn().mockRejectedValue(new HttpError('Falha conhecida', status)); const apiGet = vi.fn()
      const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))
      expect((await start(result)).error.message).toBe('Falha conhecida')
      expect(result.current.state.status).toBe(expected); expect(apiGet).not.toHaveBeenCalled()
      act(() => result.current.dismissRecoverableState('outro'))
      expect(result.current.state.status).toBe(expected)
      act(() => result.current.dismissRecoverableState('prefeitura-2027'))
      expect(result.current.state).toEqual({ status: 'idle' }); expect(apiPost).toHaveBeenCalledTimes(1)
    })
  it('503 conhecido permite repetir manualmente sem reconciliar', async () => {
    const apiPost = vi.fn().mockRejectedValueOnce(new HttpError('Indisponível', 503)).mockResolvedValueOnce(imported)
    const apiGet = vi.fn(); const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))
    await start(result); expect(await start(result)).toEqual({ value: imported })
    expect(apiGet).not.toHaveBeenCalled(); expect(apiPost).toHaveBeenCalledTimes(2)
  })
  it.each([['rede', new TypeError('Falha')], ['408', new HttpError('Timeout', 408)],
    ['429', new HttpError('Muitas', 429)], ['500', new HttpError('Interno', 500)]])(
    '%s incerto: reconcilia sem repetir POST, bloqueia novo POST/dispensa', async (_l, error) => {
      const apiPost = vi.fn().mockRejectedValue(error); const apiGet = vi.fn().mockResolvedValue([])
      const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))
      expect((await start(result)).error).toBe(error)
      expect(result.current.state.status).toBe('uncertain')
      act(() => result.current.dismissRecoverableState('prefeitura-2027'))
      expect(result.current.state.status).toBe('uncertain')
      expect((await start(result)).error.message).toContain('Reconcilie a importação pendente')
      expect(apiPost).toHaveBeenCalledTimes(1); expect(apiGet).toHaveBeenCalledTimes(1)
    })
  it('409 localizado retorna já importado sem novo POST', async () => {
    const apiPost = vi.fn().mockRejectedValue(new HttpError('Já importado', 409))
    const apiGet = vi.fn().mockResolvedValue([existing])
    const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))
    expect(await start(result)).toEqual({ value: existing })
    expect(apiGet).toHaveBeenCalledWith('/api/concursos')
    expect(result.current.state).toEqual({ status: 'already-imported', concurso: existing })
    expect(apiPost).toHaveBeenCalledTimes(1)
  })
  it('409 sem correspondência: conflict -> incerto preservando duplicidade -> já importado', async () => {
    let resolveGet
    const apiPost = vi.fn().mockRejectedValue(new HttpError('Já importado', 409))
    const apiGet = vi.fn().mockImplementationOnce(() => new Promise((r) => { resolveGet = r })).mockResolvedValueOnce([existing])
    const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))
    let promise; act(() => { promise = result.current.importContest('prefeitura-2027', request) })
    const outcome = promise.then((value) => ({ value }), (error) => ({ error }))
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1))
    expect(result.current.state.status).toBe('conflict'); expect(result.current.isReconciling).toBe(true)
    await act(async () => { resolveGet([]); await outcome })
    expect(result.current.state).toMatchObject({ status: 'uncertain', reconciliationSource: 'conflict' })
    expect(await reconcile(result)).toEqual({ value: existing })
    expect(result.current.state.status).toBe('already-imported'); expect(apiPost).toHaveBeenCalledTimes(1)
  })
  it('409 com GET falho: conflict+erro; reconcile localiza -> já importado, POST 1x', async () => {
    const apiPost = vi.fn().mockRejectedValue(new HttpError('Já importado', 409))
    const apiGet = vi.fn().mockRejectedValueOnce(new TypeError('Falha no GET')).mockResolvedValueOnce([existing])
    const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))
    expect((await start(result)).error.message).toBe('Já importado')
    expect(result.current.state).toMatchObject({ status: 'conflict', reconciliationError: 'Falha no GET' })
    expect(await reconcile(result)).toEqual({ value: existing })
    expect(result.current.state).toEqual({ status: 'already-imported', concurso: existing })
    expect(apiPost).toHaveBeenCalledTimes(1); expect(apiGet).toHaveBeenCalledTimes(2)
  })
  it('rede no POST: GET falho/vazio preserva incerto; depois localiza', async () => {
    const apiPost = vi.fn().mockRejectedValue(new TypeError('Falha no POST'))
    const apiGet = vi.fn().mockRejectedValueOnce(new TypeError('Falha no GET'))
      .mockResolvedValueOnce([]).mockResolvedValueOnce([imported])
    const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))
    await start(result)
    expect(result.current.state).toMatchObject({ status: 'uncertain', reconciliationError: 'Falha no GET' })
    await reconcile(result); expect(result.current.state.status).toBe('uncertain')
    expect(await reconcile(result)).toEqual({ value: imported })
    expect(result.current.state).toEqual({ status: 'reconciled', concurso: imported })
    expect(apiPost).toHaveBeenCalledTimes(1)
  })
})
describe('useImportedContestOrigins', () => {
  const imported = { id: 42, origensExternas: [{ codigoFonte: 'vagalix', identificadorExterno: 'prefeitura-2027' }] }
  const render = (apiGet, active = true) => renderHook(({ a }) => useImportedContestOrigins({ active: a, apiGet }), { initialProps: { a: active } })
  it('só consulta ao ativar e expõe ids; falha não libera e retry recupera', async () => {
    const apiGet = vi.fn().mockRejectedValueOnce(new Error('Falha de rede')).mockResolvedValueOnce([imported])
    const { result, rerender } = render(apiGet, false)
    expect(apiGet).not.toHaveBeenCalled()
    rerender({ a: true }); expect(result.current.state.status).toBe('loading')
    await waitFor(() => expect(result.current.state).toMatchObject({ status: 'error', error: 'Falha de rede' }))
    expect(result.current.importedIdentifiers.size).toBe(0)
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.importedIdentifiers.has('prefeitura-2027')).toBe(true))
  })
  it('registra de imediato só origem Vagalix', async () => {
    const { result } = render(vi.fn().mockResolvedValue([]))
    await waitFor(() => expect(result.current.state.status).toBe('success'))
    act(() => result.current.registerImported({ ...imported, origensExternas: [{ codigoFonte: 'outra', identificadorExterno: 'outro' }] }))
    expect(result.current.state.concursos).toEqual([])
    act(() => result.current.registerImported(imported))
    expect(result.current.importedIdentifiers.has('prefeitura-2027')).toBe(true)
    expect(result.current.state.concursos).toContainEqual(imported)
  })
  it('desativar aborta e descarta ids; reativar reconsulta', async () => {
    let calls = 0; let signal; let resolveSecond
    const apiGet = vi.fn((_p, s) => { calls += 1
      if (calls === 1) return Promise.resolve([imported])
      signal = s; return new Promise((r) => { resolveSecond = r }) })
    const { result, rerender } = render(apiGet)
    await waitFor(() => expect(result.current.importedIdentifiers.size).toBe(1))
    rerender({ a: false })
    expect(result.current.state.status).toBe('idle'); expect(result.current.importedIdentifiers.size).toBe(0)
    rerender({ a: true }); await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2))
    rerender({ a: false }); expect(signal.aborted).toBe(true)
    await act(async () => resolveSecond([imported]))
    expect(result.current.importedIdentifiers.size).toBe(0)
  })
})
