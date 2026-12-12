// @vitest-environment node
import { expect, it } from 'vitest'
import { buildContestTopicTree, buildParentOptions, collectDescendantIds,
collectProtectedTopicIds, suggestTopicOrdem }
from '../../../src/CadernoAtlas.Web/src/features/contest-topics/contestTopicTree'; const eq=(a,b)=>expect(a).toEqual(b)
// Lógica pura: sem DOM, sessionStorage ou RTL (pode rodar em node).
const t=(id,topicoPaiId,descricao,ordem=0)=>({id,disciplinaEditalId:2,topicoPaiId,descricao,ordem,status:'Pendente'})
// Como a API retorna: filhos antes das raízes.
const topicos=[t(3,1,'Conc'),t(4,1,'Difuso',1),t(5,2,'Atos'),t(1,null,'Const'),t(2,null,'Adm',1)]
const shape=(nodes)=>nodes.map((n)=>[n.topic.id,shape(n.children)])
const build=buildContestTopicTree
it('build: vazia/raiz/agrupamento/3+ níveis/ordem/iguais/órfão/ciclo', () => {
  eq(build([]), []); eq(shape(build([t(1, null, 'Só')])), [[1, []]])
  eq(shape(build(topicos)), [[1, [[3, []], [4, []]]], [2, [[5, []]]]])
  expect(shape(build([t(1, null, 'A'), t(2, 1, 'B'), t(3, 2, 'C'), t(4, 3, 'D')])))
    .toEqual([[1, [[2, [[3, [[4, []]]]]]]]])
  const irmaos = build([t(1, null, 'A'), t(2, 1, 'B', 5), t(3, 1, 'C', 1)])
  eq(irmaos[0].children.map((n) => n.topic.id), [2, 3]) // sem reordenar
  const iguais = build([t(1, null, 'A'), t(2, null, 'B'), t(3, 1, 'Princ'), t(4, 2, 'Princ')])
  eq([iguais[0].children[0].topic.id, iguais[1].children[0].topic.id], [3, 4])
  expect(shape(build([t(1, null, 'A'), t(2, 99, 'Órfão'), t(3, 2, 'Filho')])))
    .toEqual([[1, []], [2, [[3, []]]]])
  const ids = []; const visit = (n) => { ids.push(n.topic.id); n.children.forEach(visit) }
  build([t(1, 2, 'A'), t(2, 1, 'B')]).forEach(visit); eq(ids.sort(), [1, 2])
}); const lista = [t(1, null, 'Const'), t(2, 1, 'Ctrl'), t(3, 2, 'Conc'),
  t(4, null, 'Adm'), t(5, 4, 'Princ'), t(6, 1, 'Princ')]
it('descendentes/candidatos/região protegida', () => {
  eq(collectDescendantIds(lista, 1), new Set([2, 3, 6])); eq(collectDescendantIds(lista, 3), new Set()); {
  eq(buildParentOptions(lista), [
    { id: 1, path: 'Const' }, { id: 2, path: 'Const › Ctrl' },
    { id: 3, path: 'Const › Ctrl › Conc' }, { id: 6, path: 'Const › Princ' },
    { id: 4, path: 'Adm' }, { id: 5, path: 'Adm › Princ' },
  ]); eq(buildParentOptions(lista, 2).map((o) => o.id), [1, 6, 4, 5]); {
  eq(collectProtectedTopicIds(topicos, [1]), new Set([1, 3, 4]))
  eq(collectProtectedTopicIds(topicos, [3, 2]), new Set([2, 3, 5]))
  expect(collectProtectedTopicIds(topicos, []).size).toBe(0)
} } })
it.each([
['0 sem irmãos', [], null, 0], ['maior ordem das raízes + 1', topicos, null, 2], ['só mesmo pai', [t(1, null, 'Raiz', 10), t(2, 1, 'Filho', 3)], 1, 4],
['só mesmo pai (raiz)', [t(1, null, 'Raiz', 10), t(2, 1, 'Filho', 3)], null, 11],
['teto Int32', [t(1, null, 'Limite', 2_147_483_647)], null, 2_147_483_647],
])('suggestTopicOrdem: %s', (_n, lista, pai, esperado) => {
expect(suggestTopicOrdem(lista, pai)).toBe(esperado)
})
