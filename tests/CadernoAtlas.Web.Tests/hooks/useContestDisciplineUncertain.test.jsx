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
const reset = () => { kinds.forEach((k) => k.clearAll()); sessionStorage.clear() }
beforeEach(reset)
afterEach(() => { cleanup(); reset(); vi.clearAllMocks() })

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
})
