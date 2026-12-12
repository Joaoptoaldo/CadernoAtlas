import { describe, expect, it } from 'vitest'
import {
  buildContestTopicTree,
  buildParentOptions,
  collectDescendantIds,
  collectProtectedTopicIds,
  suggestTopicOrdem,
} from '../../../src/CadernoAtlas.Web/src/features/contest-topics/contestTopicTree'

function topic(id, topicoPaiId, descricao, ordem = 0, status = 'Pendente') {
  return { id, disciplinaEditalId: 2, topicoPaiId, descricao, ordem, status }
}

// Lista plana como a API retorna (ordenada por TopicoPaiId, Ordem,
// Descricao): as raízes, com pai null, vêm depois dos filhos.
const topicos = [
  topic(3, 1, 'Controle concentrado', 0),
  topic(4, 1, 'Controle difuso', 1),
  topic(5, 2, 'Atos administrativos', 0),
  topic(1, null, 'Direito Constitucional', 0),
  topic(2, null, 'Direito Administrativo', 1),
]

describe('buildContestTopicTree', () => {
  it('retorna uma árvore vazia para uma lista vazia', () => {
    expect(buildContestTopicTree([])).toEqual([])
  })

  it('monta um único tópico principal sem filhos', () => {
    const tree = buildContestTopicTree([
      topic(1, null, 'Direito Constitucional'),
    ])

    expect(tree).toHaveLength(1)
    expect(tree[0].topic.descricao).toBe('Direito Constitucional')
    expect(tree[0].children).toEqual([])
  })

  it('agrupa subtópicos sob o tópico pai', () => {
    const tree = buildContestTopicTree(topicos)

    expect(tree.map((node) => node.topic.descricao)).toEqual([
      'Direito Constitucional',
      'Direito Administrativo',
    ])
    expect(
      tree[0].children.map((node) => node.topic.descricao),
    ).toEqual(['Controle concentrado', 'Controle difuso'])
    expect(
      tree[1].children.map((node) => node.topic.descricao),
    ).toEqual(['Atos administrativos'])
  })

  it('suporta hierarquia com três ou mais níveis', () => {
    const tree = buildContestTopicTree([
      topic(1, null, 'Direito Constitucional'),
      topic(2, 1, 'Controle de Constitucionalidade'),
      topic(3, 2, 'Controle concentrado'),
      topic(4, 3, 'ADI'),
    ])

    const nivel2 = tree[0].children[0]
    const nivel3 = nivel2.children[0]
    const nivel4 = nivel3.children[0]

    expect(nivel2.topic.descricao).toBe('Controle de Constitucionalidade')
    expect(nivel3.topic.descricao).toBe('Controle concentrado')
    expect(nivel4.topic.descricao).toBe('ADI')
    expect(nivel4.children).toEqual([])
  })

  it('preserva a ordem recebida entre irmãos, sem reordenar', () => {
    const tree = buildContestTopicTree([
      topic(1, null, 'Direito Constitucional', 0),
      topic(2, 1, 'Segundo na lista', 5),
      topic(3, 1, 'Primeiro na ordem', 1),
    ])

    expect(
      tree[0].children.map((node) => node.topic.descricao),
    ).toEqual(['Segundo na lista', 'Primeiro na ordem'])
  })

  it('mantém descrições iguais em ramos diferentes como nós distintos', () => {
    const tree = buildContestTopicTree([
      topic(1, null, 'Direito Constitucional'),
      topic(2, null, 'Direito Administrativo'),
      topic(3, 1, 'Princípios'),
      topic(4, 2, 'Princípios'),
    ])

    expect(tree[0].children[0].topic.id).toBe(3)
    expect(tree[1].children[0].topic.id).toBe(4)
  })

  it('trata tópico órfão, com pai fora da lista, como raiz visível', () => {
    const tree = buildContestTopicTree([
      topic(1, null, 'Direito Constitucional'),
      topic(2, 99, 'Órfão'),
      topic(3, 2, 'Filho do órfão'),
    ])

    expect(tree.map((node) => node.topic.descricao)).toEqual([
      'Direito Constitucional',
      'Órfão',
    ])
    expect(tree[1].children[0].topic.descricao).toBe('Filho do órfão')
  })

  it('não trava nem esconde tópicos quando os dados têm um ciclo', () => {
    const tree = buildContestTopicTree([
      topic(1, 2, 'Tópico A'),
      topic(2, 1, 'Tópico B'),
    ])

    const ids = []
    const visit = (node) => {
      ids.push(node.topic.id)
      node.children.forEach(visit)
    }
    tree.forEach(visit)

    expect(ids.sort()).toEqual([1, 2])
  })
})

describe('collectDescendantIds', () => {
  it('identifica todos os descendentes, em todos os níveis', () => {
    const lista = [
      topic(1, null, 'Direito Constitucional'),
      topic(2, 1, 'Controle de Constitucionalidade'),
      topic(3, 2, 'Controle concentrado'),
      topic(4, 2, 'Controle difuso'),
      topic(5, 1, 'Direitos Fundamentais'),
      topic(6, null, 'Direito Administrativo'),
    ]

    expect(collectDescendantIds(lista, 1)).toEqual(new Set([2, 3, 4, 5]))
    expect(collectDescendantIds(lista, 2)).toEqual(new Set([3, 4]))
    expect(collectDescendantIds(lista, 3)).toEqual(new Set())
    expect(collectDescendantIds(lista, 6)).toEqual(new Set())
  })
})

describe('buildParentOptions', () => {
  const lista = [
    topic(1, null, 'Direito Constitucional'),
    topic(2, 1, 'Controle de Constitucionalidade'),
    topic(3, 2, 'Controle concentrado'),
    topic(4, null, 'Direito Administrativo'),
    topic(5, 4, 'Princípios'),
    topic(6, 1, 'Princípios'),
  ]

  it('lista os candidatos com o caminho hierárquico', () => {
    expect(buildParentOptions(lista)).toEqual([
      { id: 1, path: 'Direito Constitucional' },
      { id: 2, path: 'Direito Constitucional › Controle de Constitucionalidade' },
      {
        id: 3,
        path: 'Direito Constitucional › Controle de Constitucionalidade › Controle concentrado',
      },
      { id: 6, path: 'Direito Constitucional › Princípios' },
      { id: 4, path: 'Direito Administrativo' },
      { id: 5, path: 'Direito Administrativo › Princípios' },
    ])
  })

  it('na edição, exclui o próprio tópico e seus descendentes', () => {
    const options = buildParentOptions(lista, 2)

    expect(options.map((option) => option.id)).toEqual([1, 6, 4, 5])
  })

  it('retorna lista vazia quando não há tópicos', () => {
    expect(buildParentOptions([])).toEqual([])
  })
})

describe('suggestTopicOrdem', () => {
  it('sugere 0 quando não há irmãos', () => {
    expect(suggestTopicOrdem([], null)).toBe(0)
    expect(suggestTopicOrdem(topicos, 5)).toBe(0)
  })

  it('sugere a maior ordem entre os irmãos mais um', () => {
    expect(suggestTopicOrdem(topicos, null)).toBe(2)
    expect(suggestTopicOrdem(topicos, 1)).toBe(2)
    expect(suggestTopicOrdem(topicos, 2)).toBe(1)
  })

  it('considera somente os irmãos do mesmo pai', () => {
    const lista = [
      topic(1, null, 'Raiz', 10),
      topic(2, 1, 'Filho', 3),
    ]

    expect(suggestTopicOrdem(lista, 1)).toBe(4)
    expect(suggestTopicOrdem(lista, null)).toBe(11)
  })

  it('mantém a sugestão dentro do limite de Int32', () => {
    const lista = [topic(1, null, 'No limite', 2_147_483_647)]

    expect(suggestTopicOrdem(lista, null)).toBe(2_147_483_647)
  })
})


describe('collectProtectedTopicIds', () => {
  it('inclui o tópico pendente e todos os descendentes', () => {
    expect([...collectProtectedTopicIds(topicos, [1])].sort()).toEqual([
      1, 3, 4,
    ])
  })

  it('faz a união das regiões de vários registros pendentes', () => {
    expect(
      [...collectProtectedTopicIds(topicos, [3, 2])].sort(),
    ).toEqual([2, 3, 5])
  })

  it('retorna vazio sem registros pendentes', () => {
    expect(collectProtectedTopicIds(topicos, []).size).toBe(0)
  })
})
