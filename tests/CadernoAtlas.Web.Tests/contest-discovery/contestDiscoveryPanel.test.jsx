import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

afterEach(() => cleanup())
import ContestDiscoveryPanel from '../../../src/CadernoAtlas.Web/src/features/contest-discovery/ContestDiscoveryPanel'

const filters = {
  termo: '',
  uf: '',
  banca: '',
  escolaridade: '',
}

const concurso = {
  identificadorExterno: 'prefeitura-santa-maria-2026',
  orgao: 'Prefeitura de Santa Maria',
  esfera: 'Municipal',
  uf: 'RS',
  cidade: 'Santa Maria',
  banca: 'Banca de exemplo',
  vagas: 12,
  cadastroReserva: true,
  salarioMinimo: 2500,
  salarioMaximo: 5000,
  taxaMinima: 80,
  taxaMaxima: 120,
  niveis: ['medio', 'superior'],
  dataInicioInscricoes: '2026-12-01',
  dataFimInscricoes: '2026-12-20',
  dataProva: '2027-02-15',
  urlOrigem: 'https://example.org/concurso',
  urlEditalOuPaginaOficial: 'https://example.org/edital.pdf',
  conferidoEm: '2026-12-10',
}

const concursoSemDados = {
  identificadorExterno: 'concurso-sem-dados',
  orgao: 'Órgão sem dados',
  esfera: null,
  uf: null,
  cidade: null,
  banca: null,
  vagas: null,
  cadastroReserva: false,
  salarioMinimo: null,
  salarioMaximo: null,
  taxaMinima: null,
  taxaMaxima: null,
  niveis: [],
  dataInicioInscricoes: null,
  dataFimInscricoes: null,
  dataProva: null,
  urlOrigem: null,
  urlEditalOuPaginaOficial: null,
  conferidoEm: null,
}

const successState = {
  status: 'success',
  error: null,
  data: {
    metadados: {
      fonte: 'Vagalix',
      urlFonte: 'https://www.vagalix.com.br/',
      licenca: 'CC BY 4.0',
      urlLicenca: 'https://creativecommons.org/licenses/by/4.0/',
      atribuicao: 'Dados disponibilizados pela Vagalix.',
      dataReferencia: '2026-12-10',
      atualizadoEm: '2026-12-10T10:00:00Z',
      totalInformado: 1,
    },
    pagina: 1,
    tamanhoPagina: 20,
    totalFiltrado: 21,
    totalPaginas: 2,
    concursos: [concurso],
  },
}

function renderPanel(overrides = {}) {
  const props = {
    filters,
    state: successState,
    updateFilter: vi.fn(),
    search: vi.fn(),
    clearFilters: vi.fn(),
    goToPage: vi.fn(),
    retry: vi.fn(),
    selectedContest: null,
    importState: { status: 'idle' },
    isImportSubmitting: false,
    isReconciling: false,
    selectionBlockReason: null,
    importedIdentifiers: new Set(),
    importedOriginsState: {
      status: 'success',
      concursos: [],
      error: null,
    },
    onRetryImportedOrigins: vi.fn(),
    onSelectContest: vi.fn(),
    onImport: vi.fn(),
    onReconcile: vi.fn(),
    onCancelImport: vi.fn(),
    ...overrides,
  }

  render(<ContestDiscoveryPanel {...props} />)
  return props
}

describe('ContestDiscoveryPanel', () => {
  it('exibe os dados do concurso, a proveniência e os links de origem', () => {
    renderPanel()

    expect(screen.getByRole('region', {
      name: 'Resultados da descoberta de concursos',
    })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Prefeitura de Santa Maria' })).toBeInTheDocument()
    expect(screen.getByText('Municipal · Santa Maria, RS')).toBeInTheDocument()
    expect(screen.getByText('12 vagas · Cadastro reserva')).toBeInTheDocument()
    expect(screen.getByText(/R\$\s?2\.500,00 a R\$\s?5\.000,00/)).toBeInTheDocument()
    expect(screen.getByText('Médio, Superior')).toBeInTheDocument()
    expect(screen.getByText('Dados disponibilizados pela Vagalix.')).toBeInTheDocument()
    expect(screen.getByText(/Licença:\s*CC BY 4\.0/)).toBeInTheDocument()
    expect(screen.getByText('Total informado pela fonte: 1')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Abrir página de origem' })).toHaveAttribute('href', concurso.urlOrigem)
    expect(screen.getByRole('link', { name: 'Consultar edital ou página oficial' })).toHaveAttribute('href', concurso.urlEditalOuPaginaOficial)
  })

  it('exibe datas, taxa, banca e metadados da fonte', () => {
    renderPanel()

    expect(screen.getByText('Banca de exemplo')).toBeInTheDocument()
    expect(screen.getByText(/R\$\s?80,00 a R\$\s?120,00/)).toBeInTheDocument()
    expect(screen.getByText('01/12/2026 a 20/12/2026')).toBeInTheDocument()
    expect(screen.getByText('15/02/2027')).toBeInTheDocument()
    expect(screen.getByText(/21 resultados/)).toBeInTheDocument()
    expect(screen.getByText(/Referência:\s*10\/12\/2026/)).toBeInTheDocument()
    expect(screen.getByText(/Atualizado em:\s*10\/12\/2026/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Site da fonte' })).toHaveAttribute('href', 'https://www.vagalix.com.br/')
    expect(screen.getByRole('link', { name: 'Consultar licença' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/')
  })

  it('exibe "Não informado" quando os dados do concurso estão ausentes', () => {
    renderPanel({
      state: {
        ...successState,
        data: {
          ...successState.data,
          pagina: 1,
          totalPaginas: 1,
          totalFiltrado: 1,
          concursos: [concursoSemDados],
        },
      },
    })

    expect(screen.getByRole('heading', { name: 'Órgão sem dados' })).toBeInTheDocument()
    expect(screen.getByText('Localidade não informada')).toBeInTheDocument()
    expect(screen.getAllByText('Não informado')).toHaveLength(4)
    expect(screen.getAllByText('Não informada')).toHaveLength(3)
    expect(screen.queryByRole('link', { name: 'Abrir página de origem' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Consultar edital ou página oficial' })).not.toBeInTheDocument()
    expect(screen.queryByText('Banca de exemplo')).not.toBeInTheDocument()
  })

  it('exibe faixa com um só limite quando só há mínimo ou só há máximo', () => {
    renderPanel({
      state: {
        ...successState,
        data: {
          ...successState.data,
          pagina: 1,
          totalPaginas: 1,
          totalFiltrado: 1,
          concursos: [{
            ...concurso,
            salarioMinimo: 3000,
            salarioMaximo: null,
            taxaMinima: null,
            taxaMaxima: 100,
          }],
        },
      },
    })

    expect(screen.getByText(/A partir de R\$\s?3\.000,00/)).toBeInTheDocument()
    expect(screen.getByText(/Até R\$\s?100,00/)).toBeInTheDocument()
  })

  it('envia os filtros atuais ao solicitar uma busca', () => {
    const props = renderPanel({
      filters: { ...filters, termo: 'Prefeitura', uf: 'RS' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Buscar concursos' }))

    expect(props.search).toHaveBeenCalledTimes(1)
  })

  it('atualiza os filtros ao digitar e ao trocar a escolaridade', () => {
    const props = renderPanel()

    fireEvent.change(screen.getByLabelText('Termo'), { target: { value: 'IBGE' } })
    expect(props.updateFilter).toHaveBeenCalledWith('termo', 'IBGE')

    fireEvent.change(screen.getByLabelText('UF'), { target: { value: 'rs' } })
    expect(props.updateFilter).toHaveBeenCalledWith('uf', 'RS')

    fireEvent.change(screen.getByLabelText('Banca'), { target: { value: 'Cesgranrio' } })
    expect(props.updateFilter).toHaveBeenCalledWith('banca', 'Cesgranrio')

    fireEvent.change(screen.getByLabelText('Escolaridade'), { target: { value: 'superior' } })
    expect(props.updateFilter).toHaveBeenCalledWith('escolaridade', 'superior')
  })

  it('limpa os filtros quando solicitado', () => {
    const props = renderPanel({
      filters: { ...filters, banca: 'Banca de exemplo' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }))

    expect(props.clearFilters).toHaveBeenCalledTimes(1)
  })

  it('oculta o botão de limpar filtros quando não há filtros', () => {
    renderPanel()

    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument()
  })

  it('oferece revisão e seleciona o concurso correspondente', () => {
    const props = renderPanel()

    fireEvent.click(screen.getByRole('button', { name: 'Revisar para importar' }))

    expect(props.onSelectContest).toHaveBeenCalledWith(concurso)
  })

  it('desabilita a seleção e explica o bloqueio durante uma operação pendente', () => {
    const reason = 'A importação está em andamento. Aguarde antes de selecionar outro concurso.'
    renderPanel({
      selectionBlockReason: reason,
    })

    expect(screen.getByRole('status')).toHaveTextContent(reason)
    expect(screen.getByRole('button', { name: 'Revisar para importar' })).toBeDisabled()
  })

  it('permite navegar entre páginas e respeita os limites', () => {
    const props = renderPanel()

    expect(screen.getByText('Página 1 de 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Próxima' }))
    expect(props.goToPage).toHaveBeenCalledWith(2)
  })

  it('respeita o limite da última página', () => {
    const props = renderPanel({
      state: {
        ...successState,
        data: { ...successState.data, pagina: 2, totalPaginas: 2 },
      },
    })

    expect(screen.getByText('Página 2 de 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Anterior' })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: 'Próxima' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Anterior' }))
    expect(props.goToPage).toHaveBeenCalledWith(1)
  })

  it('oculta a paginação quando há no máximo uma página', () => {
    renderPanel({
      state: {
        ...successState,
        data: { ...successState.data, pagina: 1, totalPaginas: 1, totalFiltrado: 1 },
      },
    })

    expect(screen.queryByRole('navigation', { name: 'Paginação dos concursos' })).not.toBeInTheDocument()
  })

  it('apresenta estado de carregamento', () => {
    renderPanel({
      state: { status: 'loading', data: null, error: null },
    })

    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.getByText(/Consultando o catálogo/)).toBeInTheDocument()
  })

  it('apresenta erro genérico e oferece nova tentativa', () => {
    const props = renderPanel({
      state: {
        status: 'error',
        data: null,
        error: 'Falha de rede.',
      },
    })

    expect(screen.getByText('Não foi possível consultar os concursos')).toBeInTheDocument()
    expect(screen.getByText('Falha de rede.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }))
    expect(props.retry).toHaveBeenCalledTimes(1)
  })

  it('oferece nova tentativa quando o catálogo externo está indisponível', () => {
    const props = renderPanel({
      state: {
        status: 'unavailable',
        data: null,
        error: 'A fonte externa está desabilitada.',
      },
    })

    expect(screen.getByText('Catálogo externo indisponível')).toBeInTheDocument()
    expect(screen.getByText('A fonte externa está desabilitada.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }))
    expect(props.retry).toHaveBeenCalledTimes(1)
  })

  it('apresenta estado vazio quando a busca não retorna resultados', () => {
    renderPanel({
      state: {
        ...successState,
        data: { ...successState.data, totalFiltrado: 0, totalPaginas: 0, concursos: [] },
      },
    })

    expect(screen.getByRole('heading', { name: 'Nenhum concurso encontrado' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Paginação dos concursos' })).not.toBeInTheDocument()
  })
})
