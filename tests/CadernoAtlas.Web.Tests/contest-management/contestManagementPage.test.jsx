import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  useContestManagement: vi.fn(),
  useContestManagementMutations: vi.fn(),
}))

vi.mock(
  '../../../src/CadernoAtlas.Web/src/features/contest-management/useContestManagement',
  () => ({
    useContestManagement: mocks.useContestManagement,
  }),
)

vi.mock(
  '../../../src/CadernoAtlas.Web/src/features/contest-management/useContestManagementMutations',
  () => ({
    useContestManagementMutations: mocks.useContestManagementMutations,
  }),
)

vi.mock(
  '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/ContestDisciplinesPanel',
  () => ({
    default: ({ contest, onBack }) => (
      <section aria-label={`Disciplinas de ${contest.nome}`}>
        <h2>Disciplinas de {contest.nome}</h2>
        <button type="button" onClick={onBack}>
          Voltar ao concurso
        </button>
      </section>
    ),
  }),
)

import ContestManagementPage from '../../../src/CadernoAtlas.Web/src/pages/ContestManagementPage'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const contests = [
  {
    id: 1,
    nome: 'Concurso Nacional Unificado',
    orgao: 'Ministério da Gestão',
    banca: 'Fundação Cesgranrio',
    numeroEdital: '01/2027',
    dataPublicacao: '2026-12-01',
    dataProva: '2027-03-15',
    criadoEm: '2026-12-11T12:00:00Z',
    origensExternas: [
      {
        codigoFonte: 'vagalix',
        identificadorExterno: 'cnu-2027',
        nomeFonte: 'Vagalix',
        urlFonte: 'https://exemplo.com',
        urlOrigem: 'https://exemplo.com/origem',
        urlEditalOuPaginaOficial: 'https://exemplo.com/edital',
        licenca: 'CC BY 4.0',
        urlLicenca: 'https://creativecommons.org/licenses/by/4.0/',
        atribuicao: 'Dados disponibilizados pela fonte.',
        dataReferenciaCatalogo: '2026-12-10',
        catalogoAtualizadoEm: null,
        importadoEmUtc: '2026-12-11T12:00:00Z',
      },
    ],
  },
  {
    id: 2,
    nome: 'Concurso Municipal de Santa Maria',
    orgao: 'Prefeitura de Santa Maria',
    banca: 'Banca Exemplo',
    numeroEdital: null,
    dataPublicacao: null,
    dataProva: null,
    criadoEm: '2026-12-11T12:00:00Z',
    origensExternas: [],
  },
]

function makeState(overrides = {}) {
  return {
    status: 'success',
    data: contests,
    error: null,
    ...overrides,
  }
}

function makeMutations(overrides = {}) {
  return {
    state: { status: 'idle' },
    isSubmitting: false,
    isReconciling: false,
    createContest: vi.fn().mockResolvedValue(contests[1]),
    updateContest: vi.fn().mockResolvedValue(contests[0]),
    reconcile: vi.fn().mockResolvedValue(contests[0]),
    stopTrackingUncertainMutation: vi.fn().mockReturnValue(true),
    reset: vi.fn(),
    ...overrides,
  }
}

function renderPage(state = makeState(), mutations = makeMutations()) {
  const onRetry = vi.fn()

  mocks.useContestManagement.mockReturnValue({
    state,
    retry: onRetry,
  })
  mocks.useContestManagementMutations.mockReturnValue(mutations)

  render(<ContestManagementPage active />)

  return { onRetry, mutations }
}

describe('ContestManagementPage', () => {
  it('exibe a lista de concursos cadastrados', () => {
    renderPage()

    expect(screen.getByRole('heading', { name: 'Meus concursos' })).toBeInTheDocument()
    expect(screen.getByText('Concurso Nacional Unificado')).toBeInTheDocument()
    expect(screen.getByText('Concurso Municipal de Santa Maria')).toBeInTheDocument()
  })

  it('permite pesquisar pelo nome, órgão e banca sem diferenciar acentos', () => {
    renderPage()

    const search = screen.getByRole('searchbox', {
      name: 'Buscar por nome, órgão ou banca',
    })

    fireEvent.change(search, { target: { value: 'ministerio' } })

    expect(screen.getByText('Concurso Nacional Unificado')).toBeInTheDocument()
    expect(screen.queryByText('Concurso Municipal de Santa Maria')).not.toBeInTheDocument()

    fireEvent.change(search, { target: { value: 'cesgranrio' } })

    expect(screen.getByText('Concurso Nacional Unificado')).toBeInTheDocument()
    expect(screen.queryByText('Concurso Municipal de Santa Maria')).not.toBeInTheDocument()

    fireEvent.change(search, { target: { value: 'Prefeitura de Santa Maria' } })

    expect(screen.getByText('Concurso Municipal de Santa Maria')).toBeInTheDocument()
    expect(screen.queryByText('Concurso Nacional Unificado')).not.toBeInTheDocument()
  })

  it('oculta os detalhes quando o concurso selecionado não corresponde à busca', () => {
    renderPage()

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Ver detalhes' })[1],
    )

    expect(
      screen.getByRole('region', {
        name: 'Concurso Municipal de Santa Maria',
      }),
    ).toBeInTheDocument()

    const search = screen.getByRole('searchbox', {
      name: 'Buscar por nome, órgão ou banca',
    })

    fireEvent.change(search, {
      target: { value: 'cesgranrio' },
    })

    expect(
      screen.queryByRole('region', {
        name: 'Concurso Municipal de Santa Maria',
      }),
    ).not.toBeInTheDocument()

    expect(
      screen.getByText('Selecione um concurso'),
    ).toBeInTheDocument()
  })

  it('mostra os detalhes de um concurso manual', () => {
    renderPage()

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Ver detalhes' })[1],
    )

    const details = screen.getByRole('region', {
      name: 'Concurso Municipal de Santa Maria',
    })

    expect(within(details).getByText('Cadastro manual')).toBeInTheDocument()
    expect(within(details).getByText('Banca Exemplo')).toBeInTheDocument()
    expect(
      within(details).getByText('Este concurso foi cadastrado manualmente.'),
    ).toBeInTheDocument()
  })

  it('mantém o contexto do concurso ao abrir disciplinas e voltar aos detalhes', () => {
    renderPage()

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Ver detalhes' })[0],
    )

    fireEvent.click(
      screen.getByRole('button', { name: 'Gerenciar disciplinas' }),
    )

    expect(
      screen.getByRole('region', {
        name: `Disciplinas de ${contests[0].nome}`,
      }),
    ).toBeInTheDocument()

    const otherContestSelection = screen.getByRole('button', {
      name: 'Ver detalhes',
    })
    expect(otherContestSelection).toBeDisabled()
    fireEvent.click(otherContestSelection)

    expect(
      screen.getByRole('region', {
        name: `Disciplinas de ${contests[0].nome}`,
      }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('region', {
        name: `Disciplinas de ${contests[1].nome}`,
      }),
    ).not.toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', { name: 'Voltar ao concurso' }),
    )

    expect(screen.getByRole('button', { name: 'Editar concurso' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Gerenciar disciplinas' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ver detalhes' })).toBeEnabled()
  })

  it('mostra a proveniência e os links de um concurso importado', () => {
    renderPage()

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Ver detalhes' })[0],
    )

    const details = screen.getByRole('region', {
      name: 'Concurso Nacional Unificado',
    })
    
    expect(within(details).getByText('Vagalix')).toBeInTheDocument()
    expect(within(details).getByText('cnu-2027')).toBeInTheDocument()
    expect(within(details).getByText('Dados disponibilizados pela fonte.')).toBeInTheDocument()

    expect(
      within(details).getByRole('link', {
        name: 'Consultar edital ou página oficial',
      }),
    ).toHaveAttribute('href', 'https://exemplo.com/edital')
  })

  it('não cria links para endereços externos com protocolo não permitido', () => {
    const unsafeContest = {
      ...contests[0],
      origensExternas: [
        {
          ...contests[0].origensExternas[0],
          urlOrigem: 'javascript:alert(1)',
        },
      ],
    }

    renderPage(makeState({ data: [unsafeContest] }))

    fireEvent.click(screen.getByRole('button', { name: 'Ver detalhes' }))

    expect(
      screen.queryByRole('link', { name: 'Registro de origem' }),
    ).not.toBeInTheDocument()
  })

  it('apresenta um estado vazio quando não há concursos cadastrados', () => {
    renderPage(makeState({ data: [] }))

    expect(screen.getByText('Nenhum concurso cadastrado')).toBeInTheDocument()
  })

  it('apresenta carregamento inicial', () => {
    renderPage({
      status: 'loading',
      data: null,
      error: null,
    })

    expect(screen.getByRole('status')).toHaveTextContent('Carregando concursos')
  })

  it('mantém o cadastro desabilitado enquanto a consulta inicial está pendente', () => {
    renderPage({
      status: 'loading',
      data: null,
      error: null,
    })

    const createButton = screen.getByRole('button', {
      name: 'Cadastrar concurso',
    })

    expect(createButton).toBeDisabled()
    expect(
      screen.queryByRole('form', {
        name: 'Formulário de cadastro de concurso',
      }),
    ).not.toBeInTheDocument()
  })

  it('desabilita novas operações durante a atualização e mantém os dados consultáveis', () => {
    renderPage(makeState({ status: 'loading' }))

    expect(
      screen.getByRole('button', { name: 'Cadastrar concurso' }),
    ).toBeDisabled()

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Ver detalhes' })[0],
    )

    const details = screen.getByRole('region', {
      name: 'Concurso Nacional Unificado',
    })
    expect(details).toBeInTheDocument()
    expect(
      within(details).getByRole('button', { name: 'Editar concurso' }),
    ).toBeDisabled()
  })

  it('desabilita novas operações após falha da atualização e mantém os dados consultáveis', () => {
    renderPage(makeState({
      status: 'error',
      error: 'Falha ao atualizar concursos.',
    }))

    expect(
      screen.getByRole('button', { name: 'Cadastrar concurso' }),
    ).toBeDisabled()

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Ver detalhes' })[0],
    )

    const details = screen.getByRole('region', {
      name: 'Concurso Nacional Unificado',
    })
    expect(details).toBeInTheDocument()
    expect(
      within(details).getByRole('button', { name: 'Editar concurso' }),
    ).toBeDisabled()
  })

  it('permite tentar novamente depois de uma falha inicial', () => {
    const { onRetry } = renderPage({
      status: 'error',
      data: null,
      error: 'Falha de rede',
    })

    expect(screen.getByRole('alert')).toHaveTextContent('Falha de rede')

    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }))

    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('coordena a criação e atualiza a lista após o sucesso', async () => {
    const mutations = makeMutations()
    const { onRetry } = renderPage(makeState(), mutations)

    fireEvent.click(
      screen.getByRole('button', { name: 'Cadastrar concurso' }),
    )

    const form = screen.getByRole('form', {
      name: 'Formulário de cadastro de concurso',
    })
    fireEvent.change(within(form).getByLabelText('Nome do concurso'), {
      target: { value: 'Novo concurso' },
    })
    fireEvent.change(within(form).getByLabelText('Órgão'), {
      target: { value: 'Órgão de exemplo' },
    })
    fireEvent.click(
      within(form).getByRole('button', { name: 'Cadastrar concurso' }),
    )

    await waitFor(() => {
      expect(mutations.createContest).toHaveBeenCalledWith({
        nome: 'Novo concurso',
        orgao: 'Órgão de exemplo',
        banca: null,
        numeroEdital: null,
        dataPublicacao: null,
        dataProva: null,
      })
    })

    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(
      screen.queryByRole('form', {
        name: 'Formulário de cadastro de concurso',
      }),
    ).not.toBeInTheDocument()
  })

  it('encerra o formulário e atualiza a lista ao liberar o acompanhamento incerto', () => {
    const mutations = makeMutations({
      state: {
        status: 'uncertain',
        mode: 'create',
        message: 'O cadastro ainda não foi confirmado.',
      },
    })
    const { onRetry } = renderPage(makeState(), mutations)

    fireEvent.click(
      screen.getByRole('button', { name: 'Cadastrar concurso' }),
    )

    expect(
      screen.getByRole('form', {
        name: 'Formulário de cadastro de concurso',
      }),
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Encerrar acompanhamento e voltar à lista',
      }),
    )

    expect(mutations.stopTrackingUncertainMutation).toHaveBeenCalledTimes(1)
    expect(
      screen.queryByRole('form', {
        name: 'Formulário de cadastro de concurso',
      }),
    ).not.toBeInTheDocument()
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('mantém o formulário aberto quando não consegue liberar o acompanhamento', () => {
    const mutations = makeMutations({
      state: {
        status: 'uncertain',
        mode: 'create',
        message: 'O cadastro ainda não foi confirmado.',
      },
      stopTrackingUncertainMutation: vi.fn().mockReturnValue(false),
    })
    const { onRetry } = renderPage(makeState(), mutations)

    fireEvent.click(
      screen.getByRole('button', { name: 'Cadastrar concurso' }),
    )
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Encerrar acompanhamento e voltar à lista',
      }),
    )

    expect(mutations.stopTrackingUncertainMutation).toHaveBeenCalledTimes(1)
    expect(
      screen.getByRole('form', {
        name: 'Formulário de cadastro de concurso',
      }),
    ).toBeInTheDocument()
    expect(onRetry).not.toHaveBeenCalled()
  })

  it('abre a edição do concurso selecionado e salva pelo identificador correto', async () => {
    const mutations = makeMutations()
    const { onRetry } = renderPage(makeState(), mutations)

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Ver detalhes' })[0],
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Editar concurso' }),
    )

    const form = screen.getByRole('form', {
      name: 'Formulário de edição de concurso',
    })
    expect(within(form).getByLabelText('Nome do concurso')).toHaveValue(
      contests[0].nome,
    )
    fireEvent.change(within(form).getByLabelText('Nome do concurso'), {
      target: { value: 'Concurso atualizado' },
    })
    fireEvent.click(
      within(form).getByRole('button', { name: 'Salvar alterações' }),
    )

    await waitFor(() => {
      expect(mutations.updateContest).toHaveBeenCalledWith(
        contests[0].id,
        expect.objectContaining({ nome: 'Concurso atualizado' }),
      )
    })

    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('mantém o formulário incerto até a reconciliação confirmar o cadastro', async () => {
    const mutations = makeMutations({
      state: {
        status: 'uncertain',
        mode: 'create',
        message: 'O cadastro ainda não foi confirmado.',
      },
    })
    const { onRetry } = renderPage(makeState(), mutations)

    fireEvent.click(
      screen.getByRole('button', { name: 'Cadastrar concurso' }),
    )

    expect(screen.getByRole('alert')).toHaveTextContent(
      'O cadastro ainda não foi confirmado.',
    )

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar antes de tentar novamente',
      }),
    )

    await waitFor(() => {
      expect(mutations.reconcile).toHaveBeenCalledTimes(1)
    })

    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(
      screen.queryByRole('form', {
        name: 'Formulário de cadastro de concurso',
      }),
    ).not.toBeInTheDocument()
  })
})