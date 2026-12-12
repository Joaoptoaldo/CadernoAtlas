import type { ConcursoTopico } from './contestTopicTypes'

// Lógica pura da árvore de tópicos: transforma a lista plana retornada
// pela API em hierarquia e oferece consultas auxiliares para o painel e
// para o formulário. Sem HTTP e sem React — a árvore é sempre derivada
// da lista do servidor, nunca uma segunda fonte de verdade.

export interface ContestTopicNode {
  topic: ConcursoTopico
  children: ContestTopicNode[]
}

export interface ContestTopicParentOption {
  id: number
  path: string
}

const MAX_INT32 = 2_147_483_647

function groupChildrenByParent(
  topics: ConcursoTopico[],
): Map<number, ConcursoTopico[]> {
  const childrenByParent = new Map<number, ConcursoTopico[]>()

  for (const topic of topics) {
    if (topic.topicoPaiId === null) continue

    const siblings = childrenByParent.get(topic.topicoPaiId)

    if (siblings) {
      siblings.push(topic)
    } else {
      childrenByParent.set(topic.topicoPaiId, [topic])
    }
  }

  return childrenByParent
}

// Constrói a árvore preservando, em cada grupo de irmãos, a ordem
// relativa recebida da API (TopicoPaiId, Ordem, Descricao) — o frontend
// não inventa uma ordenação diferente.
//
// Dados inconsistentes não escondem tópicos nem travam a construção:
// - tópico cujo pai não está na lista (órfão) é tratado como raiz;
// - tópicos inalcançáveis a partir das raízes (ciclo nos dados) são
//   exibidos como raízes, com guarda de visitados contra recursão
//   infinita.
export function buildContestTopicTree(
  topics: ConcursoTopico[],
): ContestTopicNode[] {
  const knownIds = new Set(topics.map((topic) => topic.id))
  const childrenByParent = groupChildrenByParent(topics)
  const visited = new Set<number>()

  function buildNode(topic: ConcursoTopico): ContestTopicNode {
    visited.add(topic.id)

    const children = (childrenByParent.get(topic.id) ?? [])
      .filter((child) => !visited.has(child.id))
      .map(buildNode)

    return { topic, children }
  }

  const roots = topics.filter(
    (topic) =>
      topic.topicoPaiId === null || !knownIds.has(topic.topicoPaiId),
  )

  const tree = roots.map(buildNode)

  // Restaram tópicos fora das raízes: só acontece com ciclo nos dados.
  // Eles entram como raízes para continuarem visíveis e editáveis.
  for (const topic of topics) {
    if (!visited.has(topic.id)) {
      tree.push(buildNode(topic))
    }
  }

  return tree
}

// Todos os descendentes de um tópico (filhos, netos etc.), sem incluir
// o próprio tópico. Usado para excluir candidatos inválidos do seletor
// de pai na edição e para dimensionar a cascata da exclusão.
export function collectDescendantIds(
  topics: ConcursoTopico[],
  topicId: number,
): Set<number> {
  const childrenByParent = groupChildrenByParent(topics)
  const descendants = new Set<number>()
  const pending = [...(childrenByParent.get(topicId) ?? [])]

  while (pending.length > 0) {
    const current = pending.pop()

    if (!current || descendants.has(current.id)) continue

    descendants.add(current.id)
    pending.push(...(childrenByParent.get(current.id) ?? []))
  }

  return descendants
}

// Candidatos a tópico pai para o seletor do formulário, achatados na
// ordem de exibição da árvore e identificados pelo caminho hierárquico
// (ex.: "Direito Constitucional › Controle de Constitucionalidade"),
// para distinguir descrições iguais em ramos diferentes. Na edição,
// `excludeTopicId` remove o próprio tópico e seus descendentes, que
// formariam um ciclo. A opção "Nenhum (tópico principal)" é do
// formulário e não faz parte desta lista.
export function buildParentOptions(
  topics: ConcursoTopico[],
  excludeTopicId: number | null = null,
): ContestTopicParentOption[] {
  const excluded =
    excludeTopicId === null
      ? new Set<number>()
      : new Set([excludeTopicId, ...collectDescendantIds(topics, excludeTopicId)])

  const options: ContestTopicParentOption[] = []

  function visit(node: ContestTopicNode, ancestors: string[]): void {
    const path = [...ancestors, node.topic.descricao]

    if (!excluded.has(node.topic.id)) {
      options.push({ id: node.topic.id, path: path.join(' › ') })
    }

    for (const child of node.children) {
      visit(child, path)
    }
  }

  for (const root of buildContestTopicTree(topics)) {
    visit(root, [])
  }

  return options
}

// Ordem sugerida para um novo tópico: maior ordem entre os irmãos
// (mesmo topicoPaiId) + 1, 0 quando não há irmãos, limitada ao teto do
// Int32 do contrato. É só conveniência de interface — a API não exige
// ordem única.
export function suggestTopicOrdem(
  topics: ConcursoTopico[],
  topicoPaiId: number | null,
): number {
  const siblingOrdens = topics
    .filter((topic) => topic.topicoPaiId === topicoPaiId)
    .map((topic) => topic.ordem)

  if (siblingOrdens.length === 0) return 0

  return Math.min(Math.max(...siblingOrdens) + 1, MAX_INT32)
}

// Região da árvore protegida por exclusões incertas pendentes: cada
// tópico cuja exclusão não foi confirmada e todos os seus
// descendentes atuais, na união de todos os registros pendentes.
// Operações sobre essa região são bloqueadas porque a cascata do
// DELETE original ainda pode ser aplicada pelo servidor.
export function collectProtectedTopicIds(
  topics: ConcursoTopico[],
  pendingTopicIds: Iterable<number>,
): Set<number> {
  const protectedIds = new Set<number>()

  for (const topicId of pendingTopicIds) {
    protectedIds.add(topicId)

    for (const descendantId of collectDescendantIds(topics, topicId)) {
      protectedIds.add(descendantId)
    }
  }

  return protectedIds
}
