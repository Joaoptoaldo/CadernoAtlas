import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import ContestImportForm from '../../../src/CadernoAtlas.Web/src/features/contest-discovery/ContestImportForm'

afterEach(() => cleanup())

const concurso = {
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
  niveis: ['medio', 'superior'],
  dataInicioInscricoes: '2027-01-01',
  dataFimInscricoes: '2027-02-01',
  dataProva: '2027-03-15',
  urlOrigem: 'https://example.org/concurso',
  urlEditalOuPaginaOficial: 'https://example.org/edital.pdf',
  conferidoEm: '2026-12-10',
}

const importedContest = {
  id: 42,
  nome: 'Concurso municipal',
  orgao: 'Prefeitura de Santa Maria',
  banca: 'Banca Exemplo',
  numeroEdital: null,
  dataPublicacao: null,
  dataProva: '2027-03-15',
  criadoEm: '2026-12-11T12:00:00Z',
  origensExternas: [{
    codigoFonte: 'vagalix',
    identificadorExterno: concurso.identificadorExterno,
  }],
}

function renderForm(overrides = {}) {
  const props = {
    concurso,
    state: { status: 'idle' },
    isSubmitting: false,
    isReconciling: false,
    onImport: vi.fn().mockResolvedValue(importedContest),
    onReconcile: vi.fn().mockResolvedValue(null),
    onCancel: vi.fn(),
    ...overrides,
  }

  render(<ContestImportForm {...props} />)
  return props
}

describe('ContestImportForm', () => {
  it('inicia nome e órgão com o órgão e sugere banca e data da prova', () => {
    renderForm()

    expect(screen.getByLabelText('Nome do concurso')).toHaveValue('Prefeitura de Santa Maria')
    expect(screen.getByLabelText('Órgão')).toHaveValue('Prefeitura de Santa Maria')
    expect(screen.getByLabelText('Banca (opcional)')).toHaveValue('Banca Exemplo')
    expect(screen.getByLabelText('Número do edital (opcional)')).toHaveValue('')
    expect(screen.getByLabelText('Data de publicação (opcional)')).toHaveValue('')
    expect(screen.getByLabelText('Data da prova (opcional)')).toHaveValue('2027-03-15')
  })

  it('não importa automaticamente ao abrir o formulário', () => {
    const props = renderForm()

    expect(props.onImport).not.toHaveBeenCalled()
  })

  it('exibe as informações de referência da fonte', () => {
    renderForm()

    expect(screen.getByText('Dados da fonte externa')).toBeInTheDocument()
    expect(screen.getByText('prefeitura-santa-maria-2027')).toBeInTheDocument()
    expect(screen.getByRole('link', {
      name: 'Consultar edital ou página oficial',
    })).toHaveAttribute('href', concurso.urlEditalOuPaginaOficial)
  })

  it('valida nome e órgão antes de enviar', async () => {
    const props = renderForm()

    fireEvent.change(screen.getByLabelText('Nome do concurso'), {
      target: { value: ' ' },
    })
    fireEvent.change(screen.getByLabelText('Órgão'), {
      target: { value: 'A' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar importação' }))

    expect(await screen.findByText('O nome deve possuir entre 2 e 150 caracteres.')).toBeInTheDocument()
    expect(screen.getByText('O órgão deve possuir entre 2 e 150 caracteres.')).toBeInTheDocument()
    expect(props.onImport).not.toHaveBeenCalled()
  })

  it('envia os dados revisados e normaliza campos opcionais vazios para null', async () => {
    const props = renderForm()

    fireEvent.change(screen.getByLabelText('Nome do concurso'), {
      target: { value: ' Concurso revisado ' },
    })
    fireEvent.change(screen.getByLabelText('Número do edital (opcional)'), {
      target: { value: ' Edital 01/2027 ' },
    })
    fireEvent.change(screen.getByLabelText('Data de publicação (opcional)'), {
      target: { value: '2026-12-20' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar importação' }))

    await waitFor(() => expect(props.onImport).toHaveBeenCalledWith(
      concurso.identificadorExterno,
      {
        nome: 'Concurso revisado',
        orgao: 'Prefeitura de Santa Maria',
        banca: 'Banca Exemplo',
        numeroEdital: 'Edital 01/2027',
        dataPublicacao: '2026-12-20',
        dataProva: '2027-03-15',
      },
    ))
  })

  it('envia campos opcionais como null quando permanecem vazios', async () => {
    const props = renderForm({
      concurso: { ...concurso, banca: null, dataProva: null },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar importação' }))

    await waitFor(() => expect(props.onImport).toHaveBeenCalledWith(
      concurso.identificadorExterno,
      {
        nome: 'Prefeitura de Santa Maria',
        orgao: 'Prefeitura de Santa Maria',
        banca: null,
        numeroEdital: null,
        dataPublicacao: null,
        dataProva: null,
      },
    ))
  })

  it('preserva os dados revisados quando a API retorna erro de validação', () => {
    renderForm({
      state: {
        status: 'validation-error',
        identificadorExterno: concurso.identificadorExterno,
        message: 'Dados inválidos.',
      },
    })

    expect(screen.getByRole('alert')).toHaveTextContent('Dados inválidos.')
    expect(screen.getByLabelText('Nome do concurso')).toHaveValue('Prefeitura de Santa Maria')
    expect(screen.getByRole('button', { name: 'Confirmar importação' })).toBeEnabled()
  })

  it('bloqueia o formulário enquanto a importação está incerta', () => {
    renderForm({
      state: {
        status: 'uncertain',
        identificadorExterno: concurso.identificadorExterno,
        message: 'A importação ainda não foi confirmada.',
        reconciliationSource: 'unknown',
      },
    })

    expect(screen.getByLabelText('Nome do concurso')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Confirmar importação' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Consultar novamente' })).toBeEnabled()
  })

  it('permite solicitar reconciliação sem enviar novamente o formulário', async () => {
    const props = renderForm({
      state: {
        status: 'uncertain',
        identificadorExterno: concurso.identificadorExterno,
        message: 'A importação ainda não foi confirmada.',
        reconciliationSource: 'unknown',
      },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Consultar novamente' }))

    await waitFor(() => expect(props.onReconcile).toHaveBeenCalledTimes(1))
    expect(props.onImport).not.toHaveBeenCalled()
  })

  it('apresenta o cadastro correspondente quando já estava importado', () => {
    renderForm({
      state: {
        status: 'already-imported',
        concurso: importedContest,
      },
    })

    expect(screen.getByRole('status')).toHaveTextContent('Este concurso já estava importado.')
    expect(screen.getByText('Cadastro interno #42.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Nome do concurso')).not.toBeInTheDocument()
  })

  it('apresenta confirmação quando a importação foi realizada agora', () => {
    renderForm({
      state: {
        status: 'success',
        concurso: importedContest,
      },
    })

    expect(screen.getByRole('status')).toHaveTextContent('Concurso importado com sucesso.')
    expect(screen.getByText('Cadastro interno #42.')).toBeInTheDocument()
  })

  it('apresenta um resultado reconciliado sem afirmar que a tentativa atual criou o cadastro', () => {
    renderForm({
      state: {
        status: 'reconciled',
        concurso: importedContest,
      },
    })

    expect(screen.getByRole('status')).toHaveTextContent(
      'Cadastro localizado na base interna. A consulta confirmou o vínculo com a origem externa.',
    )
    expect(screen.getByRole('status')).not.toHaveTextContent('Concurso importado com sucesso.')
    expect(screen.getByText('Cadastro interno #42.')).toBeInTheDocument()
  })

  it('não apresenta estado de uma importação pertencente a outro concurso', () => {
    renderForm({
      state: {
        status: 'validation-error',
        identificadorExterno: 'outro-concurso',
        message: 'Erro de outro concurso.',
      },
    })

    expect(screen.queryByText('Erro de outro concurso.')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Nome do concurso')).toHaveValue('Prefeitura de Santa Maria')
  })

  it('permite cancelar quando não existe operação pendente', () => {
    const props = renderForm()

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))

    expect(props.onCancel).toHaveBeenCalledTimes(1)
  })

  it('permite voltar quando a API retorna 404', () => {
    const props = renderForm({
      state: {
        status: 'not-found',
        identificadorExterno: concurso.identificadorExterno,
        message: 'Concurso não encontrado.',
      },
    })

    expect(screen.getByRole('alert')).toHaveTextContent('Concurso não encontrado.')
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))

    expect(props.onCancel).toHaveBeenCalledTimes(1)
  })
})