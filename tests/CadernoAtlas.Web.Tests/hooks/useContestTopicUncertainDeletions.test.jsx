import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAllUncertainTopicDeletions, useContestTopicUncertainDeletions }
  from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainDeletions'
import { clearAllUncertainTopicEdits, useContestTopicUncertainEdits }
  from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainEdits'
const eq=(a,b)=>expect(a).toEqual(b); const oc=(v)=>expect.objectContaining(v)
// Exclusões/edições incertas: mesma persistência; API deriva de X/Y
// (uncertainX, registerYUncertain, clearYUncertain, isYUncertain).
const delRecord={concursoId:10,disciplinaId:2,topicoId:1,descricao:'Const',ordem:0}
const editRecord={concursoId:10,disciplinaId:2,topicoId:1,topicDescricao:'Const',
  requested:{descricao:'Novo',ordem:0,topicoPaiId:null,status:'Estudando'}}
const kinds=[
  {nome:'exclusões',hook:useContestTopicUncertainDeletions,X:'Deletions',Y:'Delete',record:delRecord,
    invalid:[{...delRecord,concursoId:'10'},null,
      {...delRecord,topicoId:4,ordem:-1,operation:'delete',timestamp:1}],
    load:()=>import('../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainDeletions')},
  {nome:'edições',hook:useContestTopicUncertainEdits,X:'Edits',Y:'Edit',record:editRecord,
    invalid:[{...editRecord,topicoId:2,operation:'edit',timestamp:1,
        requested:{...editRecord.requested,status:'X'}},
      {...editRecord,topicoId:3,operation:'edit',timestamp:1,
        requested:{...editRecord.requested,ordem:-1}},'lixo'],
    load:()=>import('../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainEdits')},
].map((k)=>({...k,op:k.Y.toLowerCase(),key:`cadernoatlas:uncertain-topic-${k.X.toLowerCase()}`,
  list:`uncertain${k.X}`,register:`register${k.Y}Uncertain`,clearOne:`clear${k.Y}Uncertain`,
  is:`is${k.Y}Uncertain`,has:`hasAny${k.Y}Uncertain`,hookName:`useContestTopicUncertain${k.X}`}))
const clearAll=()=>{clearAllUncertainTopicDeletions();clearAllUncertainTopicEdits();sessionStorage.clear()}
beforeEach(clearAll); afterEach(()=>{cleanup();vi.restoreAllMocks();clearAll()})
const stored=(k)=>JSON.parse(sessionStorage.getItem(k.key)??'[]')
const seed=(k,records)=>sessionStorage.setItem(k.key,JSON.stringify(records))
function mount(k,hook=k.hook){const r=renderHook(()=>hook())
  return new Proxy(r,{get:(target,prop)=>prop in target?target[prop]:r.result.current[prop]})}
describe.each(kinds)('persistência de $nome incertas', (k) => {
  it('registra/persiste/não duplica/isola/limpa só reconciliado', () => {
    const m = mount(k); act(() => m[k.register](k.record))
    const expected = [oc({ ...k.record, operation: k.op })]; eq(m[k.list], expected); eq(stored(k), expected)
    cleanup(); clearAll(); {

    const m = mount(k)
    act(() => { m[k.register](k.record); m[k.register](k.record); m[k.register]({ ...k.record, topicoId: 3 }) })
    expect(m[k.list]).toHaveLength(2); expect(m[k.is](20, 2, 1)).toBe(false); expect(m[k.is](10, 3, 1)).toBe(false)
    expect(m[k.is](10, 2, 2)).toBe(false); act(() => m[k.clearOne](10, 3, 1)); expect(m[k.list]).toHaveLength(2)
    act(() => m[k.clearOne](10, 2, 1)); eq(m[k.list], [oc({ topicoId: 3 })])
    } })
  it('sincroniza/remonta/inválidos/deduplica/recarrega módulos', async () => {
    const first = mount(k); const second = mount(k)
    act(() => first[k.register](k.record)); expect(second[k.list]).toHaveLength(1)
    first.unmount(); second.unmount(); const third = mount(k); eq(third[k.list], [oc({ ...k.record, operation: k.op })])
    cleanup(); clearAll(); {

    const valid = { ...k.record, operation: k.op, timestamp: 1 }
    seed(k, [valid, { ...valid, timestamp: 2 }, ...k.invalid]); eq(mount(k)[k.list], [oc({ topicoId: 1 })])
    cleanup(); clearAll()
    seed(k, [{ ...k.record, operation: k.op, timestamp: Date.now() }]); vi.resetModules() // sem cache em memória
    const fresh = await k.load(); eq(mount(k, fresh[k.hookName])[k.list], [oc({ ...k.record, operation: k.op })])
    } })
  it('falha gravação/leitura: indisponível, registro em memória', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Quota') })
    const first = mount(k); const second = mount(k); act(() => first[k.register](k.record)); expect(first[k.list]).toHaveLength(1)
    expect(first.isPersistenceUnavailable).toBe(true); expect(second.isPersistenceUnavailable).toBe(true)
    vi.restoreAllMocks(); eq(stored(k), []); cleanup(); clearAll(); {

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Security') })
    const m = mount(k); expect(m.isPersistenceUnavailable).toBe(true); act(() => m[k.register](k.record))
    expect(m[k.list]).toHaveLength(1)
    } })
})
it('exclusões: novo registro, timestamp maior', () => {
  const k = kinds[0]; const seededTimestamp = Date.now()
  seed(k, [{ ...delRecord, operation: 'delete', timestamp: seededTimestamp }]); const m = mount(k); let registration
  act(() => { registration = m.registerDeleteUncertain(delRecord) })
  eq(registration, { record: oc({ timestamp: seededTimestamp }), isNew: false })
  act(() => m.clearDeleteUncertain(10, 2, 1)); act(() => { registration = m.registerDeleteUncertain(delRecord) })
  expect(registration.isNew).toBe(true); expect(registration.record.timestamp).toBeGreaterThan(seededTimestamp)
})
