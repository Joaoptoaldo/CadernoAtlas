import { describe, expect, it, vi } from 'vitest'
import * as deletions from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainDeletions'
import * as edits from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainEdits'
import { eq, oc, uncertainAdapter } from '../contest-disciplines/contestTestHarness.jsx'

// Exclusões/edições incertas: mesma persistência; mudam chave e campo extra.
const { kinds, seed, fail, clearAll, restart, mount, corrupted, removeFailure, lateFailure, syncPersist, writeFailure } = uncertainAdapter({
  domain: 'Discipline', idField: 'disciplineId',
  kinds: [
    { mod: deletions, plural: 'Deletions', singular: 'Delete', extra: { ordem: 0 }, invalid: [],
      rec: { concursoId: 10, disciplineId: 1, disciplineName: 'Const', ordem: 0 }, isArgs: [10, 1] },
    { mod: edits, plural: 'Edits', singular: 'Edit',
      extra: { requested: { nome: 'Novo', ordem: 5 } }, isArgs: [10, 1],
      rec: { concursoId: 10, disciplineId: 1, disciplineName: 'Const', requested: { nome: 'Novo', ordem: 5 } },
      invalid: [{ concursoId: 10, disciplineId: 3, disciplineName: 'Lógico',
        requested: { nome: '   ', ordem: 2 }, operation: 'edit', timestamp: 1 }] },
  ],
})
const rec = (k, concursoId = 10, disciplineId = 1) =>
  ({ concursoId, disciplineId, disciplineName: 'Const', ...k.extra })
describe.each(kinds)('$plural incertas', (k) => {
  it('sincroniza, não duplica, isola, limpa só o reconciliado e restaura', () => {
    const { a, b } = syncPersist(k); eq([b.is(10, 1), b.hasAny], [true, true])
    a.register(rec(k, 10, 2), rec(k, 11, 1)); a.clear(10, 1)
    eq([a.list.map((r) => [r.concursoId, r.disciplineId]), a.is(10, 1), a.is(11, 1)],
      [[[10, 2], [11, 1]], false, true])
    clearAll(k); eq([b.list, b.hasAny, sessionStorage.getItem(k.key)], [[], false, null])
    // Restauração após remontar, descartando inválidos.
    seed(k, [{ ...rec(k), operation: k.operation, timestamp: 1 },
      { concursoId: 10, disciplineId: 2, operation: k.operation }, ...k.invalid, 'lixo'])
    const c = mount(k); eq([c.ids, c.unavailable], [[1], true])
  })
  it('falhas de persistência: memória, latch, corrompidos e aviso tardio', () => {
    writeFailure(k, { clearArgs: [10, 1], secondId: 2, thirdId: 3,
      assertFirst: (a) => eq([a.is(10, 1), a.is(11, 1)], [true, false]) })
    // Leitura falha: a lista vazia não é confiável.
    restart(); seed(k, [{ ...rec(k), operation: k.operation, timestamp: 1 }]); fail('getItem')
    const c = mount(k); eq([c.list, c.unavailable], [[], true])
    c.register(rec(k, 10, 2)); eq(c.ids, [2]); corrupted(k)
    removeFailure(k) // remoção falha: some da memória e não ressuscita nesta montagem
    // Leitura passa a falhar sem save: via consulta e via duplicado,
    // instâncias montadas são notificadas.
    lateFailure(k, (g, h) => eq([g.unavailable, h.unavailable, h.ids], [true, true, [1]]))
  })
})
