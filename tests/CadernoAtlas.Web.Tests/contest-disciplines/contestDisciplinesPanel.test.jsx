import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { MutationSyncError as SharedMutationSyncError } from '../../../src/CadernoAtlas.Web/src/features/shared/mutationOutcome'

const mocks = vi.hoisted(() => ({
  useContestDisciplines: vi.fn(),
  useContestDisciplineMutations: vi.fn(),
}))

vi.mock(
  '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplines',
  () => ({
    useContestDisciplines: mocks.useContestDisciplines,
  }),
)

vi.mock(
  '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineMutations',
  () => ({
    useContestDisciplineMutations: mocks.useContestDisciplineMutations,
  }),
)

import ContestDisciplinesPanel from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/ContestDisciplinesPanel'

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

const disciplinas = [
  { id: 1, concursoId: 10, nome: 'Direito Constitucional', ordem: 0 },
  { id: 2, concursoId: 10, nome: 'Língua Portuguesa', ordem: 1 },
  { id: 3, concursoId: 10, nome: 'Raciocínio Lógico', ordem: 2 },
]

const idleMutationState = { status: 'idle' }

function makeState(overrides = {}) {
  return {
    status: 'success',
    data: disciplinas,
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
    uncertainEdits: [],
    editReconciliationResults: {},
    editResolutionInProgress: null,
    createDiscipline: vi.fn().mockResolvedValue(undefined),
    updateDiscipline: vi.fn().mockResolvedValue(undefined),
    deleteDiscipline: vi.fn().mockResolvedValue(undefined),
    reconcile: vi.fn().mockResolvedValue(null),
    reconcileDelete: vi
      .fn()
      .mockResolvedValue({ status: 'unavailable', message: 'Falha.' }),
    keepDisciplineAfterUncertainDelete: vi
      .fn()
      .mockResolvedValue({ status: 'kept', discipline: disciplinas[0] }),
    retryDeleteAfterUncertain: vi
      .fn()
      .mockResolvedValue({ status: 'deleted' }),
    reconcileEdit: vi
      .fn()
      .mockResolvedValue({ status: 'unavailable', message: 'Falha.' }),
    keepCurrentDisciplineAfterUncertainEdit: vi
      .fn()
      .mockResolvedValue({ status: 'kept', discipline: disciplinas[0] }),
    retryEditAfterUncertainOutcome: vi
      .fn()
      .mockResolvedValue({ status: 'updated', discipline: disciplinas[0] }),
    acceptPossibleMatch: vi.fn().mockReturnValue(null),
    reset: vi.fn(),
    ...overrides,
  }
}

const uncertainDeletion = {
  concursoId: 10,
  disciplineId: 1,
  disciplineName: 'Direito Constitucional',
  ordem: 0,
  operation: 'delete',
  timestamp: 1_700_000_000_000,
}

const uncertainEdit = {
  concursoId: 10,
  disciplineId: 1,
  disciplineName: 'Direito Constitucional',
  requested: { nome: 'Direito Constitucional Atualizado', ordem: 5 },
  operation: 'edit',
  timestamp: 1_700_000_000_000,
}

function renderPanel({ listState = makeState(), mutations = makeMutations() } = {}) {
  const onRetry = vi.fn()
  const onBack = vi.fn()

  mocks.useContestDisciplines.mockReturnValue({
    state: listState,
    retry: onRetry,
  })

  mocks.useContestDisciplineMutations.mockReturnValue(mutations)

  const view = render(
    <ContestDisciplinesPanel contest={contest} onBack={onBack} />,
  )

  return { onRetry, onBack, mutations, rerender: view.rerender }
}

function openCreateForm() {
  fireEvent.click(
    screen.getByRole('button', { name: 'Cadastrar disciplina' }),
  )

  return within(
    screen.getByRole('form', { name: 'Formulário de cadastro de disciplina' }),
  )
}

function openEditForm(index = 0) {
  fireEvent.click(
    screen.getAllByRole('button', { name: 'Editar' })[index],
  )

  return within(
    screen.getByRole('form', { name: 'Formulário de edição de disciplina' }),
  )
}

describe('ContestDisciplinesPanel', () => {
  it('consulta as disciplinas do concurso selecionado', () => {
    renderPanel()

    expect(mocks.useContestDisciplines).toHaveBeenCalledWith({
      concursoId: 10,
      active: true,
    })
  })

  it('exibe o nome do concurso e o título da seção', () => {
    renderPanel()

    expect(
      screen.getByRole('heading', { name: 'Disciplinas do edital' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Concurso Nacional Unificado')).toBeInTheDocument()
    expect(screen.getByText('Ministério da Gestão')).toBeInTheDocument()
  })

  it('lista as disciplinas na ordem recebida da API, sem reordenar', () => {
    const foraDeOrdem = [
      { id: 3, concursoId: 10, nome: 'Raciocínio Lógico', ordem: 2 },
      { id: 1, concursoId: 10, nome: 'Direito Constitucional', ordem: 0 },
      { id: 2, concursoId: 10, nome: 'Língua Portuguesa', ordem: 1 },
    ]

    renderPanel({ listState: makeState({ data: foraDeOrdem }) })

    const titulos = screen
      .getAllByRole('heading', { level: 3 })
      .map((heading) => heading.textContent)

    expect(titulos).toEqual([
      'Raciocínio Lógico',
      'Direito Constitucional',
      'Língua Portuguesa',
    ])
  })

  it('mostra a ordem de cada disciplina', () => {
    renderPanel()

    expect(screen.getByText('Ordem 0')).toBeInTheDocument()
    expect(screen.getByText('Ordem 1')).toBeInTheDocument()
    expect(screen.getByText('Ordem 2')).toBeInTheDocument()
  })

  it('apresenta um estado vazio quando o concurso não tem disciplinas', () => {
    renderPanel({ listState: makeState({ data: [] }) })

    expect(
      screen.getByText('Nenhuma disciplina cadastrada'),
    ).toBeInTheDocument()
    expect(
      screen.getByText('As disciplinas do edital deste concurso aparecerão aqui.'),
    ).toBeInTheDocument()
  })

  it('apresenta carregamento inicial', () => {
    renderPanel({
      listState: {
        status: 'loading',
        data: null,
        error: null,
      },
    })

    expect(screen.getByRole('status')).toHaveTextContent(
      'Carregando disciplinas',
    )
  })

  it('apresenta erro e permite tentar novamente', () => {
    const { onRetry } = renderPanel({
      listState: {
        status: 'error',
        data: null,
        error: 'Falha de rede',
      },
    })

    expect(screen.getByRole('alert')).toHaveTextContent('Falha de rede')

    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }))

    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('mantém os dados visíveis durante a atualização da lista', () => {
    renderPanel({ listState: makeState({ status: 'loading' }) })

    expect(screen.getByRole('status')).toHaveTextContent(
      'Atualizando lista de disciplinas',
    )
    expect(screen.getByText('Direito Constitucional')).toBeInTheDocument()
  })

  it('mantém os dados visíveis após falha da atualização', () => {
    const { onRetry } = renderPanel({
      listState: makeState({
        status: 'error',
        error: 'Falha ao atualizar disciplinas.',
      }),
    })

    expect(screen.getByText('A lista pode estar desatualizada')).toBeInTheDocument()
    expect(screen.getByText('Direito Constitucional')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }))

    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['atualização pendente', { status: 'loading' }],
    ['falha da atualização', { status: 'error', error: 'Falha ao atualizar disciplinas.' }],
    ['consulta 404', { status: 'error', error: 'O concurso selecionado não foi encontrado.' }],
  ])('bloqueia mutações durante %s sem bloquear retorno', (_scenario, state) => {
    const { onBack } = renderPanel({
      listState: makeState(state),
    })

    expect(
      screen.getByRole('button', { name: 'Cadastrar disciplina' }),
    ).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Editar' })[0]).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Excluir' })[0]).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Voltar ao concurso' }),
    ).toBeEnabled()

    fireEvent.click(
      screen.getByRole('button', { name: 'Voltar ao concurso' }),
    )

    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('permite cancelar o formulário e voltar ao concurso durante falha da atualização', () => {
    const { onBack, mutations, rerender } = renderPanel()

    const form = openCreateForm()
    fireEvent.change(form.getByLabelText('Nome da disciplina'), {
      target: { value: 'Direito Administrativo' },
    })

    mocks.useContestDisciplines.mockReturnValue({
      state: makeState({
        status: 'error',
        error: 'Falha ao atualizar disciplinas.',
      }),
      retry: vi.fn(),
    })

    rerender(
      <ContestDisciplinesPanel contest={contest} onBack={onBack} />,
    )

    const formAfterRefresh = within(
      screen.getByRole('form', {
        name: 'Formulário de cadastro de disciplina',
      }),
    )
    expect(formAfterRefresh.getByLabelText('Nome da disciplina')).toBeDisabled()
    expect(
      formAfterRefresh.getByRole('button', { name: 'Cadastrar disciplina' }),
    ).toBeDisabled()
    expect(formAfterRefresh.getByRole('button', { name: 'Cancelar' })).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))

    expect(
      screen.queryByRole('form', {
        name: 'Formulário de cadastro de disciplina',
      }),
    ).not.toBeInTheDocument()
    expect(mutations.createDiscipline).not.toHaveBeenCalled()
    expect(mutations.updateDiscipline).not.toHaveBeenCalled()
    expect(mutations.deleteDiscipline).not.toHaveBeenCalled()

    const backButton = screen.getByRole('button', {
      name: 'Voltar ao concurso',
    })
    expect(backButton).toBeEnabled()
    fireEvent.click(backButton)

    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('volta ao concurso ao clicar no botão de retorno', () => {
    const { onBack } = renderPanel()

    fireEvent.click(
      screen.getByRole('button', { name: 'Voltar ao concurso' }),
    )

    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('abre o cadastro com a ordem sugerida como maior ordem existente mais um', () => {
    renderPanel()

    const form = openCreateForm()

    expect(form.getByLabelText('Nome da disciplina')).toHaveValue('')
    expect(form.getByLabelText('Ordem de apresentação')).toHaveValue(3)
  })

  it('abre o cadastro com ordem zero quando a lista está vazia', () => {
    renderPanel({ listState: makeState({ data: [] }) })

    fireEvent.click(
      screen.getByRole('button', { name: 'Cadastrar primeira disciplina' }),
    )

    const form = within(
      screen.getByRole('form', {
        name: 'Formulário de cadastro de disciplina',
      }),
    )

    expect(form.getByLabelText('Ordem de apresentação')).toHaveValue(0)
  })

  it('sugere uma ordem dentro de Int32 quando a maior ordem já está no limite', () => {
    renderPanel({
      listState: makeState({
        data: [
          { id: 8, concursoId: 10, nome: 'Direito Tributário', ordem: 2_147_483_647 },
        ],
      }),
    })

    const form = openCreateForm()

    expect(form.getByLabelText('Ordem de apresentação')).toHaveValue(
      2_147_483_647,
    )
  })

  it('cadastra uma disciplina com sucesso e atualiza a lista', async () => {
    const { onRetry, mutations } = renderPanel()

    const form = openCreateForm()

    fireEvent.change(form.getByLabelText('Nome da disciplina'), {
      target: { value: 'Direito Administrativo' },
    })

    fireEvent.click(
      form.getByRole('button', { name: 'Cadastrar disciplina' }),
    )

    await waitFor(() => {
      expect(mutations.createDiscipline).toHaveBeenCalledWith({
        nome: 'Direito Administrativo',
        ordem: 3,
      })
    })

    await waitFor(() => {
      expect(
        screen.queryByRole('form', {
          name: 'Formulário de cadastro de disciplina',
        }),
      ).not.toBeInTheDocument()
    })

    expect(onRetry).toHaveBeenCalled()
  })

  it('não envia o cadastro quando o nome é inválido', async () => {
    const { mutations } = renderPanel()

    const form = openCreateForm()

    fireEvent.click(
      form.getByRole('button', { name: 'Cadastrar disciplina' }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe o nome da disciplina',
    )
    expect(mutations.createDiscipline).not.toHaveBeenCalled()
  })

  it('exibe o erro 400 do cadastro sem fechar o formulário', async () => {
    const { mutations } = renderPanel()

    mutations.createDiscipline.mockRejectedValue(
      new HttpError('Nome inválido.', 400),
    )

    const form = openCreateForm()

    fireEvent.change(form.getByLabelText('Nome da disciplina'), {
      target: { value: 'Direito Civil' },
    })

    fireEvent.click(
      form.getByRole('button', { name: 'Cadastrar disciplina' }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Nome inválido.',
    )
    expect(
      screen.getByRole('form', { name: 'Formulário de cadastro de disciplina' }),
    ).toBeInTheDocument()
    expect(mutations.createDiscipline).toHaveBeenCalledTimes(1)
  })

  it('edita uma disciplina com os valores atuais preenchidos', async () => {
    const { onRetry, mutations } = renderPanel()

    const form = openEditForm()

    expect(form.getByLabelText('Nome da disciplina')).toHaveValue(
      'Direito Constitucional',
    )
    expect(form.getByLabelText('Ordem de apresentação')).toHaveValue(0)

    fireEvent.change(form.getByLabelText('Nome da disciplina'), {
      target: { value: 'Direito Penal' },
    })

    fireEvent.click(
      form.getByRole('button', { name: 'Salvar alterações' }),
    )

    await waitFor(() => {
      expect(mutations.updateDiscipline).toHaveBeenCalledWith(
        1,
        { nome: 'Direito Penal', ordem: 0 },
        'Direito Constitucional',
      )
    })

    await waitFor(() => {
      expect(
        screen.queryByRole('form', {
          name: 'Formulário de edição de disciplina',
        }),
      ).not.toBeInTheDocument()
    })

    expect(onRetry).toHaveBeenCalled()
  })

  it('exibe o erro 404 ao editar uma disciplina que não existe mais', async () => {
    const { mutations } = renderPanel()

    mutations.updateDiscipline.mockRejectedValue(
      new HttpError('Disciplina não encontrada.', 404),
    )

    const form = openEditForm()

    fireEvent.change(form.getByLabelText('Nome da disciplina'), {
      target: { value: 'Direito Penal' },
    })

    fireEvent.click(
      form.getByRole('button', { name: 'Salvar alterações' }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Disciplina não encontrada.',
    )
    expect(
      screen.getByRole('form', { name: 'Formulário de edição de disciplina' }),
    ).toBeInTheDocument()
  })

  it('pede confirmação da exclusão com o aviso de cascata', async () => {
    const { onRetry, mutations } = renderPanel()

    fireEvent.click(screen.getAllByRole('button', { name: 'Excluir' })[0])

    const dialog = screen.getByRole('dialog')

    expect(
      within(dialog).getByRole('heading', { name: 'Excluir disciplina' }),
    ).toBeInTheDocument()
    expect(within(dialog).getByText(/Excluir “Direito Constitucional”\?/)).toBeInTheDocument()
    expect(
      within(dialog).getByText(/irreversível pela interface/),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText(
        /Todos os tópicos e subtópicos associados a esta disciplina também serão excluídos/,
      ),
    ).toBeInTheDocument()

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Excluir disciplina' }),
    )

    await waitFor(() => {
      expect(mutations.deleteDiscipline).toHaveBeenCalledWith(disciplinas[0])
    })

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    expect(onRetry).toHaveBeenCalled()
  })

  it('cancela a exclusão sem chamar o DELETE', () => {
    const { mutations } = renderPanel()

    fireEvent.click(screen.getAllByRole('button', { name: 'Excluir' })[0])

    const dialog = screen.getByRole('dialog')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))

    expect(mutations.deleteDiscipline).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('exibe o erro da exclusão e permite dispensar o aviso', () => {
    const { mutations } = renderPanel({
      mutations: makeMutations({
        state: {
          status: 'error',
          mode: 'delete',
          message: 'Falha ao excluir a disciplina.',
        },
      }),
    })

    expect(
      screen.getByText('Não foi possível excluir a disciplina'),
    ).toBeInTheDocument()
    expect(screen.getByText('Falha ao excluir a disciplina.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Entendi' }))

    expect(mutations.reset).toHaveBeenCalled()
  })

  it('exibe a exclusão incerta da coleção persistida e reconcilia pelo identificador', async () => {
    const { onRetry, mutations } = renderPanel({
      mutations: makeMutations({
        uncertainDeletions: [uncertainDeletion],
        reconcileDelete: vi.fn().mockResolvedValue({ status: 'deleted' }),
      }),
    })

    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Exclusão de “Direito Constitucional” não confirmada/),
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direito Constitucional',
      }),
    )

    await waitFor(() => {
      expect(mutations.reconcileDelete).toHaveBeenCalledWith(1)
    })

    expect(mutations.reconcile).not.toHaveBeenCalled()
    expect(onRetry).toHaveBeenCalled()
  })

  it('exibe a falha de sincronização e permite somente atualizar a lista', () => {
    const { onRetry, mutations } = renderPanel({
      mutations: makeMutations({
        state: {
          status: 'sync-failed',
          mode: 'create',
          message:
            'A operação foi realizada, mas a lista não pôde ser atualizada.',
          discipline: {
            id: 4,
            concursoId: 10,
            nome: 'Direito Administrativo',
            ordem: 3,
          },
        },
      }),
    })

    expect(
      screen.getByText('Operação realizada, mas a lista não foi atualizada'),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/A operação não será repetida/),
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', { name: 'Atualizar lista' }),
    )

    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(mutations.reset).toHaveBeenCalled()
  })

  it('fecha o formulário de cadastro após atualizar a lista em falha de sincronização', async () => {
    const createDiscipline = vi.fn().mockRejectedValue(
      new SharedMutationSyncError(
        'A disciplina foi cadastrada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
      ),
    )
    const onRetry = vi.fn()
    const onBack = vi.fn()

    mocks.useContestDisciplines.mockReturnValue({
      state: makeState(),
      retry: onRetry,
    })

    mocks.useContestDisciplineMutations.mockReturnValue(
      makeMutations({ createDiscipline }),
    )

    const { rerender } = render(
      <ContestDisciplinesPanel contest={contest} onBack={onBack} />,
    )

    const form = openCreateForm()

    fireEvent.change(form.getByLabelText('Nome da disciplina'), {
      target: { value: 'Direito Administrativo' },
    })

    fireEvent.click(
      form.getByRole('button', { name: 'Cadastrar disciplina' }),
    )

    await waitFor(() => {
      expect(createDiscipline).toHaveBeenCalledTimes(1)
    })

    expect(
      screen.getByRole('form', { name: 'Formulário de cadastro de disciplina' }),
    ).toBeInTheDocument()

    const syncFailedMutations = makeMutations({
      state: {
        status: 'sync-failed',
        mode: 'create',
        message:
          'A disciplina foi cadastrada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.',
      },
      createDiscipline,
    })

    mocks.useContestDisciplineMutations.mockReturnValue(syncFailedMutations)

    rerender(<ContestDisciplinesPanel contest={contest} onBack={onBack} />)

    expect(
      screen.getByText('Operação realizada, mas a lista não foi atualizada'),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Atualizar lista' }))

    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(syncFailedMutations.reset).toHaveBeenCalled()
    expect(
      screen.queryByRole('form', {
        name: 'Formulário de cadastro de disciplina',
      }),
    ).not.toBeInTheDocument()
    expect(createDiscipline).toHaveBeenCalledTimes(1)
  })

  it('exibe o aviso de não encontrado e permite atualizar a lista', () => {
    const { onRetry, mutations } = renderPanel({
      mutations: makeMutations({
        state: {
          status: 'not-found',
          message:
            'O concurso selecionado não foi encontrado. Atualize a lista de concursos.',
        },
      }),
    })

    expect(screen.getByText('Não encontrado')).toBeInTheDocument()
    expect(
      screen.getByText(/O concurso selecionado não foi encontrado/),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Atualizar lista' }))

    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(mutations.reset).toHaveBeenCalled()
  })

  it('bloqueia mutações incompatíveis enquanto há um resultado incerto', () => {
    renderPanel({
      mutations: makeMutations({
        state: {
          status: 'uncertain',
          mode: 'create',
          message: 'Não foi possível confirmar o cadastro.',
          possibleMatch: null,
          reconciliationError: null,
        },
      }),
    })

    expect(
      screen.getByRole('button', { name: 'Cadastrar disciplina' }),
    ).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Editar' })[0]).toBeDisabled()
    expect(
      screen.getAllByRole('button', { name: 'Excluir' })[0],
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Voltar ao concurso' }),
    ).toBeDisabled()
  })

  it('permite voltar, cadastrar e operar outras disciplinas durante uma exclusão incerta', () => {
    const mutations = makeMutations({
      uncertainDeletions: [uncertainDeletion],
    })
    const { onBack } = renderPanel({ mutations })

    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Cadastrar disciplina' }),
    ).toBeEnabled()
    // Somente a disciplina pendente fica protegida.
    expect(screen.getAllByRole('button', { name: 'Editar' })[0]).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Excluir' })[0]).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Editar' })[1]).toBeEnabled()
    expect(screen.getAllByRole('button', { name: 'Excluir' })[1]).toBeEnabled()
    expect(screen.getAllByRole('button', { name: 'Editar' })[2]).toBeEnabled()
    expect(screen.getAllByRole('button', { name: 'Excluir' })[2]).toBeEnabled()
    expect(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direito Constitucional',
      }),
    ).toBeEnabled()

    const backButton = screen.getByRole('button', {
      name: 'Voltar ao concurso',
    })
    expect(backButton).toBeEnabled()

    fireEvent.click(backButton)

    expect(onBack).toHaveBeenCalledTimes(1)
    expect(mutations.deleteDiscipline).not.toHaveBeenCalled()
  })

  it('cadastra com o aviso da exclusão visível e mantém o aviso após o sucesso', async () => {
    const { onRetry, mutations } = renderPanel({
      mutations: makeMutations({
        uncertainDeletions: [uncertainDeletion],
      }),
    })

    const form = openCreateForm()

    // O aviso permanece visível com o formulário aberto.
    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()

    fireEvent.change(form.getByLabelText('Nome da disciplina'), {
      target: { value: 'Direito Administrativo' },
    })

    fireEvent.click(
      form.getByRole('button', { name: 'Cadastrar disciplina' }),
    )

    await waitFor(() => {
      expect(mutations.createDiscipline).toHaveBeenCalledWith({
        nome: 'Direito Administrativo',
        ordem: 3,
      })
    })

    await waitFor(() => {
      expect(
        screen.queryByRole('form', {
          name: 'Formulário de cadastro de disciplina',
        }),
      ).not.toBeInTheDocument()
    })

    expect(onRetry).toHaveBeenCalled()
    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Editar' })[0]).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Excluir' })[0]).toBeDisabled()
  })

  it('libera o CTA de primeira disciplina durante uma exclusão incerta', () => {
    renderPanel({
      listState: makeState({ data: [] }),
      mutations: makeMutations({
        uncertainDeletions: [uncertainDeletion],
      }),
    })

    const cta = screen.getByRole('button', {
      name: 'Cadastrar primeira disciplina',
    })
    expect(cta).toBeEnabled()

    fireEvent.click(cta)

    expect(
      screen.getByRole('form', {
        name: 'Formulário de cadastro de disciplina',
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
  })

  it('exibe cadastro incerto e exclusão incerta como avisos independentes', async () => {
    const mutations = makeMutations({
      uncertainDeletions: [uncertainDeletion],
    })
    const { onBack, rerender } = renderPanel({ mutations })

    openCreateForm()

    const uncertainCreateMutations = makeMutations({
      uncertainDeletions: [uncertainDeletion],
      state: {
        status: 'uncertain',
        mode: 'create',
        message: 'Não foi possível confirmar o resultado do cadastro.',
      },
      createDiscipline: mutations.createDiscipline,
      reconcile: mutations.reconcile,
      reconcileDelete: mutations.reconcileDelete,
    })

    mocks.useContestDisciplineMutations.mockReturnValue(
      uncertainCreateMutations,
    )

    rerender(<ContestDisciplinesPanel contest={contest} onBack={onBack} />)

    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Resultado da operação ainda não confirmado'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Voltar ao concurso' }),
    ).toBeDisabled()

    // Consultar a exclusão não remove a pendência do cadastro.
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direito Constitucional',
      }),
    )

    await waitFor(() => {
      expect(mutations.reconcileDelete).toHaveBeenCalledWith(1)
    })

    expect(
      screen.getByText('Resultado da operação ainda não confirmado'),
    ).toBeInTheDocument()

    // Consultar o cadastro não remove a pendência da exclusão.
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar antes de tentar novamente',
      }),
    )

    await waitFor(() => {
      expect(mutations.reconcile).toHaveBeenCalledTimes(1)
    })

    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
    expect(mutations.createDiscipline).not.toHaveBeenCalled()
    expect(mutations.deleteDiscipline).not.toHaveBeenCalled()
  })

  it('exibe resultado e Consultando somente no registro de exclusão correspondente', () => {
    const anotherDeletion = {
      ...uncertainDeletion,
      disciplineId: 2,
      disciplineName: 'Língua Portuguesa',
      ordem: 1,
    }

    renderPanel({
      mutations: makeMutations({
        uncertainDeletions: [uncertainDeletion, anotherDeletion],
        deleteReconciliationResults: {
          1: { status: 'exists', discipline: disciplinas[0] },
          2: {
            status: 'unavailable',
            message: 'Falha ao consultar disciplina',
          },
        },
        isReconciling: true,
        deleteResolutionInProgress: {
          disciplineId: 2,
          action: 'reconcile',
        },
      }),
    })

    expect(
      screen.getAllByText('Resultado da exclusão ainda não confirmado'),
    ).toHaveLength(2)
    expect(
      screen.getByText(/ela existe no momento da consulta/i),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Falha ao consultar disciplina'),
    ).toBeInTheDocument()
    // Nomes acessíveis distinguem os avisos (M1 da revisão).
    expect(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direito Constitucional',
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Língua Portuguesa',
      }),
    ).toHaveTextContent('Consultando...')
    expect(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Língua Portuguesa',
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Cadastrar disciplina' }),
    ).toBeDisabled()
  })

  it('reconciliar a exclusão com o formulário aberto atualiza a lista sem fechar o formulário', async () => {
    const mutations = makeMutations({
      uncertainDeletions: [uncertainDeletion],
      reconcileDelete: vi.fn().mockResolvedValue({ status: 'deleted' }),
    })
    const { onBack, onRetry, rerender } = renderPanel({ mutations })

    openCreateForm()

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direito Constitucional',
      }),
    )

    await waitFor(() => {
      expect(mutations.reconcileDelete).toHaveBeenCalledWith(1)
    })

    expect(onRetry).toHaveBeenCalled()
    expect(
      screen.getByRole('form', {
        name: 'Formulário de cadastro de disciplina',
      }),
    ).toBeInTheDocument()

    // Com o registro removido pelo hook, o aviso some e o
    // formulário continua aberto.
    mocks.useContestDisciplineMutations.mockReturnValue(
      makeMutations({
        createDiscipline: mutations.createDiscipline,
        reconcileDelete: mutations.reconcileDelete,
      }),
    )

    rerender(<ContestDisciplinesPanel contest={contest} onBack={onBack} />)

    expect(
      screen.queryByText('Resultado da exclusão ainda não confirmado'),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('form', {
        name: 'Formulário de cadastro de disciplina',
      }),
    ).toBeInTheDocument()
  })

  it('permite cancelar o cadastro com somente uma exclusão incerta', () => {
    const { mutations } = renderPanel({
      mutations: makeMutations({
        uncertainDeletions: [uncertainDeletion],
      }),
    })

    const form = openCreateForm()

    fireEvent.click(form.getByRole('button', { name: 'Cancelar' }))

    expect(
      screen.queryByRole('form', {
        name: 'Formulário de cadastro de disciplina',
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Voltar ao concurso' }),
    ).toBeEnabled()
    expect(mutations.createDiscipline).not.toHaveBeenCalled()
  })

  it('edita outra disciplina e preserva o aviso da exclusão incerta', async () => {
    const { mutations } = renderPanel({
      mutations: makeMutations({
        uncertainDeletions: [uncertainDeletion],
      }),
    })

    const form = openEditForm(1)

    expect(form.getByLabelText('Nome da disciplina')).toHaveValue(
      'Língua Portuguesa',
    )

    fireEvent.change(form.getByLabelText('Nome da disciplina'), {
      target: { value: 'Língua Portuguesa Atualizada' },
    })
    fireEvent.click(form.getByRole('button', { name: 'Salvar alterações' }))

    await waitFor(() => {
      expect(mutations.updateDiscipline).toHaveBeenCalledWith(
        2,
        { nome: 'Língua Portuguesa Atualizada', ordem: 1 },
        'Língua Portuguesa',
      )
    })

    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
  })

  it('exclui outra disciplina pelo modal normal e preserva a pendência', async () => {
    const { mutations } = renderPanel({
      mutations: makeMutations({
        uncertainDeletions: [uncertainDeletion],
      }),
    })

    fireEvent.click(screen.getAllByRole('button', { name: 'Excluir' })[2])

    const dialog = screen.getByRole('dialog', {
      name: 'Excluir disciplina',
    })
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByText(/Raciocínio Lógico/)).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', { name: 'Excluir disciplina' }),
    )

    await waitFor(() => {
      expect(mutations.deleteDiscipline).toHaveBeenCalledWith(
        disciplinas[2],
      )
    })

    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
  })

  it('exibe dados e opções de resolução após consulta que encontra a disciplina', () => {
    renderPanel({
      mutations: makeMutations({
        uncertainDeletions: [uncertainDeletion],
        deleteReconciliationResults: {
          1: { status: 'exists', discipline: disciplinas[0] },
        },
      }),
    })

    expect(
      screen.getByText(/“Direito Constitucional”, ordem 0/),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/não garante que a requisição de exclusão anterior/i),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: 'Manter disciplina Direito Constitucional e liberar edição',
      }),
    ).toBeEnabled()
    expect(
      screen.getByRole('button', {
        name: 'Excluir novamente a disciplina Direito Constitucional',
      }),
    ).toBeEnabled()
  })

  it('pede confirmação explícita para manter a disciplina e atualiza a lista', async () => {
    const { mutations, onRetry } = renderPanel({
      mutations: makeMutations({
        uncertainDeletions: [uncertainDeletion],
        deleteReconciliationResults: {
          1: { status: 'exists', discipline: disciplinas[0] },
        },
      }),
    })

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Manter disciplina Direito Constitucional e liberar edição',
      }),
    )

    const dialog = screen.getByRole('dialog', { name: 'Manter disciplina' })
    expect(dialog).toBeInTheDocument()
    expect(
      within(dialog).getByText(
        /não garante que a requisição de exclusão anterior/i,
      ),
    ).toBeInTheDocument()
    expect(
      mutations.keepDisciplineAfterUncertainDelete,
    ).not.toHaveBeenCalled()

    fireEvent.click(
      screen.getByRole('button', { name: 'Manter disciplina' }),
    )

    await waitFor(() => {
      expect(
        mutations.keepDisciplineAfterUncertainDelete,
      ).toHaveBeenCalledWith(1)
    })
    expect(onRetry).toHaveBeenCalled()
  })

  it('pede confirmação no modal antes de excluir novamente', async () => {
    const { mutations, onRetry } = renderPanel({
      mutations: makeMutations({
        uncertainDeletions: [uncertainDeletion],
        deleteReconciliationResults: {
          1: { status: 'exists', discipline: disciplinas[0] },
        },
      }),
    })

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Excluir novamente a disciplina Direito Constitucional',
      }),
    )

    expect(
      screen.getByRole('dialog', { name: 'Excluir novamente' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/nova tentativa manual de exclusão/i),
    ).toBeInTheDocument()
    expect(screen.getByText(/tópicos e subtópicos/i)).toBeInTheDocument()
    expect(mutations.retryDeleteAfterUncertain).not.toHaveBeenCalled()

    fireEvent.click(
      screen.getByRole('button', { name: 'Excluir novamente' }),
    )

    await waitFor(() => {
      expect(mutations.retryDeleteAfterUncertain).toHaveBeenCalledWith(1)
    })
    expect(onRetry).toHaveBeenCalled()
  })

  it('mantém o aviso quando a nova tentativa continua incerta', async () => {
    const { mutations, onRetry } = renderPanel({
      mutations: makeMutations({
        uncertainDeletions: [uncertainDeletion],
        deleteReconciliationResults: {
          1: { status: 'exists', discipline: disciplinas[0] },
        },
        retryDeleteAfterUncertain: vi.fn().mockResolvedValue({
          status: 'unavailable',
          message: 'Não foi possível confirmar.',
        }),
      }),
    })

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Excluir novamente a disciplina Direito Constitucional',
      }),
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Excluir novamente' }),
    )

    await waitFor(() => {
      expect(mutations.retryDeleteAfterUncertain).toHaveBeenCalledWith(1)
    })

    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
    expect(onRetry).not.toHaveBeenCalled()
  })

  it('resolver uma pendência mantém o aviso da outra', async () => {
    const anotherDeletion = {
      ...uncertainDeletion,
      disciplineId: 2,
      disciplineName: 'Língua Portuguesa',
      ordem: 1,
    }
    const mutations = makeMutations({
      uncertainDeletions: [uncertainDeletion, anotherDeletion],
      deleteReconciliationResults: {
        1: { status: 'exists', discipline: disciplinas[0] },
      },
    })
    const { onBack, rerender } = renderPanel({ mutations })

    expect(
      screen.getAllByText('Resultado da exclusão ainda não confirmado'),
    ).toHaveLength(2)

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Manter disciplina Direito Constitucional e liberar edição',
      }),
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Manter disciplina' }),
    )

    await waitFor(() => {
      expect(
        mutations.keepDisciplineAfterUncertainDelete,
      ).toHaveBeenCalledWith(1)
    })

    // Hook removeu só o registro resolvido.
    mocks.useContestDisciplineMutations.mockReturnValue(
      makeMutations({ uncertainDeletions: [anotherDeletion] }),
    )
    rerender(<ContestDisciplinesPanel contest={contest} onBack={onBack} />)

    expect(
      screen.getAllByText('Resultado da exclusão ainda não confirmado'),
    ).toHaveLength(1)
    expect(
      screen.getByText(/Exclusão de “Língua Portuguesa” não confirmada/),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Editar' })[0]).toBeEnabled()
    expect(screen.getAllByRole('button', { name: 'Editar' })[1]).toBeDisabled()
  })

  it('não atualiza a lista pela resolução com sync-failed global ativo', async () => {
    const { mutations, onRetry } = renderPanel({
      mutations: makeMutations({
        state: {
          status: 'sync-failed',
          mode: 'create',
          message: 'A lista não pôde ser atualizada.',
        },
        uncertainDeletions: [uncertainDeletion],
        reconcileDelete: vi
          .fn()
          .mockResolvedValue({ status: 'deleted' }),
      }),
    })

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direito Constitucional',
      }),
    )

    await waitFor(() => {
      expect(mutations.reconcileDelete).toHaveBeenCalledWith(1)
    })

    // A atualização fica para o botão do aviso global (M2).
    expect(onRetry).not.toHaveBeenCalled()
    expect(
      screen.getByText('Operação realizada, mas a lista não foi atualizada'),
    ).toBeInTheDocument()
  })

  it('desabilita manter e excluir novamente com cadastro incerto pendente', () => {
    renderPanel({
      mutations: makeMutations({
        state: {
          status: 'uncertain',
          mode: 'create',
          message: 'Não foi possível confirmar o cadastro.',
        },
        uncertainDeletions: [uncertainDeletion],
        deleteReconciliationResults: {
          1: { status: 'exists', discipline: disciplinas[0] },
        },
      }),
    })

    expect(
      screen.getByRole('button', {
        name: 'Manter disciplina Direito Constitucional e liberar edição',
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', {
        name: 'Excluir novamente a disciplina Direito Constitucional',
      }),
    ).toBeDisabled()
    // Consultar continua permitido: não interfere no cadastro.
    expect(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direito Constitucional',
      }),
    ).toBeEnabled()
  })
  it.each([
    [
      'sync-failed',
      {
        status: 'sync-failed',
        mode: 'create',
        message: 'A lista não pôde ser atualizada.',
      },
    ],
    [
      'not-found',
      { status: 'not-found', message: 'Disciplina não encontrada.' },
    ],
  ])(
    'desabilita manter e excluir novamente com %s global, mantendo consultar liberado',
    (_status, state) => {
      renderPanel({
        mutations: makeMutations({
          state,
          uncertainDeletions: [uncertainDeletion],
          deleteReconciliationResults: {
            1: { status: 'exists', discipline: disciplinas[0] },
          },
        }),
      })

      expect(
        screen.getByRole('button', {
          name: 'Manter disciplina Direito Constitucional e liberar edição',
        }),
      ).toBeDisabled()
      expect(
        screen.getByRole('button', {
          name: 'Excluir novamente a disciplina Direito Constitucional',
        }),
      ).toBeDisabled()
      expect(
        screen.getByRole('button', {
          name: 'Consultar novamente a exclusão de Direito Constitucional',
        }),
      ).toBeEnabled()
    },
  )

  it('modal de excluir novamente mostra nome e ordem atuais da consulta', () => {
    renderPanel({
      mutations: makeMutations({
        uncertainDeletions: [uncertainDeletion],
        deleteReconciliationResults: {
          1: {
            status: 'exists',
            discipline: {
              ...disciplinas[0],
              nome: 'Direito Constitucional Renomeado',
              ordem: 7,
            },
          },
        },
      }),
    })

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Excluir novamente a disciplina Direito Constitucional',
      }),
    )

    const dialog = screen.getByRole('dialog', {
      name: 'Excluir novamente',
    })
    expect(
      within(dialog).getByText(
        /Direito Constitucional Renomeado.*ordem 7/,
      ),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText(/nova consulta será feita/i),
    ).toBeInTheDocument()
  })

})

describe('ContestDisciplinesPanel — edições incertas', () => {
  it('aviso de edição incerta protege só a disciplina pendente e cadastro segue livre', () => {
    renderPanel({
      mutations: makeMutations({ uncertainEdits: [uncertainEdit] }),
    })

    expect(
      screen.getByText('Resultado da edição ainda não confirmado'),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Valores enviados: “Direito Constitucional Atualizado”, ordem 5/),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Editar' })[0]).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Excluir' })[0]).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Editar' })[1]).toBeEnabled()
    expect(screen.getAllByRole('button', { name: 'Excluir' })[1]).toBeEnabled()
    expect(
      screen.getByRole('button', { name: 'Cadastrar disciplina' }),
    ).toBeEnabled()
    expect(
      screen.getByRole('button', { name: 'Voltar ao concurso' }),
    ).toBeEnabled()
    expect(
      screen.getByRole('button', {
        name: 'Consultar novamente a edição de Direito Constitucional',
      }),
    ).toBeEnabled()
  })

  it('dados diferentes mostram atuais vs enviados, ressalva e decisões com confirmação', async () => {
    const { mutations, onRetry } = renderPanel({
      mutations: makeMutations({
        uncertainEdits: [uncertainEdit],
        editReconciliationResults: {
          1: { status: 'different', discipline: disciplinas[0] },
        },
      }),
    })

    expect(
      screen.getByText(/valores diferentes dos enviados: “Direito Constitucional”, ordem 0/),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/não garante que a requisição de edição anterior/i),
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Usar dados atuais de Direito Constitucional',
      }),
    )

    const keepDialog = screen.getByRole('dialog', {
      name: 'Usar dados atuais',
    })
    expect(
      within(keepDialog).getByText(/não pode ser cancelada retroativamente/i),
    ).toBeInTheDocument()
    expect(
      mutations.keepCurrentDisciplineAfterUncertainEdit,
    ).not.toHaveBeenCalled()

    fireEvent.click(
      within(keepDialog).getByRole('button', { name: 'Usar dados atuais' }),
    )

    await waitFor(() => {
      expect(
        mutations.keepCurrentDisciplineAfterUncertainEdit,
      ).toHaveBeenCalledWith(1)
    })
    expect(onRetry).toHaveBeenCalled()
  })

  it('reaplicar exige confirmação com valores enviados e atuais', async () => {
    const { mutations, onRetry } = renderPanel({
      mutations: makeMutations({
        uncertainEdits: [uncertainEdit],
        editReconciliationResults: {
          1: { status: 'different', discipline: disciplinas[0] },
        },
      }),
    })

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Reaplicar alterações de Direito Constitucional',
      }),
    )

    const dialog = screen.getByRole('dialog', {
      name: 'Reaplicar alterações',
    })
    expect(
      within(dialog).getByText(/Direito Constitucional Atualizado.*ordem 5/),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText(/dados atuais: “Direito Constitucional”, ordem 0/),
    ).toBeInTheDocument()
    expect(mutations.retryEditAfterUncertainOutcome).not.toHaveBeenCalled()

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Reaplicar alterações' }),
    )

    await waitFor(() => {
      expect(mutations.retryEditAfterUncertainOutcome).toHaveBeenCalledWith(1)
    })
    expect(onRetry).toHaveBeenCalled()
  })

  it('consultar que resolve atualiza a lista e fecha só o formulário da mesma disciplina', async () => {
    const mutations = makeMutations({
      uncertainEdits: [uncertainEdit],
      reconcileEdit: vi
        .fn()
        .mockResolvedValue({ status: 'missing' }),
    })
    const { onRetry } = renderPanel({ mutations })

    // Formulário de outra disciplina aberto: não fecha.
    openEditForm(1)
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar novamente a edição de Direito Constitucional',
      }),
    )

    await waitFor(() => {
      expect(mutations.reconcileEdit).toHaveBeenCalledWith(1)
    })
    expect(
      screen.getByRole('form', { name: 'Formulário de edição de disciplina' }),
    ).toBeInTheDocument()
    expect(onRetry).toHaveBeenCalled()
  })

  it('várias edições incertas têm avisos e indicadores independentes', () => {
    const anotherEdit = {
      ...uncertainEdit,
      disciplineId: 2,
      disciplineName: 'Língua Portuguesa',
      requested: { nome: 'Língua Portuguesa Atualizada', ordem: 1 },
    }
    renderPanel({
      mutations: makeMutations({
        uncertainEdits: [uncertainEdit, anotherEdit],
        editResolutionInProgress: { disciplineId: 2, action: 'reconcile' },
        isReconciling: true,
      }),
    })

    expect(
      screen.getAllByText('Resultado da edição ainda não confirmado'),
    ).toHaveLength(2)
    expect(
      screen.getByRole('button', {
        name: 'Consultar novamente a edição de Direito Constitucional',
      }),
    ).toHaveTextContent('Consultar novamente')
    expect(
      screen.getByRole('button', {
        name: 'Consultar novamente a edição de Língua Portuguesa',
      }),
    ).toHaveTextContent('Consultando...')
  })

  it('formulário da disciplina pendente fica protegido, cancelável e voltar libera após cancelar', async () => {
    const mutations = makeMutations()
    const { onBack, rerender } = renderPanel({ mutations })

    const form = openEditForm(0)
    fireEvent.change(form.getByLabelText('Nome da disciplina'), {
      target: { value: 'Direito Constitucional Atualizado' },
    })

    // PUT incerto: painel rerenderiza com a pendência persistida e
    // estado global ocioso.
    mocks.useContestDisciplineMutations.mockReturnValue(
      makeMutations({ uncertainEdits: [uncertainEdit] }),
    )
    rerender(<ContestDisciplinesPanel contest={contest} onBack={onBack} />)

    const protectedForm = within(
      screen.getByRole('form', {
        name: 'Formulário de edição de disciplina',
      }),
    )
    expect(protectedForm.getByLabelText('Nome da disciplina')).toBeDisabled()
    expect(
      protectedForm.getByRole('button', { name: 'Salvar alterações' }),
    ).toBeDisabled()
    expect(
      protectedForm.getByRole('button', { name: 'Cancelar' }),
    ).toBeEnabled()
    // Aviso da coleção + aviso dentro do formulário protegido.
    expect(
      screen.getAllByText('Resultado da edição ainda não confirmado'),
    ).toHaveLength(2)

    fireEvent.click(
      protectedForm.getByRole('button', { name: 'Cancelar' }),
    )

    await waitFor(() => {
      expect(
        screen.queryByRole('form', {
          name: 'Formulário de edição de disciplina',
        }),
      ).not.toBeInTheDocument()
    })
    // Pendência permanece e voltar ao concurso está liberado.
    expect(
      screen.getByText('Resultado da edição ainda não confirmado'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Voltar ao concurso' }),
    ).toBeEnabled()
  })

  it('decisões de edição esperam sync-failed global, consultar liberado', () => {
    renderPanel({
      mutations: makeMutations({
        state: {
          status: 'sync-failed',
          mode: 'create',
          message: 'A lista não pôde ser atualizada.',
        },
        uncertainEdits: [uncertainEdit],
        editReconciliationResults: {
          1: { status: 'different', discipline: disciplinas[0] },
        },
      }),
    })

    expect(
      screen.getByRole('button', {
        name: 'Usar dados atuais de Direito Constitucional',
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', {
        name: 'Reaplicar alterações de Direito Constitucional',
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', {
        name: 'Consultar novamente a edição de Direito Constitucional',
      }),
    ).toBeEnabled()
  })
})
