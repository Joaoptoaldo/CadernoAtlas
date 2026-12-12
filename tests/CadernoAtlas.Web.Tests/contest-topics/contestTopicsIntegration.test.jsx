import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import ContestTopicsPanel from '../../../src/CadernoAtlas.Web/src/features/contest-topics/ContestTopicsPanel'
import { clearAllUncertainTopicDeletions } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainDeletions'
import { clearAllUncertainTopicEdits } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainEdits'

// Integração painel + hooks reais (sem mock de hooks), com fetch
// mockado, no molde de contestDisciplinesIntegration.test.jsx. Os
// testes unitários do painel mockam os dois hooks; aqui a costura
// entre painel, hook de consulta, hook de mutações e a árvore é
// exercida de verdade.

const listPath = '/api/concursos/10/disciplinas/2/topicos'

const contest = {
  id: 10,
  nome: 'Concurso Nacional Unificado',
  orgao: 'Ministério da Gestão',
  banca: 'Fundação Cesgranrio',
  numeroEdital: '01/2027',
  dataPublicacao: '2026-12-01',
  dataProva: '2027-03-15',
  criadoEm: '2026-12-11T12:00:00Z',
  origensExternas: [],
}

const discipline = {
  id: 2,
  concursoId: 10,
  nome: 'Direito Constitucional',
  ordem: 0,
}

const initialTopics = [
  {
    id: 1,
    disciplinaEditalId: 2,
    topicoPaiId: null,
    descricao: 'Controle de Constitucionalidade',
    ordem: 0,
    status: 'Estudando',
  },
  {
    id: 2,
    disciplinaEditalId: 2,
    topicoPaiId: 1,
    descricao: 'Controle concentrado',
    ordem: 0,
    status: 'Pendente',
  },
  {
    id: 3,
    disciplinaEditalId: 2,
    topicoPaiId: 2,
    descricao: 'Ação Direta de Inconstitucionalidade',
    ordem: 0,
    status: 'Pendente',
  },
  {
    id: 4,
    disciplinaEditalId: 2,
    topicoPaiId: 1,
    descricao: 'Controle difuso',
    ordem: 1,
    status: 'Revisar',
  },
  {
    id: 5,
    disciplinaEditalId: 2,
    topicoPaiId: null,
    descricao: 'Direitos Fundamentais',
    ordem: 1,
    status: 'Estudado',
  },
  {
    id: 6,
    disciplinaEditalId: 2,
    topicoPaiId: 5,
    descricao: 'Direitos individuais',
    ordem: 0,
    status: 'Pendente',
  },
]

const createdTopic = {
  id: 7,
  disciplinaEditalId: 2,
  topicoPaiId: null,
  descricao: 'Organização do Estado',
  ordem: 2,
  status: 'Pendente',
}

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  }
}

beforeEach(() => {
  clearAllUncertainTopicDeletions()
  clearAllUncertainTopicEdits()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  clearAllUncertainTopicDeletions()
  clearAllUncertainTopicEdits()
  sessionStorage.clear()
  vi.clearAllMocks()
})

describe('ContestTopicsPanel — integração com hooks reais', () => {
  it('cadastro confirmado com falha de sincronização fecha o formulário ao atualizar a lista sem repetir o POST', async () => {
    let listCalls = 0
    let postCalls = 0
    let postedBody = null

    // Chamadas GET à lista, em ordem: 1 = carregamento inicial;
    // 2 = consulta inicial do cadastro; 3 = atualização da lista
    // após o POST (falha de rede); 4 em diante = nova consulta
    // após "Atualizar lista", já com o tópico criado.
    const fetchMock = vi.fn(async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url
      const method = init.method ?? 'GET'

      if (url === listPath && method === 'GET') {
        listCalls += 1

        if (listCalls === 3) {
          throw new TypeError('Failed to fetch')
        }

        const data =
          listCalls >= 4 ? [...initialTopics, createdTopic] : initialTopics

        return jsonResponse(data)
      }

      if (url === listPath && method === 'POST') {
        postCalls += 1
        postedBody = JSON.parse(init.body)
        return jsonResponse(createdTopic, 201)
      }

      throw new Error(`fetch não esperado: ${method} ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)

    render(
      <ContestTopicsPanel
        contest={contest}
        discipline={discipline}
        onBack={vi.fn()}
      />,
    )

    await screen.findByText('Controle de Constitucionalidade')
    expect(listCalls).toBe(1)

    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar tópico' }))

    const form = within(
      screen.getByRole('form', {
        name: 'Formulário de cadastro de tópico',
      }),
    )

    fireEvent.change(form.getByLabelText('Descrição do tópico'), {
      target: { value: 'Organização do Estado' },
    })

    fireEvent.click(form.getByRole('button', { name: 'Cadastrar tópico' }))

    expect(
      await screen.findByText(
        'Operação realizada, mas a lista não foi atualizada',
      ),
    ).toBeInTheDocument()

    expect(postCalls).toBe(1)
    expect(postedBody).toEqual({
      descricao: 'Organização do Estado',
      ordem: 2,
      topicoPaiId: null,
      status: 'Pendente',
    })
    expect(listCalls).toBe(3)

    // Antes da atualização, o formulário continua aberto com os
    // valores enviados — é a atualização que deve fechá-lo (B1).
    expect(
      screen.getByRole('form', {
        name: 'Formulário de cadastro de tópico',
      }),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Atualizar lista' }))

    await waitFor(() => {
      expect(
        screen.queryByRole('form', {
          name: 'Formulário de cadastro de tópico',
        }),
      ).not.toBeInTheDocument()
    })

    expect(await screen.findByText('Organização do Estado')).toBeInTheDocument()
    expect(postCalls).toBe(1)
    expect(listCalls).toBe(4)
  })

  it('exclusão do pai reflete a cascata após recarregar, com um único DELETE', async () => {
    let listCalls = 0
    const deleteUrls = []

    // Após o DELETE do pai, o backend remove os descendentes em
    // cascata: a lista recarregada só traz o outro ramo.
    const remainingTopics = initialTopics.filter(
      (topic) => topic.id === 5 || topic.id === 6,
    )

    const fetchMock = vi.fn(async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url
      const method = init.method ?? 'GET'

      if (url === listPath && method === 'GET') {
        listCalls += 1
        return jsonResponse(listCalls === 1 ? initialTopics : remainingTopics)
      }

      if (method === 'DELETE') {
        deleteUrls.push(url)
        return jsonResponse(null, 204)
      }

      throw new Error(`fetch não esperado: ${method} ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)

    render(
      <ContestTopicsPanel
        contest={contest}
        discipline={discipline}
        onBack={vi.fn()}
      />,
    )

    await screen.findByText('Ação Direta de Inconstitucionalidade')

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Excluir tópico Controle de Constitucionalidade',
      }),
    )

    const dialog = screen.getByRole('dialog')
    expect(
      within(dialog).getByText(
        /Os 3 subtópicos descendentes também serão excluídos/,
      ),
    ).toBeInTheDocument()

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Excluir tópico' }),
    )

    await waitFor(() => {
      expect(
        screen.queryByText('Controle de Constitucionalidade'),
      ).not.toBeInTheDocument()
    })

    expect(
      screen.queryByText('Ação Direta de Inconstitucionalidade'),
    ).not.toBeInTheDocument()
    expect(screen.getByText('Direitos Fundamentais')).toBeInTheDocument()
    expect(screen.getByText('Direitos individuais')).toBeInTheDocument()

    // Um DELETE só, no pai: descendentes nunca são excluídos
    // individualmente pelo frontend.
    expect(deleteUrls).toEqual([`${listPath}/1`])
  })

  it('exclusão incerta reconcilia com 404 e atualiza a lista sem repetir o DELETE', async () => {
    let listCalls = 0
    let deleteCalls = 0
    let individualCalls = 0

    const remainingTopics = initialTopics.filter(
      (topic) => topic.id !== 5 && topic.id !== 6,
    )

    const fetchMock = vi.fn(async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url
      const method = init.method ?? 'GET'

      if (url === listPath && method === 'GET') {
        listCalls += 1
        return jsonResponse(listCalls === 1 ? initialTopics : remainingTopics)
      }

      if (url === `${listPath}/5` && method === 'DELETE') {
        deleteCalls += 1
        throw new TypeError('Failed to fetch')
      }

      if (url === `${listPath}/5` && method === 'GET') {
        individualCalls += 1
        return jsonResponse({ message: 'Tópico não encontrado.' }, 404)
      }

      throw new Error(`fetch não esperado: ${method} ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)

    render(
      <ContestTopicsPanel
        contest={contest}
        discipline={discipline}
        onBack={vi.fn()}
      />,
    )

    await screen.findByText('Direitos Fundamentais')

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Excluir tópico Direitos Fundamentais',
      }),
    )

    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Excluir tópico',
      }),
    )

    expect(
      await screen.findByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
    expect(deleteCalls).toBe(1)

    // Voltar é navegação, não mutação: liberado durante a
    // exclusão incerta, com a pendência persistida.
    expect(
      screen.getByRole('button', { name: 'Voltar às disciplinas' }),
    ).toBeEnabled()

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direitos Fundamentais',
      }),
    )

    await waitFor(() => {
      expect(screen.queryByText('Direitos Fundamentais')).not.toBeInTheDocument()
    })

    expect(screen.queryByText('Direitos individuais')).not.toBeInTheDocument()
    expect(
      screen.getByText('Controle de Constitucionalidade'),
    ).toBeInTheDocument()
    expect(individualCalls).toBe(1)
    expect(deleteCalls).toBe(1)
    expect(
      screen.getByRole('button', { name: 'Voltar às disciplinas' }),
    ).toBeEnabled()
  })

  it('exclusão incerta permite operação independente, sair e retornar com a pendência restaurada', async () => {
    let deleteCalls = 0
    let postCalls = 0
    let created = false

    const fetchMock = vi.fn(async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url
      const method = init.method ?? 'GET'

      if (url === listPath && method === 'GET') {
        return jsonResponse(
          created ? [...initialTopics, createdTopic] : initialTopics,
        )
      }

      if (url === listPath && method === 'POST') {
        postCalls += 1
        created = true
        return jsonResponse(createdTopic, 201)
      }

      if (url === `${listPath}/5` && method === 'DELETE') {
        deleteCalls += 1
        throw new TypeError('Failed to fetch')
      }

      if (url === `${listPath}/5` && method === 'GET') {
        return jsonResponse(initialTopics[4])
      }

      throw new Error(`fetch não esperado: ${method} ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)

    const onBack = vi.fn()
    const firstRender = render(
      <ContestTopicsPanel
        contest={contest}
        discipline={discipline}
        onBack={onBack}
      />,
    )

    await screen.findByText('Direitos Fundamentais')

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Excluir tópico Direitos Fundamentais',
      }),
    )
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Excluir tópico',
      }),
    )

    expect(
      await screen.findByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()

    // Operação independente: cadastrar tópico principal.
    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar tópico' }))

    const form = within(
      screen.getByRole('form', {
        name: 'Formulário de cadastro de tópico',
      }),
    )
    fireEvent.change(form.getByLabelText('Descrição do tópico'), {
      target: { value: 'Organização do Estado' },
    })
    fireEvent.click(form.getByRole('button', { name: 'Cadastrar tópico' }))

    expect(
      await screen.findByText('Organização do Estado'),
    ).toBeInTheDocument()
    expect(postCalls).toBe(1)

    // O aviso da exclusão pendente permanece visível após o sucesso.
    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()

    // Sair é permitido; a pendência fica persistida.
    const backButton = screen.getByRole('button', {
      name: 'Voltar às disciplinas',
    })
    expect(backButton).toBeEnabled()
    fireEvent.click(backButton)
    expect(onBack).toHaveBeenCalledTimes(1)

    firstRender.unmount()

    // Ao retornar, a pendência é restaurada e, antes da consulta,
    // as mutações dependentes da árvore ficam bloqueadas.
    render(
      <ContestTopicsPanel
        contest={contest}
        discipline={discipline}
        onBack={vi.fn()}
      />,
    )

    expect(
      await screen.findByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Cadastrar tópico' }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Voltar às disciplinas' }),
    ).toBeEnabled()

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direitos Fundamentais',
      }),
    )

    // GET 200: registro mantido, sem repetir DELETE, e as
    // operações independentes são liberadas.
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Cadastrar tópico' }),
      ).toBeEnabled()
    })
    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
    expect(deleteCalls).toBe(1)
  })
})
