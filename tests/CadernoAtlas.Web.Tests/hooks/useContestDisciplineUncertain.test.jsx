import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearAllUncertainDisciplineDeletions as clearDel,
  useContestDisciplineUncertainDeletions as useDel,
} from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainDeletions'
import {
  clearAllUncertainDisciplineEdits as clearEdit,
  useContestDisciplineUncertainEdits as useEdit,
} from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainEdits'

// Mesma API de persistência; mudam chave, nomes e campo extra.
const kinds = [
  ['exclusões incertas', useDel, clearDel, 'deletions', 'Deletions', 'Delete', { ordem: 0 }, 'delete', []],
  ['edições incertas', useEdit, clearEdit, 'edits', 'Edits', 'Edit',
    { requested: { nome: 'Constitucional Atualizado', ordem: 5 } }, 'edit',
    [{ concursoId: 10, disciplineId: 3, disciplineName: 'Lógico', requested: { nome: '   ', ordem: 2 }, operation: 'edit', timestamp: 1 }]],
].map(([name, use, clearAll, suffix, plural, singular, extra, operation, invalid]) => ({
  name, use, clearAll, plural, singular, extra, operation, invalid,
  key: `cadernoatlas:uncertain-discipline-${suffix}`,
}))
const rec = (k, concursoId = 10, disciplineId = 1) =>
  ({ concursoId, disciplineId, disciplineName: 'Constitucional', ...k.extra })
const mount = (k) => renderHook(() => k.use())
const list = (k, view) => view.result.current[`uncertain${k.plural}`]
const register = (k, view, ...records) => act(() => records.forEach((r) => view.result.current[`register${k.singular}Uncertain`](r)))
const clear = (k, view, concursoId, id) => act(() => view.result.current[`clear${k.singular}Uncertain`](concursoId, id))
const is = (k, view, concursoId, id) => view.result.current[`is${k.singular}Uncertain`](concursoId, id)
const has = (k, view) => view.result.current[`hasAny${k.singular}Uncertain`]
const stored = (k) => JSON.parse(sessionStorage.getItem(k.key))
const unavail = (view) => view.result.current.isPersistenceUnavailable
const failStorage = (method) => vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new Error('SecurityError') })
const ids = (k, view) => list(k, view).map((r) => r.disciplineId)
const reset = () => { kinds.forEach((k) => k.clearAll()); sessionStorage.clear() }
beforeEach(reset)
afterEach(() => { cleanup(); vi.restoreAllMocks(); reset(); vi.clearAllMocks() })

describe.each(kinds)('$name', (k) => {
  it('sincroniza sem duplicar; restaura, descarta inválidos, isola por concurso', () => {
    const a = mount(k); const b = mount(k); expect(list(k, a)).toEqual([]); register(k, a, rec(k))
    // A outra instância enxerga o registro.
    expect(list(k, b)).toEqual(list(k, a)); expect(list(k, b)).toEqual([expect.objectContaining({ ...rec(k), operation: k.operation })])
    expect(is(k, b, 10, 1)).toBe(true); expect(has(k, b)).toBe(true); expect(stored(k)).toHaveLength(1)
    register(k, b, rec(k)); expect(list(k, a)).toHaveLength(1) // duplicado
    clear(k, b, 10, 1); expect(list(k, a)).toEqual([]); expect(is(k, a, 10, 1)).toBe(false); expect(has(k, a)).toBe(false); expect(stored(k)).toEqual([])
    register(k, a, rec(k), rec(k, 10, 2)); expect(list(k, b)).toHaveLength(2)
    act(() => k.clearAll())
    expect(list(k, a)).toEqual([]); expect(list(k, b)).toEqual([]); expect(sessionStorage.getItem(k.key)).toBeNull()
    // Restauração após remontar, com inválidos no storage:
    sessionStorage.setItem(k.key, JSON.stringify([
      { ...rec(k), operation: k.operation, timestamp: 1 },
      { concursoId: 10, disciplineId: 2, operation: k.operation },
      ...k.invalid, 'lixo',
    ]))
    const c = mount(k)
    expect(list(k, c)).toEqual([expect.objectContaining({ concursoId: 10, disciplineId: 1 })]); expect(is(k, c, 11, 1)).toBe(false); c.unmount()
    const d = mount(k); expect(list(k, d)).toHaveLength(1); register(k, d, rec(k, 10, 2), rec(k, 11, 1)); expect(list(k, d)).toHaveLength(3)
    clear(k, d, 10, 1) // preserva as outras, inclusive de outro concurso
    expect(list(k, d)).toEqual([
      expect.objectContaining({ concursoId: 10, disciplineId: 2 }),
      expect.objectContaining({ concursoId: 11, disciplineId: 1 }),
    ])
    expect(is(k, d, 11, 1)).toBe(true)
  })
  it('falhas de persistência: indisponível, memória, latch e restauração', () => {
    const a = mount(k); const b = mount(k); expect(unavail(a)).toBe(false); expect(unavail(b)).toBe(false)
    // Gravação falha: registro em memória, sincronizado entre instâncias.
    failStorage('setItem'); register(k, a, rec(k))
    expect(ids(k, a)).toEqual([1]); expect(ids(k, b)).toEqual([1]); expect(unavail(a)).toBe(true); expect(unavail(b)).toBe(true)
    expect(sessionStorage.getItem(k.key)).toBeNull(); expect(is(k, a, 10, 1)).toBe(true); expect(is(k, a, 11, 1)).toBe(false)
    clear(k, a, 10, 1); expect(list(k, b)).toEqual([]) // remoção vale em memória
    register(k, a, rec(k), rec(k, 10, 2)); expect(ids(k, b)).toEqual([1, 2])
    // Latch: storage volta, mas não é relido nesta montagem.
    vi.restoreAllMocks(); register(k, a, rec(k, 10, 3)); expect(unavail(a)).toBe(true); expect(stored(k)).toHaveLength(3)
    sessionStorage.setItem(k.key, JSON.stringify([{ ...rec(k, 10, 9), operation: k.operation, timestamp: 1 }]))
    const c = mount(k); expect(ids(k, c)).toEqual([1, 2, 3]); expect(unavail(c)).toBe(true)
    cleanup(); reset() // nova montagem com storage ok restaura o normal
    const d = mount(k); expect(unavail(d)).toBe(false); expect(list(k, d)).toEqual([])
    register(k, d, rec(k)); expect(stored(k)).toHaveLength(1); expect(unavail(d)).toBe(false); cleanup(); reset()
    // Leitura falha: coleção vazia não é confiável.
    sessionStorage.setItem(k.key, JSON.stringify([{ ...rec(k), operation: k.operation, timestamp: 1 }]))
    failStorage('getItem'); const e = mount(k)
    expect(list(k, e)).toEqual([]); expect(unavail(e)).toBe(true)
    register(k, e, rec(k, 10, 2)); expect(ids(k, e)).toEqual([2]); expect(is(k, e, 10, 2)).toBe(true)
    vi.restoreAllMocks(); cleanup(); reset()
    // JSON corrompido, estrutura incompatível e registros inválidos.
    for (const raw of ['{quebrado', JSON.stringify({ pendente: true })]) {
      sessionStorage.setItem(k.key, raw); const f = mount(k)
      expect(list(k, f)).toEqual([]); expect(unavail(f)).toBe(true); cleanup(); reset()
    }
    sessionStorage.setItem(k.key, JSON.stringify([{ ...rec(k), operation: k.operation, timestamp: 1 }, 'lixo']))
    const g = mount(k); expect(ids(k, g)).toEqual([1]); expect(unavail(g)).toBe(true); cleanup(); reset()
    // Remoção falha: some da memória, latch fica e o antigo pode reaparecer.
    const h = mount(k); register(k, h, rec(k)); expect(unavail(h)).toBe(false)
    failStorage('removeItem'); act(() => k.clearAll())
    expect(list(k, h)).toEqual([]); expect(unavail(h)).toBe(true)
    vi.restoreAllMocks(); expect(sessionStorage.getItem(k.key)).not.toBeNull()
    const i = mount(k); expect(list(k, i)).toEqual([]); expect(unavail(i)).toBe(true) // não ressuscita nesta montagem
    cleanup(); reset(); const j = mount(k); expect(unavail(j)).toBe(false); expect(list(k, j)).toEqual([])
    cleanup(); reset()
    // Leitura passa a falhar no meio da montagem: a consulta de
    // proteção detecta e o indicador atualiza nas duas instâncias,
    // sem nenhum save.
    const l = mount(k); const m = mount(k); register(k, l, rec(k)); expect(unavail(l)).toBe(false); expect(unavail(m)).toBe(false)
    failStorage('getItem')
    act(() => { expect(is(k, l, 10, 1)).toBe(true) })
    expect(unavail(l)).toBe(true); expect(unavail(m)).toBe(true); expect(ids(k, m)).toEqual([1])
    vi.restoreAllMocks(); cleanup(); reset()
    // Idem via register duplicado (retorno antecipado sem save).
    const n = mount(k); const o = mount(k); register(k, n, rec(k)); expect(unavail(n)).toBe(false)
    failStorage('getItem'); register(k, n, rec(k))
    expect(unavail(n)).toBe(true); expect(unavail(o)).toBe(true); expect(ids(k, o)).toEqual([1])
    vi.restoreAllMocks()
  })
})
