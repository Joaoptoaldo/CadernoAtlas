import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { MutationSyncError as SharedMutationSyncError } from '../../../src/CadernoAtlas.Web/src/features/shared/mutationOutcome'

const mocks = vi.hoisted(() => ({
  useContestTopics: vi.fn(),
  useContestTopicMutations: vi.fn(),
}))

vi.mock(
  '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopics',
  () => ({
    useContestTopics: mocks.useContestTopics,
  }),
)

vi.mock(
  '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicMutations',
  () => ({
    useContestTopicMutations: mocks.useContestTopicMutations,
  }),
)

import ContestTopicsPanel from '../../../src/CadernoAtlas.Web/src/features/contest-topics/ContestTopicsPanel'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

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

// Lista plana como a API retorna; a árvore tem três níveis:
// Controle de Constitucionalidade > Controle concentrado > ADI.
const topicos = [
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

const idleMutationState = { status: 'idle' }

function makeState(overrides = {}) {
  return {
    status: 'success',
    data: topicos,
    error: null,
    ...overrides,
  }
}

function makeMutations(overrides = {}) {
  return {
    state: idleMutationState,
    isSubmitting: false,
    isReconciling: false,
    uncertainDeletions: [],
    deleteReconciliationResults: {},
    deleteResolutionInProgress: null,
    unverifiedDeletionIds: [],
    uncertainEdits: [],
    isDeletePersistenceUnavailable: false,
    isEditPersistenceUnavailable: false,
    isReleasingDeleteTracking: false,
    editReconciliationResults: {},
    editResolutionInProgress: null,
    createTopic: vi.fn().mockResolvedValue(undefined),
    updateTopic: vi.fn().mockResolvedValue(undefined),
    deleteTopic: vi.fn().mockResolvedValue(undefined),
    reconcile: vi.fn().mockResolvedValue(null),
    reconcileDelete: vi.fn().mockResolvedValue({ status: 'deleted' }),
    reconcileEdit: vi.fn().mockResolvedValue({ status: 'missing' }),
    releaseDeleteTracking: vi.fn(),
    acceptPossibleMatch: vi.fn().mockReturnValue(null),
    reset: vi.fn(),
    ...overrides,
  }
}

function renderPanel({
  listState = makeState(),
  mutations = makeMutations(),
} = {}) {
  const onRetry = vi.fn()
  const onBack = vi.fn()

  mocks.useContestTopics.mockReturnValue({
    state: listState,
    retry: onRetry,
  })

  mocks.useContestTopicMutations.mockReturnValue(mutations)

  const view = render(
    <ContestTopicsPanel
      contest={contest}
      discipline={discipline}
      onBack={onBack}
    />,
  )

  return { onRetry, onBack, mutations, rerender: view.rerender }
}

function openCreateForm() {
  fireEvent.click(screen.getByRole('button', { name: 'Cadastrar tópico' }))

  return within(
    screen.getByRole('form', { name: 'Formulário de cadastro de tópico' }),
  )
}

describe('ContestTopicsPanel', () => {
  it('consulta os tópicos do concurso e da disciplina selecionados', () => {
    renderPanel()

    expect(mocks.useContestTopics).toHaveBeenCalledWith({
      concursoId: 10,
      disciplinaId: 2,
      active: true,
    })
  })

  it('exibe concurso, disciplina, título e contador de tópicos', () => {
    renderPanel()

    expect(
      screen.getByRole('heading', { name: 'Tópicos do edital' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Concurso Nacional Unificado')).toBeInTheDocument()
    expect(screen.getByText('Direito Constitucional')).toBeInTheDocument()
    expect(screen.getByText('6')).toBeInTheDocument()
  })

  it('exibe a árvore com três níveis, ordem e status de cada tópico', () => {
    renderPanel()

    expect(screen.getByText('Controle de Constitucionalidade')).toBeInTheDocument()
    expect(screen.getByText('Controle concentrado')).toBeInTheDocument()
    expect(screen.getByText('Controle difuso')).toBeInTheDocument()
    expect(screen.getByText('Direitos Fundamentais')).toBeInTheDocument()
    expect(screen.getByText('Direitos individuais')).toBeInTheDocument()

    // Status comunicado em texto, não só por cor.
    expect(screen.getByText('Estudando')).toBeInTheDocument()
    expect(screen.getByText('Revisar')).toBeInTheDocument()
    expect(screen.getByText('Estudado')).toBeInTheDocument()

    // Aninhamento real: a ADI está dentro do item do pai, que está
    // dentro do item da raiz.
    const adiItem = screen
      .getByText('Ação Direta de Inconstitucionalidade')
      .closest('li')
    const concentradoItem = adiItem.parentElement.closest('li')
    const raizItem = concentradoItem.parentElement.closest('li')

    expect(
      within(concentradoItem).getByText('Controle concentrado'),
    ).toBeInTheDocument()
    expect(
      within(raizItem).getByText('Controle de Constitucionalidade'),
    ).toBeInTheDocument()
  })

  it('preserva a ordem dos irmãos como recebida, sem reordenar', () => {
    const foraDeOrdem = [
      topicos[3], // Controle difuso (ordem 1) antes do irmão
      topicos[1], // Controle concentrado (ordem 0)
      topicos[0],
      topicos[2],
      topicos[4],
      topicos[5],
    ]

    renderPanel({ listState: makeState({ data: foraDeOrdem }) })

    const raizItem = screen
      .getByText('Controle de Constitucionalidade')
      .closest('li')
    const filhos = within(raizItem)
      .getAllByText(/Controle (concentrado|difuso)/)
      .map((element) => element.textContent)

    expect(filhos).toEqual(['Controle difuso', 'Controle concentrado'])
  })

  it('apresenta um estado vazio quando a disciplina não tem tópicos', () => {
    renderPanel({ listState: makeState({ data: [] }) })

    expect(screen.getByText('Nenhum tópico cadastrado')).toBeInTheDocument()
    expect(screen.getByText('0')).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', { name: 'Cadastrar primeiro tópico' }),
    )

    expect(
      screen.getByRole('form', { name: 'Formulário de cadastro de tópico' }),
    ).toBeInTheDocument()
  })

  it('apresenta carregamento inicial', () => {
    renderPanel({
      listState: makeState({ status: 'loading', data: null }),
    })

    expect(screen.getByRole('status')).toHaveTextContent(
      'Carregando tópicos...',
    )
    expect(
      screen.getByRole('button', { name: 'Cadastrar tópico' }),
    ).toBeDisabled()
  })

  it('apresenta erro e permite tentar novamente', () => {
    const { onRetry } = renderPanel({
      listState: makeState({
        status: 'error',
        data: null,
        error:
          'A disciplina selecionada não foi encontrada. Verifique a lista de disciplinas e tente novamente.',
      }),
    })

    expect(
      screen.getByText('Não foi possível carregar os tópicos'),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/A disciplina selecionada não foi encontrada/),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }))

    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('mantém os dados visíveis durante a atualização da lista', () => {
    renderPanel({ listState: makeState({ status: 'loading' }) })

    expect(screen.getByText('Controle de Constitucionalidade')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Atualizando lista de tópicos...',
    )
  })

  it('mantém os dados visíveis após falha da atualização', () => {
    renderPanel({
      listState: makeState({
        status: 'error',
        error: 'Falha ao atualizar tópicos.',
      }),
    })

    expect(screen.getByText('Controle de Constitucionalidade')).toBeInTheDocument()
    expect(screen.getByText('A lista pode estar desatualizada')).toBeInTheDocument()
  })

  it('volta às disciplinas ao clicar no botão de retorno', () => {
    const { onBack } = renderPanel()

    fireEvent.click(
      screen.getByRole('button', { name: 'Voltar às disciplinas' }),
    )

    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('cadastra um tópico principal com ordem sugerida e status Pendente', async () => {
    const { onRetry, mutations } = renderPanel()

    const form = openCreateForm()

    expect(form.getByLabelText('Tópico pai')).toHaveValue('')
    // Raízes têm ordem 0 e 1: a sugestão é 2.
    expect(form.getByLabelText('Ordem de apresentação')).toHaveValue(2)
    expect(form.getByLabelText('Status de estudo')).toHaveValue('Pendente')

    fireEvent.change(form.getByLabelText('Descrição do tópico'), {
      target: { value: 'Organização do Estado' },
    })

    fireEvent.click(form.getByRole('button', { name: 'Cadastrar tópico' }))

    await waitFor(() => {
      expect(mutations.createTopic).toHaveBeenCalledWith({
        descricao: 'Organização do Estado',
        ordem: 2,
        topicoPaiId: null,
        status: 'Pendente',
      })
    })

    await waitFor(() => {
      expect(
        screen.queryByRole('form', {
          name: 'Formulário de cadastro de tópico',
        }),
      ).not.toBeInTheDocument()
    })

    expect(onRetry).toHaveBeenCalled()
  })

  it('adiciona subtópico com o pai pré-selecionado e ordem dos irmãos', async () => {
    const { mutations } = renderPanel()

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Adicionar subtópico a Direitos Fundamentais',
      }),
    )

    const form = within(
      screen.getByRole('form', { name: 'Formulário de cadastro de tópico' }),
    )

    expect(form.getByLabelText('Tópico pai')).toHaveValue('5')
    // O único irmão (Direitos individuais) tem ordem 0: sugestão 1.
    expect(form.getByLabelText('Ordem de apresentação')).toHaveValue(1)

    fireEvent.change(form.getByLabelText('Descrição do tópico'), {
      target: { value: 'Direitos sociais' },
    })

    fireEvent.click(form.getByRole('button', { name: 'Cadastrar tópico' }))

    await waitFor(() => {
      expect(mutations.createTopic).toHaveBeenCalledWith({
        descricao: 'Direitos sociais',
        ordem: 1,
        topicoPaiId: 5,
        status: 'Pendente',
      })
    })
  })

  it('distingue ações de tópicos com a mesma descrição pelo caminho', () => {
    renderPanel({
      listState: makeState({
        data: [
          {
            id: 1,
            disciplinaEditalId: 2,
            topicoPaiId: null,
            descricao: 'Controle de Constitucionalidade',
            ordem: 0,
            status: 'Pendente',
          },
          {
            id: 2,
            disciplinaEditalId: 2,
            topicoPaiId: 1,
            descricao: 'Princípios',
            ordem: 0,
            status: 'Pendente',
          },
          {
            id: 3,
            disciplinaEditalId: 2,
            topicoPaiId: null,
            descricao: 'Direitos Fundamentais',
            ordem: 1,
            status: 'Pendente',
          },
          {
            id: 4,
            disciplinaEditalId: 2,
            topicoPaiId: 3,
            descricao: 'Princípios',
            ordem: 0,
            status: 'Pendente',
          },
        ],
      }),
    })

    expect(
      screen.getByRole('button', {
        name: 'Editar tópico Controle de Constitucionalidade › Princípios',
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: 'Editar tópico Direitos Fundamentais › Princípios',
      }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Editar tópico Princípios' }),
    ).not.toBeInTheDocument()
  })

  it('edita um tópico sem oferecer ele mesmo ou descendentes como pai', async () => {
    const { onRetry, mutations } = renderPanel()

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Editar tópico Controle de Constitucionalidade › Controle concentrado',
      }),
    )

    const form = within(
      screen.getByRole('form', { name: 'Formulário de edição de tópico' }),
    )

    expect(form.getByLabelText('Descrição do tópico')).toHaveValue(
      'Controle concentrado',
    )
    expect(form.getByLabelText('Tópico pai')).toHaveValue('1')
    expect(form.getByLabelText('Status de estudo')).toHaveValue('Pendente')

    const opcoes = within(form.getByLabelText('Tópico pai'))
      .getAllByRole('option')
      .map((option) => option.textContent)

    expect(opcoes).toEqual([
      'Nenhum (tópico principal)',
      'Controle de Constitucionalidade',
      'Controle de Constitucionalidade › Controle difuso',
      'Direitos Fundamentais',
      'Direitos Fundamentais › Direitos individuais',
    ])

    fireEvent.change(form.getByLabelText('Status de estudo'), {
      target: { value: 'Estudando' },
    })

    fireEvent.click(form.getByRole('button', { name: 'Salvar alterações' }))

    await waitFor(() => {
      expect(mutations.updateTopic).toHaveBeenCalledWith(
        2,
        {
          descricao: 'Controle concentrado',
          ordem: 0,
          topicoPaiId: 1,
          status: 'Estudando',
        },
        'Controle concentrado',
      )
    })

    expect(onRetry).toHaveBeenCalled()
  })

  it('pede confirmação da exclusão com a quantidade de descendentes', async () => {
    const { onRetry, mutations } = renderPanel()

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Excluir tópico Controle de Constitucionalidade',
      }),
    )

    const dialog = screen.getByRole('dialog')

    expect(
      within(dialog).getByRole('heading', { name: 'Excluir tópico' }),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText(/Excluir “Controle de Constitucionalidade”\?/),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText(/irreversível pela interface/),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText(
        /Os 3 subtópicos descendentes também serão excluídos/,
      ),
    ).toBeInTheDocument()

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Excluir tópico' }),
    )

    await waitFor(() => {
      expect(mutations.deleteTopic).toHaveBeenCalledWith(topicos[0])
    })

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    expect(onRetry).toHaveBeenCalled()
  })

  it('cancela a exclusão sem chamar o DELETE', () => {
    const { mutations } = renderPanel()

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Excluir tópico Direitos Fundamentais',
      }),
    )

    const dialog = screen.getByRole('dialog')

    expect(
      within(dialog).getByText(
        /O subtópico descendente também será excluído/,
      ),
    ).toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))

    expect(mutations.deleteTopic).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('exibe o erro da exclusão e permite dispensar o aviso', () => {
    const { mutations } = renderPanel({
      mutations: makeMutations({
        state: {
          status: 'error',
          mode: 'delete',
          message: 'Falha ao excluir o tópico.',
        },
      }),
    })

    expect(
      screen.getByText('Não foi possível excluir o tópico'),
    ).toBeInTheDocument()
    expect(screen.getByText('Falha ao excluir o tópico.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Entendi' }))

    expect(mutations.reset).toHaveBeenCalled()
  })

  it('exibe a exclusão incerta e permite reconciliar pela consulta individual', async () => {
    const { onRetry, onBack, mutations } = renderPanel({
      mutations: makeMutations({
        uncertainDeletions: [
          {
            concursoId: 10,
            disciplinaId: 2,
            topicoId: 1,
            descricao: 'Controle de Constitucionalidade',
            ordem: 0,
            operation: 'delete',
            timestamp: Date.now(),
          },
        ],
      }),
    })

    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        /Exclusão de “Controle de Constitucionalidade” não confirmada/,
      ),
    ).toBeInTheDocument()

    // Voltar é navegação: liberado durante a exclusão incerta.
    const backButton = screen.getByRole('button', {
      name: 'Voltar às disciplinas',
    })
    expect(backButton).toBeEnabled()

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Controle de Constitucionalidade',
      }),
    )

    await waitFor(() => {
      expect(mutations.reconcileDelete).toHaveBeenCalledWith(1)
    })

    expect(onRetry).toHaveBeenCalled()
    expect(onBack).not.toHaveBeenCalled()
  })

  it('exibe a falha de sincronização e permite somente atualizar a lista', () => {
    const { onRetry, mutations } = renderPanel({
      mutations: makeMutations({
        state: {
          status: 'sync-failed',
          mode: 'create',
          message:
            'O tópico foi cadastrado, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
        },
      }),
    })

    expect(
      screen.getByText('Operação realizada, mas a lista não foi atualizada'),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/A operação não será repetida/),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Atualizar lista' }))

    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(mutations.reset).toHaveBeenCalled()
  })

  it('fecha o formulário de cadastro após atualizar a lista em falha de sincronização', async () => {
    const createTopic = vi.fn().mockRejectedValue(
      new SharedMutationSyncError(
        'O tópico foi cadastrado, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
      ),
    )
    const onRetry = vi.fn()
    const onBack = vi.fn()

    mocks.useContestTopics.mockReturnValue({
      state: makeState(),
      retry: onRetry,
    })

    mocks.useContestTopicMutations.mockReturnValue(
      makeMutations({ createTopic }),
    )

    const { rerender } = render(
      <ContestTopicsPanel
        contest={contest}
        discipline={discipline}
        onBack={onBack}
      />,
    )

    const form = openCreateForm()

    fireEvent.change(form.getByLabelText('Descrição do tópico'), {
      target: { value: 'Organização do Estado' },
    })

    fireEvent.click(form.getByRole('button', { name: 'Cadastrar tópico' }))

    await waitFor(() => {
      expect(createTopic).toHaveBeenCalledTimes(1)
    })

    expect(
      screen.getByRole('form', { name: 'Formulário de cadastro de tópico' }),
    ).toBeInTheDocument()

    const syncFailedMutations = makeMutations({
      state: {
        status: 'sync-failed',
        mode: 'create',
        message:
          'O tópico foi cadastrado, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
      },
      createTopic,
    })

    mocks.useContestTopicMutations.mockReturnValue(syncFailedMutations)

    rerender(
      <ContestTopicsPanel
        contest={contest}
        discipline={discipline}
        onBack={onBack}
      />,
    )

    expect(
      screen.getByText('Operação realizada, mas a lista não foi atualizada'),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Atualizar lista' }))

    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(syncFailedMutations.reset).toHaveBeenCalled()
    expect(
      screen.queryByRole('form', {
        name: 'Formulário de cadastro de tópico',
      }),
    ).not.toBeInTheDocument()
    expect(createTopic).toHaveBeenCalledTimes(1)
  })

  it('exibe o aviso de não encontrado e permite atualizar a lista', () => {
    const { onRetry, mutations } = renderPanel({
      mutations: makeMutations({
        state: {
          status: 'not-found',
          message:
            'A disciplina selecionada não foi encontrada. Atualize a lista de disciplinas.',
        },
      }),
    })

    expect(screen.getByText('Não encontrado')).toBeInTheDocument()
    expect(
      screen.getByText(/A disciplina selecionada não foi encontrada/),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Atualizar lista' }))

    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(mutations.reset).toHaveBeenCalled()
  })

  it.each([
    ['atualização pendente', { status: 'loading' }],
    [
      'falha da atualização',
      { status: 'error', error: 'Falha ao atualizar tópicos.' },
    ],
  ])('bloqueia mutações durante %s sem bloquear o retorno', (_cenario, state) => {
    const { onBack } = renderPanel({
      listState: makeState(state),
    })

    expect(
      screen.getByRole('button', { name: 'Cadastrar tópico' }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', {
        name: 'Adicionar subtópico a Controle de Constitucionalidade',
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', {
        name: 'Editar tópico Controle de Constitucionalidade',
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', {
        name: 'Excluir tópico Controle de Constitucionalidade',
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Voltar às disciplinas' }),
    ).toBeEnabled()

    fireEvent.click(
      screen.getByRole('button', { name: 'Voltar às disciplinas' }),
    )

    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('permite cancelar o formulário e voltar durante falha da atualização', () => {
    const { onBack, mutations, rerender } = renderPanel()

    const form = openCreateForm()
    fireEvent.change(form.getByLabelText('Descrição do tópico'), {
      target: { value: 'Organização do Estado' },
    })

    mocks.useContestTopics.mockReturnValue({
      state: makeState({
        status: 'error',
        error: 'Falha ao atualizar tópicos.',
      }),
      retry: vi.fn(),
    })

    rerender(
      <ContestTopicsPanel
        contest={contest}
        discipline={discipline}
        onBack={onBack}
      />,
    )

    const formAfterRefresh = within(
      screen.getByRole('form', {
        name: 'Formulário de cadastro de tópico',
      }),
    )
    expect(formAfterRefresh.getByLabelText('Descrição do tópico')).toBeDisabled()
    expect(
      formAfterRefresh.getByRole('button', { name: 'Cadastrar tópico' }),
    ).toBeDisabled()
    expect(
      formAfterRefresh.getByRole('button', { name: 'Cancelar' }),
    ).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))

    expect(
      screen.queryByRole('form', {
        name: 'Formulário de cadastro de tópico',
      }),
    ).not.toBeInTheDocument()
    expect(mutations.createTopic).not.toHaveBeenCalled()
    expect(mutations.updateTopic).not.toHaveBeenCalled()
    expect(mutations.deleteTopic).not.toHaveBeenCalled()

    const backButton = screen.getByRole('button', {
      name: 'Voltar às disciplinas',
    })
    expect(backButton).toBeEnabled()
    fireEvent.click(backButton)

    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('bloqueia mutações e a saída enquanto há um resultado incerto', () => {
    renderPanel({
      mutations: makeMutations({
        state: {
          status: 'uncertain',
          mode: 'create',
          message: 'Não foi possível confirmar o cadastro.',
        },
      }),
    })

    expect(
      screen.getByRole('button', { name: 'Cadastrar tópico' }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', {
        name: 'Editar tópico Controle de Constitucionalidade',
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', {
        name: 'Excluir tópico Controle de Constitucionalidade',
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Voltar às disciplinas' }),
    ).toBeDisabled()
  })
})

describe('ContestTopicsPanel — proteção delimitada da exclusão incerta', () => {
  const pendingDelete = {
    concursoId: 10,
    disciplinaId: 2,
    topicoId: 1,
    descricao: 'Controle de Constitucionalidade',
    ordem: 0,
    operation: 'delete',
    timestamp: Date.now(),
  }

  it('bloqueia só a região do pendente e mantém independentes e Voltar liberados', () => {
    renderPanel({
      mutations: makeMutations({ uncertainDeletions: [pendingDelete] }),
    })

    expect(
      screen.getByRole('button', { name: 'Voltar às disciplinas' }),
    ).toBeEnabled()
    expect(
      screen.getByRole('button', { name: 'Cadastrar tópico' }),
    ).toBeEnabled()

    // Região protegida: pendente e descendentes.
    for (const nome of [
      'Controle de Constitucionalidade',
      'Controle de Constitucionalidade › Controle concentrado',
      'Controle de Constitucionalidade › Controle difuso',
    ]) {
      expect(
        screen.getByRole('button', { name: `Editar tópico ${nome}` }),
      ).toBeDisabled()
      expect(
        screen.getByRole('button', { name: `Excluir tópico ${nome}` }),
      ).toBeDisabled()
      expect(
        screen.getByRole('button', {
          name: `Adicionar subtópico a ${nome}`,
        }),
      ).toBeDisabled()
    }

    // Ramo independente continua gerenciável.
    expect(
      screen.getByRole('button', {
        name: 'Editar tópico Direitos Fundamentais',
      }),
    ).toBeEnabled()
    expect(
      screen.getByRole('button', {
        name: 'Excluir tópico Direitos Fundamentais',
      }),
    ).toBeEnabled()
    expect(
      screen.getByRole('button', {
        name: 'Adicionar subtópico a Direitos Fundamentais',
      }),
    ).toBeEnabled()
  })

  it('não oferece a região protegida como pai ao editar um tópico independente', () => {
    renderPanel({
      mutations: makeMutations({ uncertainDeletions: [pendingDelete] }),
    })

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Editar tópico Direitos Fundamentais',
      }),
    )

    const form = within(
      screen.getByRole('form', { name: 'Formulário de edição de tópico' }),
    )
    const options = [...form.getByLabelText('Tópico pai').options].map(
      (option) => option.textContent,
    )

    expect(options).not.toContain('Controle de Constitucionalidade')
    expect(options).not.toContain(
      'Controle de Constitucionalidade › Controle concentrado',
    )
  })

  it('com exclusão restaurada não verificada, bloqueia mutações mas libera Voltar e Consultar novamente', () => {
    renderPanel({
      mutations: makeMutations({
        uncertainDeletions: [pendingDelete],
        unverifiedDeletionIds: [1],
      }),
    })

    expect(
      screen.getByRole('button', { name: 'Voltar às disciplinas' }),
    ).toBeEnabled()
    expect(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Controle de Constitucionalidade',
      }),
    ).toBeEnabled()
    expect(
      screen.getByRole('button', { name: 'Cadastrar tópico' }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', {
        name: 'Editar tópico Direitos Fundamentais',
      }),
    ).toBeDisabled()
    expect(
      screen.getByText(/Consulte novamente para verificar a árvore atual/),
    ).toBeInTheDocument()
  })

  it('exibe um aviso por exclusão incerta, cada um com sua consulta', () => {
    renderPanel({
      mutations: makeMutations({
        uncertainDeletions: [
          pendingDelete,
          {
            ...pendingDelete,
            topicoId: 5,
            descricao: 'Direitos Fundamentais',
          },
        ],
      }),
    })

    expect(
      screen.getAllByText('Resultado da exclusão ainda não confirmado'),
    ).toHaveLength(2)
    expect(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Controle de Constitucionalidade',
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direitos Fundamentais',
      }),
    ).toBeInTheDocument()
  })

  it('edição incerta bloqueia o próprio tópico sem bloquear independentes', () => {
    renderPanel({
      mutations: makeMutations({
        uncertainEdits: [
          {
            concursoId: 10,
            disciplinaId: 2,
            topicoId: 1,
            topicDescricao: 'Controle de Constitucionalidade',
            requested: {
              descricao: 'Controle de Constitucionalidade',
              ordem: 0,
              topicoPaiId: null,
              status: 'Estudado',
            },
            operation: 'edit',
            timestamp: Date.now(),
          },
        ],
      }),
    })

    expect(
      screen.getByText('Resultado da edição ainda não confirmado'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Voltar às disciplinas' }),
    ).toBeEnabled()
    expect(
      screen.getByRole('button', {
        name: 'Editar tópico Controle de Constitucionalidade',
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', {
        name: 'Excluir tópico Controle de Constitucionalidade',
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', {
        name: 'Editar tópico Direitos Fundamentais',
      }),
    ).toBeEnabled()
    expect(
      screen.getByRole('button', { name: 'Cadastrar tópico' }),
    ).toBeEnabled()
  })

  it('só oferece encerrar o acompanhamento após reconciliação com o tópico existente', () => {
    const { rerender } = renderPanel({
      mutations: makeMutations({ uncertainDeletions: [pendingDelete] }),
    })

    expect(
      screen.queryByRole('button', {
        name: /Encerrar acompanhamento e liberar tópico/,
      }),
    ).not.toBeInTheDocument()

    mocks.useContestTopicMutations.mockReturnValue(
      makeMutations({
        uncertainDeletions: [pendingDelete],
        deleteReconciliationResults: {
          1: {
            status: 'unavailable',
            message: 'Não foi possível consultar o tópico.',
          },
        },
      }),
    )
    rerender(
      <ContestTopicsPanel
        contest={contest}
        discipline={discipline}
        onBack={vi.fn()}
      />,
    )

    expect(
      screen.queryByRole('button', {
        name: /Encerrar acompanhamento e liberar tópico/,
      }),
    ).not.toBeInTheDocument()

    mocks.useContestTopicMutations.mockReturnValue(
      makeMutations({
        uncertainDeletions: [pendingDelete],
        deleteReconciliationResults: {
          1: { status: 'exists', topic: topicos[0] },
        },
      }),
    )
    rerender(
      <ContestTopicsPanel
        contest={contest}
        discipline={discipline}
        onBack={vi.fn()}
      />,
    )

    expect(
      screen.getByRole('button', {
        name: 'Encerrar acompanhamento e liberar tópico Controle de Constitucionalidade',
      }),
    ).toBeEnabled()
  })

  it('cancelar a confirmação de risco mantém a pendência e não libera nada', () => {
    const mutations = makeMutations({
      uncertainDeletions: [pendingDelete],
      deleteReconciliationResults: {
        1: { status: 'exists', topic: topicos[0] },
      },
    })
    renderPanel({ mutations })

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Encerrar acompanhamento e liberar tópico Controle de Constitucionalidade',
      }),
    )

    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent(
      'Você está encerrando o acompanhamento de uma exclusão cujo resultado ainda não foi confirmado.',
    )
    expect(dialog).toHaveTextContent(
      'Esta decisão não cancela nem desfaz a requisição DELETE original. Ela ainda poderá ser aplicada posteriormente pelo servidor, removendo o tópico e todos os seus subtópicos, inclusive aqueles que forem criados depois desta decisão.',
    )
    expect(dialog).toHaveTextContent(
      'Ao confirmar, o CadernoAtlas deixará de proteger esta região contra novas alterações.',
    )

    // Com a confirmação aberta, nenhuma mutação é permitida.
    expect(
      screen.getByRole('button', { name: 'Cadastrar tópico' }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', {
        name: 'Editar tópico Direitos Fundamentais',
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Voltar às disciplinas' }),
    ).toBeDisabled()

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Cancelar' }),
    )

    expect(mutations.releaseDeleteTracking).not.toHaveBeenCalled()
    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: 'Editar tópico Controle de Constitucionalidade',
      }),
    ).toBeDisabled()
  })

  it('confirmar encerra o acompanhamento somente da pendência selecionada', () => {
    const mutations = makeMutations({
      uncertainDeletions: [
        pendingDelete,
        { ...pendingDelete, topicoId: 5, descricao: 'Direitos Fundamentais' },
      ],
      deleteReconciliationResults: {
        1: { status: 'exists', topic: topicos[0] },
        5: { status: 'exists', topic: topicos[4] },
      },
    })
    renderPanel({ mutations })

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Encerrar acompanhamento e liberar tópico Controle de Constitucionalidade',
      }),
    )
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Encerrar acompanhamento',
      }),
    )

    expect(mutations.releaseDeleteTracking).toHaveBeenCalledTimes(1)
    expect(mutations.releaseDeleteTracking).toHaveBeenCalledWith(1)
    expect(mutations.createTopic).not.toHaveBeenCalled()
    expect(mutations.updateTopic).not.toHaveBeenCalled()
    expect(mutations.deleteTopic).not.toHaveBeenCalled()
  })

  it('persistência indisponível avisa acompanhamento só em memória, sem garantia de reload', () => {
    renderPanel({
      mutations: makeMutations({
        uncertainDeletions: [pendingDelete],
        isDeletePersistenceUnavailable: true,
        uncertainEdits: [
          {
            concursoId: 10,
            disciplinaId: 2,
            topicoId: 5,
            topicDescricao: 'Direitos Fundamentais',
            requested: {
              descricao: 'Direitos Fundamentais',
              ordem: 1,
              topicoPaiId: null,
              status: 'Estudado',
            },
            operation: 'edit',
            timestamp: Date.now(),
          },
        ],
        isEditPersistenceUnavailable: true,
      }),
    })

    expect(
      screen.getByText(/acompanhamento desta exclusão está apenas em memória/),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/acompanhamento desta edição está apenas em memória/),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/inclusive se a página for recarregada/),
    ).not.toBeInTheDocument()
    // A proteção continua valendo nesta tela.
    expect(
      screen.getByRole('button', {
        name: 'Editar tópico Controle de Constitucionalidade',
      }),
    ).toBeDisabled()
    // E o aviso global também aparece, mesmo com banners.
    expect(
      screen.getByText('Armazenamento da aba indisponível'),
    ).toBeInTheDocument()
  })

  it.each([
    ['exclusões', { isDeletePersistenceUnavailable: true }],
    ['edições', { isEditPersistenceUnavailable: true }],
  ])(
    'persistência de %s indisponível sem pendência conhecida mostra aviso global e bloqueia alterações até reconhecer',
    (_colecao, overrides) => {
      renderPanel({ mutations: makeMutations(overrides) })

      // Sem nenhum banner de pendência, o aviso global comunica
      // que pendências podem existir sem recuperação conhecida.
      expect(
        screen.getByText('Armazenamento da aba indisponível'),
      ).toBeInTheDocument()
      expect(
        screen.getByText(/Não foi possível recuperar as pendências desta aba/),
      ).toBeInTheDocument()
      expect(
        screen.getByText(/acompanhamento está apenas em memória/),
      ).toBeInTheDocument()
      expect(
        screen.queryByText(/Resultado da exclusão ainda não confirmado/),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByText(/Resultado da edição ainda não confirmado/),
      ).not.toBeInTheDocument()

      // Alterações bloqueadas até reconhecer; navegar, não.
      expect(
        screen.getByRole('button', { name: 'Cadastrar tópico' }),
      ).toBeDisabled()
      expect(
        screen.getByRole('button', {
          name: 'Editar tópico Direitos Fundamentais',
        }),
      ).toBeDisabled()
      expect(
        screen.getByRole('button', { name: 'Voltar às disciplinas' }),
      ).toBeEnabled()

      fireEvent.click(
        screen.getByRole('button', { name: 'Entendi, continuar' }),
      )

      expect(
        screen.getByRole('button', { name: 'Cadastrar tópico' }),
      ).toBeEnabled()
      // O aviso persiste enquanto a indisponibilidade durar; só o
      // botão de reconhecimento some.
      expect(
        screen.getByText('Armazenamento da aba indisponível'),
      ).toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Entendi, continuar' }),
      ).not.toBeInTheDocument()
    },
  )

  it('erro ao encerrar o acompanhamento avisa no painel em vez de fechar o modal em silêncio', () => {
    const mutations = makeMutations({
      uncertainDeletions: [pendingDelete],
      deleteReconciliationResults: {
        1: { status: 'exists', topic: topicos[0] },
      },
      releaseDeleteTracking: vi.fn(() => {
        throw new Error(
          'Consulte novamente a exclusão e confirme que o tópico ainda existe antes de encerrar o acompanhamento.',
        )
      }),
    })
    renderPanel({ mutations })

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Encerrar acompanhamento e liberar tópico Controle de Constitucionalidade',
      }),
    )
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Encerrar acompanhamento',
      }),
    )

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(
      screen.getByText('Não foi possível encerrar o acompanhamento'),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Nenhum acompanhamento foi encerrado/),
    ).toBeInTheDocument()
    // A pendência permanece visível e protegida.
    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: 'Editar tópico Controle de Constitucionalidade',
      }),
    ).toBeDisabled()
  })

  it.each([
    [
      'lista desatualizada',
      { listState: makeState({ status: 'error', error: 'Falha.' }) },
    ],
    [
      'lista atualizando',
      { listState: makeState({ status: 'loading' }) },
    ],
    [
      'falha de sincronização',
      {
        mutations: makeMutations({
          uncertainDeletions: [pendingDelete],
          deleteReconciliationResults: {
            1: { status: 'exists', topic: topicos[0] },
          },
          state: {
            status: 'sync-failed',
            mode: 'create',
            message: 'A lista não pôde ser atualizada.',
          },
        }),
      },
    ],
    [
      'não encontrado',
      {
        mutations: makeMutations({
          uncertainDeletions: [pendingDelete],
          deleteReconciliationResults: {
            1: { status: 'exists', topic: topicos[0] },
          },
          state: {
            status: 'not-found',
            message: 'O tópico não foi encontrado. Atualize a lista.',
          },
        }),
      },
    ],
  ])(
    'botão de encerrar acompanhamento desabilitado com %s',
    (_cenario, overrides) => {
      renderPanel({
        mutations: makeMutations({
          uncertainDeletions: [pendingDelete],
          deleteReconciliationResults: {
            1: { status: 'exists', topic: topicos[0] },
          },
        }),
        ...overrides,
      })

      expect(
        screen.getByRole('button', {
          name: 'Encerrar acompanhamento e liberar tópico Controle de Constitucionalidade',
        }),
      ).toBeDisabled()
    },
  )

  it('liberar descendente com ancestral pendente comunica que a região segue protegida', () => {
    const mutations = makeMutations({
      uncertainDeletions: [
        pendingDelete,
        {
          ...pendingDelete,
          topicoId: 2,
          descricao: 'Controle concentrado',
        },
      ],
      deleteReconciliationResults: {
        1: { status: 'exists', topic: topicos[0] },
        2: { status: 'exists', topic: topicos[1] },
      },
    })
    renderPanel({ mutations })

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Encerrar acompanhamento e liberar tópico Controle de Constitucionalidade › Controle concentrado',
      }),
    )
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Encerrar acompanhamento',
      }),
    )

    expect(mutations.releaseDeleteTracking).toHaveBeenCalledWith(2)
    expect(
      screen.getByText('Acompanhamento encerrado, região ainda protegida'),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        /continua protegido pela exclusão ainda não confirmada de “Controle de Constitucionalidade”/,
      ),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Entendi' }))

    expect(
      screen.queryByText('Acompanhamento encerrado, região ainda protegida'),
    ).not.toBeInTheDocument()
  })
})
