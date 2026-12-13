// @vitest-environment node
import { expect, it } from 'vitest'
const t = (id, topicoPaiId, descricao, ordem = 0) => ({ id, topicoPaiId, descricao, ordem })
import { buildContestTopicTree as build, buildParentOptions, collectDescendantIds, collectProtectedTopicIds, suggestTopicOrdem } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/contestTopicTree'
const topicos = [t(3, 1, 'Conc'), t(4, 1, 'Difuso', 1), t(5, 2, 'Atos'), t(1, null, 'Const'), t(2, null, 'Adm', 1)]
const shape = (nodes) => nodes.map((n) => [n.topic.id, shape(n.children)]), eq = (a, b) => expect(a).toEqual(b)
it('build: vazia/agrupamento/3+ níveis', () => {
  eq(build([]), []); eq(shape(build(topicos)), [[1, [[3, []], [4, []]]], [2, [[5, []]]]])
  eq(shape(build([t(1, null, 'A'), t(2, 1, 'B'), t(3, 2, 'C'), t(4, 3, 'D')])), [[1, [[2, [[3, [[4, []]]]]]]]]) })
it('descendentes/candidatos a pai/região protegida/ordem sugerida', () => {
  const lista = [t(1, null, 'Const'), t(2, 1, 'Ctrl'), t(3, 2, 'Conc'), t(4, null, 'Adm'), t(5, 4, 'Princ'), t(6, 1, 'Princ')]
  eq(collectDescendantIds(lista, 1), new Set([2, 3, 6])); eq(collectDescendantIds(lista, 3), new Set())
  eq(buildParentOptions(lista).map((o) => o.path), ['Const', 'Const › Ctrl', 'Const › Ctrl › Conc', 'Const › Princ', 'Adm', 'Adm › Princ'])
  eq(buildParentOptions(lista, 2).map((o) => o.id), [1, 6, 4, 5]) // sem o próprio nem descendentes
  eq(collectProtectedTopicIds(topicos, [1]), new Set([1, 3, 4])); eq(collectProtectedTopicIds(topicos, [3, 2]), new Set([2, 3, 5]))
  eq([suggestTopicOrdem([], null), suggestTopicOrdem(topicos, null)], [0, 2])
  eq(suggestTopicOrdem([t(1, null, 'Limite', 2_147_483_647)], null), 2_147_483_647) }) // teto Int32
