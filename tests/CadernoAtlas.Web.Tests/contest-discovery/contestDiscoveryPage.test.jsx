import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  useContestDiscoveries: vi.fn(),
  useContestImport: vi.fn(),
  useImportedContestOrigins: vi.fn(),
}))

const originalScrollIntoView = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'scrollIntoView',
)

let scrollIntoViewMock

vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-discovery/useContestDiscoveries', () => ({
  useContestDiscoveries: mocks.useContestDiscoveries,
}))

vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-discovery/useContestImport', () => ({
  useContestImport: mocks.useContestImport,
}))

vi.mock('../../../src/CadernoAtlas.Web/src/features/contest-discovery/useImportedContestOrigins', () => ({
  useImportedContestOrigins: mocks.useImportedContestOrigins,
}))

import ContestDiscoveryPage from '../../../src/CadernoAtlas.Web/src/pages/ContestDiscoveryPage'

afterEach(() => {
  cleanup()
  if (originalScrollIntoView) {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView)
  } else {
    delete HTMLElement.prototype.scrollIntoView
  }
  vi.clearAllMocks()
})

beforeEach(() => {
  scrollIntoViewMock = vi.fn()
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: scrollIntoViewMock,
  })
})

const filters = {
  termo: '',
  uf: '',
  banca: '',
  escolaridade: '',
}

const concursos = [
  {
    identificadorExterno: 'prefeitura-santa-maria-2027',
    orgao: 'Prefeitura de Santa Maria',
    esfera: 'Municipal',
    uf: 'RS',
    cidade: 'Santa Maria',
    banca: 'Banca Exemplo',
    vagas: 12,
    cadastroReserva: false,
    salarioMinimo: 2500,
    salarioMaximo: 5000,
    taxaMinima: 80,
    taxaMaxima: 120,
    niveis: ['medio'],
    dataInicioInscricoes: null,
    dataFimInscricoes: null,
    dataProva: '2027-03-15',
    urlOrigem: null,
    urlEditalOuPaginaOficial: null,
    conferidoEm: '2026-12-10',
  },
  {
    identificadorExterno: 'camara-porto-alegre-2027',
    orgao: 'Câmara de Porto Alegre',
    esfera: 'Municipal',
    uf: 'RS',
    cidade: 'Porto Alegre',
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
  },
]

const discovery = {
  filters,
  state: {
    status: 'success',
    data: {
      metadados: {
        fonte: 'Vagalix',
        urlFonte: null,
        licenca: 'CC BY 4.0',
        urlLicenca: null,
        atribuicao: 'Dados disponibilizados pela Vagalix.',
        dataReferencia: null,
        atualizadoEm: null,
        totalInformado: concursos.length,
      },
      pagina: 1,
      tamanhoPagina: 20,
      totalFiltrado: concursos.length,
      totalPaginas: 1,
      concursos,
    },
    error: null,
  },
  updateFilter: vi.fn(),
  search: vi.fn(),
  clearFilters: vi.fn(),
  goToPage: vi.fn(),
  retry: vi.fn(),
}

function makeImportState(overrides = {}) {
  return {
    state: { status: 'idle' },
    isSubmitting: false,
    isReconciling: false,
    importContest: vi.fn().mockResolvedValue(null),
    reconcile: vi.fn().mockResolvedValue(null),
    dismissRecoverableState: vi.fn(),
    ...overrides,
  }
}

function makeImportedOrigins(overrides = {}) {
  return {
    state: {
      status: 'success',
      concursos: [],
      error: null,
    },
    importedIdentifiers: new Set(),
    retry: vi.fn(),
    registerImported: vi.fn(),
    ...overrides,
  }
}

function renderPage(
  importState = makeImportState(),
  importedOrigins = makeImportedOrigins(),
) {
  mocks.useContestDiscoveries.mockReturnValue(discovery)
  mocks.useContestImport.mockReturnValue(importState)
  mocks.useImportedContestOrigins.mockReturnValue(importedOrigins)
  render(<ContestDiscoveryPage active />)
  return importState
}

describe('ContestDiscoveryPage import review integration', () => {
  it('opens the form for the selected discovery result', () => {
    const importState = renderPage()

    fireEvent.click(screen.getAllByRole('button', { name: 'Revisar para importar' })[1])

    expect(screen.getByLabelText('Nome do concurso')).toHaveValue('Câmara de Porto Alegre')
    expect(screen.getByLabelText('Órgão')).toHaveValue('Câmara de Porto Alegre')
    expect(importState.importContest).not.toHaveBeenCalled()
  })

  it('hides an unfinished review while imported contests are being checked and preserves completed confirmation', () => {
    const importState = makeImportState()
    const importedOrigins = makeImportedOrigins()
    mocks.useContestDiscoveries.mockReturnValue(discovery)
    mocks.useContestImport.mockReturnValue(importState)
    mocks.useImportedContestOrigins.mockReturnValue(importedOrigins)
    const { rerender } = render(<ContestDiscoveryPage active />)

    fireEvent.click(screen.getAllByRole('button', { name: 'Revisar para importar' })[0])
    expect(screen.getByLabelText('Nome do concurso')).toBeInTheDocument()

    importedOrigins.state = {
      status: 'loading',
      concursos: null,
      error: null,
    }
    rerender(<ContestDiscoveryPage active />)

    expect(screen.queryByLabelText('Nome do concurso')).not.toBeInTheDocument()

    const importedContest = {
      id: 42,
      nome: 'Prefeitura de Santa Maria',
      orgao: 'Prefeitura de Santa Maria',
      banca: 'Banca Exemplo',
      numeroEdital: null,
      dataPublicacao: null,
      dataProva: '2027-03-15',
      criadoEm: '2026-12-11T12:00:00Z',
      origensExternas: [{
        codigoFonte: 'vagalix',
        identificadorExterno: concursos[0].identificadorExterno,
      }],
    }
    importState.state = {
      status: 'success',
      concurso: importedContest,
    }
    importedOrigins.importedIdentifiers = new Set([
      concursos[0].identificadorExterno,
    ])
    importedOrigins.state = {
      status: 'success',
      concursos: [importedContest],
      error: null,
    }
    rerender(<ContestDiscoveryPage active />)

    expect(screen.getByText('Concurso importado com sucesso.')).toBeInTheDocument()
  })

  it('scrolls the page to the form when a contest is selected', () => {
    renderPage()

    fireEvent.click(screen.getAllByRole('button', { name: 'Revisar para importar' })[1])

    expect(screen.getByRole('region', { name: 'Revisar concurso' })).toBeInTheDocument()
    expect(scrollIntoViewMock).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'start',
    })
  })

  it('cancels the review and closes the form', () => {
    renderPage()

    fireEvent.click(screen.getAllByRole('button', { name: 'Revisar para importar' })[0])
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))

    expect(screen.queryByRole('form', {
      name: 'Formulário de revisão do concurso',
    })).not.toBeInTheDocument()
  })

  it('clears a 404 when cancelling and allows reviewing the same contest again', () => {
    let importState

    importState = makeImportState({
      state: {
        status: 'not-found',
        identificadorExterno: 'camara-porto-alegre-2027',
        message: 'Concurso não encontrado.',
      },
      dismissRecoverableState: vi.fn(() => {
        importState.state = { status: 'idle' }
      }),
    })

    renderPage(importState)

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Revisar para importar' })[1],
    )

    expect(screen.getByRole('alert')).toHaveTextContent('Concurso não encontrado.')

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Revisar para importar' })[1],
    )

    expect(screen.getByLabelText('Nome do concurso')).toHaveValue(
      'Câmara de Porto Alegre',
    )
    expect(screen.queryByText('Concurso não encontrado.')).not.toBeInTheDocument()

    expect(importState.dismissRecoverableState).toHaveBeenCalledWith(
      'camara-porto-alegre-2027',
    )
  })

  it('submits the selected external identifier with reviewed form values', async () => {
    const importState = renderPage()

    fireEvent.click(screen.getAllByRole('button', { name: 'Revisar para importar' })[1])
    fireEvent.change(screen.getByLabelText('Nome do concurso'), {
      target: { value: ' Edital da Câmara revisado ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar importação' }))

    await waitFor(() => expect(importState.importContest).toHaveBeenCalledWith(
      'camara-porto-alegre-2027',
      {
        nome: 'Edital da Câmara revisado',
        orgao: 'Câmara de Porto Alegre',
        banca: null,
        numeroEdital: null,
        dataPublicacao: null,
        dataProva: null,
      },
    ))
  })

  it('reconciles an uncertain import without submitting another POST', async () => {
    const importState = makeImportState()
    mocks.useContestDiscoveries.mockReturnValue(discovery)
    mocks.useContestImport.mockReturnValue(importState)
    const { rerender } = render(<ContestDiscoveryPage active />)

    fireEvent.click(screen.getAllByRole('button', { name: 'Revisar para importar' })[1])
    importState.state = {
      status: 'uncertain',
      identificadorExterno: 'camara-porto-alegre-2027',
      message: 'A importação ainda não foi confirmada.',
      reconciliationSource: 'unknown',
    }
    rerender(<ContestDiscoveryPage active />)
    fireEvent.click(screen.getByRole('button', { name: 'Consultar novamente' }))

    await waitFor(() => expect(importState.reconcile).toHaveBeenCalledTimes(1))
    expect(importState.importContest).not.toHaveBeenCalled()
  })

  it.each([
    [
      'envio',
      { isSubmitting: true },
      'A importação está em andamento. Aguarde antes de selecionar outro concurso.',
    ],
    [
      'reconciliação',
      { isReconciling: true },
      'A consulta de reconciliação está em andamento. Aguarde antes de selecionar outro concurso.',
    ],
    [
      'resultado incerto',
      {
        state: {
          status: 'uncertain',
          identificadorExterno: 'prefeitura-santa-maria-2027',
          message: 'A importação ainda não foi confirmada.',
          reconciliationSource: 'unknown',
        },
      },
      'A importação ainda precisa ser esclarecida. Consulte novamente antes de selecionar outro concurso.',
    ],
    [
      'conflito',
      {
        state: {
          status: 'conflict',
          identificadorExterno: 'prefeitura-santa-maria-2027',
          message: 'O cadastro já existe.',
        },
      },
      'A importação ainda precisa ser esclarecida. Consulte novamente antes de selecionar outro concurso.',
    ],
  ])('blocks selecting another contest during %s', (_label, overrides, reason) => {
    renderPage(makeImportState(overrides))

    expect(screen.getByRole('status')).toHaveTextContent(reason)
    expect(screen.getAllByRole('button', { name: 'Revisar para importar' })[1]).toBeDisabled()
  })

  it('mostra o marcador de importado e remove a ação de revisão', () => {
    renderPage(
      makeImportState(),
      makeImportedOrigins({
        importedIdentifiers: new Set([
          concursos[0].identificadorExterno,
        ]),
      }),
    )

    const card = screen.getByText(concursos[0].orgao).closest('article')

    expect(within(card).getByRole('status')).toHaveTextContent('Já importado')
    expect(
      within(card).queryByRole('button', { name: 'Revisar para importar' }),
    ).not.toBeInTheDocument()
  })

  it('bloqueia a revisão durante a consulta dos concursos internos', () => {
    renderPage(
      makeImportState(),
      makeImportedOrigins({
        state: {
          status: 'loading',
          concursos: null,
          error: null,
        },
      }),
    )

    expect(screen.getByText('Verificando os concursos já cadastrados...')).toBeInTheDocument()
    expect(
      screen.getAllByRole('button', { name: 'Revisar para importar' })
        .every((button) => button.disabled),
    ).toBe(true)
  })

  it('permite repetir a verificação quando a consulta falha', () => {
    const importedOrigins = makeImportedOrigins({
      state: {
        status: 'error',
        concursos: null,
        error: 'Falha ao consultar os concursos.',
      },
    })

    renderPage(makeImportState(), importedOrigins)

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Falha ao consultar os concursos.',
    )
    expect(
      screen.getAllByRole('button', { name: 'Revisar para importar' })
        .every((button) => button.disabled),
    ).toBe(true)

    fireEvent.click(
      screen.getByRole('button', { name: 'Tentar verificar novamente' }),
    )

    expect(importedOrigins.retry).toHaveBeenCalledTimes(1)
  })

  it('registra imediatamente a importação concluída na lista interna', async () => {
    const importedOrigins = makeImportedOrigins()
    const importedContest = {
      id: 42,
      nome: 'Prefeitura de Santa Maria',
      orgao: 'Prefeitura de Santa Maria',
      banca: 'Banca Exemplo',
      numeroEdital: null,
      dataPublicacao: null,
      dataProva: '2027-03-15',
      criadoEm: '2026-12-11T12:00:00Z',
      origensExternas: [{
        codigoFonte: 'vagalix',
        identificadorExterno: 'prefeitura-santa-maria-2027',
      }],
    }
    const importState = makeImportState({
      importContest: vi.fn().mockResolvedValue(importedContest),
    })

    renderPage(importState, importedOrigins)

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Revisar para importar' })[0],
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirmar importação' }),
    )

    await waitFor(() => {
      expect(importedOrigins.registerImported).toHaveBeenCalledWith(importedContest)
    })
  })
})
