import { describe, expect, it, vi } from 'vitest'
import * as deletions from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainDeletions'
import * as edits from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainEdits'
import { eq, oc, uncertainAdapter } from '../contest-disciplines/contestTestHarness.jsx'

// Exclusões/edições incertas: mesma persistência, isolada por
// concurso + disciplina + tópico. Tipos: módulo, registro, inválidos.
const deletion = { concursoId: 10, disciplinaId: 2, topicoId: 1, descricao: 'Const', ordem: 0 }
const edit = { concursoId: 10, disciplinaId: 2, topicoId: 1, topicDescricao: 'Const',
  requested: { descricao: 'Novo', ordem: 0, topicoPaiId: null, status: 'Estudando' } }
const { kinds, seed, fail, clearAll, restart, mount, corrupted, removeFailure, lateFailure, syncPersist, writeFailure } = uncertainAdapter({
  domain: 'Topic', idField: 'topicoId',
  kinds: [
    { mod: deletions, plural: 'Deletions', singular: 'Delete', rec: deletion, isArgs: [10, 2, 1],
      invalid: [{ ...deletion, concursoId: '10' },
        { ...deletion, topicoId: 4, ordem: -1, operation: 'delete', timestamp: 1 }] },
    { mod: edits, plural: 'Edits', singular: 'Edit', rec: edit, isArgs: [10, 2, 1],
      invalid: [{ ...edit, topicoId: 2, operation: 'edit', timestamp: 1,
          requested: { ...edit.requested, status: 'X' } },
        { ...edit, topicoId: 3, operation: 'edit', timestamp: 1,
          requested: { ...edit.requested, ordem: -1 } }] },
  ],
})
describe.each(kinds)('$plural incertas de tópicos', (k) => {
  it('sincroniza, persiste, isola, limpa só o reconciliado e restaura', async () => {
    const { a } = syncPersist(k); a.register({ ...k.rec, topicoId: 3 }); eq(a.ids, [1, 3])
    eq([a.is(10, 2, 1), a.is(20, 2, 1), a.is(10, 3, 1), a.is(10, 2, 2)],
      [true, false, false, false])
    a.clear(10, 3, 1); eq(a.ids, [1, 3])
    a.clear(10, 2, 1); eq(a.ids, [3])
    // Restauração descartando inválidos e duplicados.
    restart(); const valid = { ...k.rec, operation: k.operation, timestamp: 1 }
    seed(k, [valid, { ...valid, timestamp: 2 }, ...k.invalid]); const restored = mount(k)
    // Inválidos/duplicados descartados sem marcar indisponibilidade:
    // comportamento atual de tópicos (disciplinas marcam). Fixado aqui.
    eq([restored.ids, restored.unavailable], [[1], false])
    // Sem cache em memória: a recuperação vem do sessionStorage.
    restart(); seed(k, [{ ...k.rec, operation: k.operation, timestamp: Date.now() }]); vi.resetModules()
    const fresh = await import(
      `../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertain${k.plural}.ts`)
    eq(mount(k, fresh).ids, [1])
  })
  it('leitura indisponível e storage corrompido: aviso e memória', () => {
    fail('getItem'); const a = mount(k); eq([a.ids, a.unavailable], [[], true])
    a.register(k.rec); eq([a.ids, a.is(10, 2, 1)], [[1], true]); corrupted(k)
  })
  it('gravação indisponível: proteção em memória e aviso', () => {
    writeFailure(k, { clearArgs: [10, 2, 1], secondId: 3, thirdId: 5,
      assertFirst: (a) => eq(a.is(10, 2, 1), true) })
    // Leitura passa a falhar sem save: sem notify na leitura, instâncias
    // montadas não veem o latch (disciplinas notificam); nova montagem
    // já nasce avisada. Comportamento atual fixado aqui.
    lateFailure(k, (g, h, mountLate) => {
      eq([g.unavailable, h.unavailable, h.ids], [false, false, [1]])
      const tardia = mountLate(k); eq([tardia.ids, tardia.unavailable], [[1], true]) })
    removeFailure(k) // remoção falha: some da memória e não ressuscita nesta montagem
  })
})

it('exclusões: existente não é novo; o seguinte tem timestamp maior', () => {
  const k = kinds[0]; const seededAt = Date.now(); seed(k, [{ ...deletion, operation: 'delete', timestamp: seededAt }])
  const a = mount(k); eq(a.register(deletion), { record: oc({ timestamp: seededAt }), isNew: false }); a.clear(10, 2, 1)
  const registration = a.register(deletion); eq(registration.isNew, true)
  expect(registration.record.timestamp).toBeGreaterThan(seededAt)
})
