import { describe, it } from 'vitest'
import * as deletions from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainDeletions'
import * as edits from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainEdits'
import { eq, uncertainAdapter } from '../contest-disciplines/contestTestHarness.jsx'
const deletion = { concursoId: 10, disciplinaId: 2, topicoId: 1, descricao: 'Const', ordem: 0 }
const edit = { concursoId: 10, disciplinaId: 2, topicoId: 1, topicDescricao: 'Const', requested: { descricao: 'Novo', ordem: 0, topicoPaiId: null, status: 'Estudando' } }
const badDel = (over) => ({ ...deletion, operation: 'delete', timestamp: 1, ...over })
const badEdit = (over) => ({ ...edit, operation: 'edit', timestamp: 1, ...over })
const { kinds, seed, fail, restart, mount, corrupted, removeFailure, lateFailure, syncPersist, writeFailure } = uncertainAdapter({ domain: 'Topic', idField: 'topicoId', kinds: [
  { mod: deletions, plural: 'Deletions', singular: 'Delete', rec: deletion, isArgs: [10, 2, 1], invalid: [badDel({ topicoId: 4, ordem: -1 })] },
  { mod: edits, plural: 'Edits', singular: 'Edit', rec: edit, isArgs: [10, 2, 1],
    invalid: [badEdit({ topicoId: 2, requested: { ...edit.requested, status: 'X' } })] }] })
describe.each(kinds)('$plural incertas de tópicos', (k) => {
  it('sincroniza, persiste, isola, limpa só o reconciliado e restaura', () => {
    const { a } = syncPersist(k); a.register({ ...k.rec, topicoId: 3 }); eq(a.ids, [1, 3])
    eq([a.is(10, 2, 1), a.is(10, 3, 1)], [true, false])
    a.clear(10, 3, 1); eq(a.ids, [1, 3]); a.clear(10, 2, 1); eq(a.ids, [3])
    restart(); const valid = { ...k.rec, operation: k.operation, timestamp: 1 }
    seed(k, [valid, { ...valid, timestamp: 2 }, ...k.invalid]); const restored = mount(k)
    eq([restored.ids, restored.unavailable], [[1], false]) }) // inválidos/duplicados sem marcar indisponibilidade
  it('leitura indisponível e storage corrompido: aviso e memória', () => {
    fail('getItem'); const a = mount(k); eq([a.ids, a.unavailable], [[], true])
    a.register(k.rec); eq([a.ids, a.is(10, 2, 1)], [[1], true]); corrupted(k) })
  it('gravação indisponível: proteção em memória e aviso', () => {
    writeFailure(k, { clearArgs: [10, 2, 1], secondId: 3, thirdId: 5, assertFirst: (a) => eq(a.is(10, 2, 1), true) })
    lateFailure(k, (g, h, mountLate) => {
      eq([g.unavailable, h.unavailable, h.ids], [false, false, [1]])
      const tardia = mountLate(k); eq([tardia.ids, tardia.unavailable], [[1], true]) })
    removeFailure(k) }) })
