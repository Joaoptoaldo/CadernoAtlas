import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ContestForm from '../../../src/CadernoAtlas.Web/src/features/contest-management/ContestForm'

afterEach(() => {
  cleanup()
})

const initialContest = {
  nome: 'Concurso Nacional Unificado',
  orgao: 'Ministério da Gestão',
  banca: 'Fundação Cesgranrio',
  numeroEdital: '01/2027',
  dataPublicacao: '2026-12-01',
  dataProva: '2027-03-15',
}

function fillRequiredFields(nome = 'Concurso Exemplo', orgao = 'Prefeitura Exemplo') {
  fireEvent.change(screen.getByLabelText('Nome do concurso'), {
    target: { value: nome },
  })

  fireEvent.change(screen.getByLabelText('Órgão'), {
    target: { value: orgao },
  })
}

function renderForm(props = {}) {
  return render(
    <ContestForm
      mutationState={{ status: 'idle' }}
      isReconciling={false}
      onReconcile={vi.fn()}
      onAcceptPossibleMatch={vi.fn()}
      onStopTracking={vi.fn()}
      onSubmit={vi.fn()}
      onCancel={vi.fn()}
      {...props}
    />,
  )
}

describe('ContestForm', () => {
  it('apresenta os campos vazios no modo de cadastro', () => {
    renderForm({ mode: 'create' })

    expect(
      screen.getByRole('heading', { name: 'Cadastrar concurso' }),
    ).toBeInTheDocument()

    expect(screen.getByLabelText('Nome do concurso')).toHaveValue('')
    expect(screen.getByLabelText('Órgão')).toHaveValue('')
    expect(screen.getByLabelText('Banca (opcional)')).toHaveValue('')
    expect(
      screen.getByLabelText('Número do edital (opcional)'),
    ).toHaveValue('')
    expect(
      screen.getByLabelText('Data de publicação (opcional)'),
    ).toHaveValue('')
    expect(
      screen.getByLabelText('Data da prova (opcional)'),
    ).toHaveValue('')
  })

  it('preenche os campos com os dados existentes no modo de edição', () => {
    renderForm({ mode: 'edit', initialValue: initialContest })

    expect(
      screen.getByRole('heading', { name: 'Editar concurso' }),
    ).toBeInTheDocument()

    expect(screen.getByLabelText('Nome do concurso')).toHaveValue(
      initialContest.nome,
    )
    expect(screen.getByLabelText('Órgão')).toHaveValue(
      initialContest.orgao,
    )
    expect(screen.getByLabelText('Banca (opcional)')).toHaveValue(
      initialContest.banca,
    )
    expect(
      screen.getByLabelText('Número do edital (opcional)'),
    ).toHaveValue(initialContest.numeroEdital)
    expect(
      screen.getByLabelText('Data de publicação (opcional)'),
    ).toHaveValue(initialContest.dataPublicacao)
    expect(
      screen.getByLabelText('Data da prova (opcional)'),
    ).toHaveValue(initialContest.dataProva)
  })

  it('normaliza os campos e envia valores opcionais vazios como null', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)

    renderForm({ mode: 'create', onSubmit })

    fillRequiredFields('  Concurso Exemplo  ', '  Prefeitura Exemplo  ')

    fireEvent.change(screen.getByLabelText('Banca (opcional)'), {
      target: { value: '  Banca Exemplo  ' },
    })

    fireEvent.change(screen.getByLabelText('Número do edital (opcional)'), {
      target: { value: '  01/2027  ' },
    })

    fireEvent.change(screen.getByLabelText('Data de publicação (opcional)'), {
      target: { value: '2026-12-01' },
    })

    fireEvent.click(
      screen.getByRole('button', { name: 'Cadastrar concurso' }),
    )

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        nome: 'Concurso Exemplo',
        orgao: 'Prefeitura Exemplo',
        banca: 'Banca Exemplo',
        numeroEdital: '01/2027',
        dataPublicacao: '2026-12-01',
        dataProva: null,
      })
    })
  })

  it('aceita nomes com um caractere no cadastro, conforme o contrato da API', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)

    renderForm({ mode: 'create', onSubmit })

    fillRequiredFields('A', 'B')

    fireEvent.click(
      screen.getByRole('button', { name: 'Cadastrar concurso' }),
    )

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          nome: 'A',
          orgao: 'B',
        }),
      )
    })
  })

  it('rejeita nome e órgão vazios ou compostos apenas por espaços', () => {
    const onSubmit = vi.fn()

    renderForm({ mode: 'create', onSubmit })

    fillRequiredFields('   ', '   ')

    fireEvent.click(
      screen.getByRole('button', { name: 'Cadastrar concurso' }),
    )

    expect(screen.getByText(/Informe o nome do concurso/)).toBeInTheDocument()
    expect(screen.getByText(/Informe o órgão/)).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('rejeita nome e órgão com um caractere no modo de edição', () => {
    const onSubmit = vi.fn()

    renderForm({
      mode: 'edit',
      initialValue: {
        ...initialContest,
        nome: 'A',
        orgao: 'B',
      },
      onSubmit,
    })

    fireEvent.click(
      screen.getByRole('button', { name: 'Salvar alterações' }),
    )

    expect(
      screen.getAllByText(/no mínimo 2 e no máximo 150 caracteres/),
    ).toHaveLength(2)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('aceita nome e órgão com dois caracteres no modo de edição', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)

    renderForm({
      mode: 'edit',
      initialValue: {
        ...initialContest,
        nome: 'AB',
        orgao: 'CD',
      },
      onSubmit,
    })

    fireEvent.click(
      screen.getByRole('button', { name: 'Salvar alterações' }),
    )

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          nome: 'AB',
          orgao: 'CD',
        }),
      )
    })
  })

  it('rejeita banca e número do edital acima dos limites permitidos', () => {
    const onSubmit = vi.fn()

    renderForm({ mode: 'create', onSubmit })

    fillRequiredFields()

    fireEvent.change(screen.getByLabelText('Banca (opcional)'), {
      target: { value: 'B'.repeat(101) },
    })

    fireEvent.change(screen.getByLabelText('Número do edital (opcional)'), {
      target: { value: '1'.repeat(51) },
    })

    fireEvent.click(
      screen.getByRole('button', { name: 'Cadastrar concurso' }),
    )

    expect(
      screen.getByText('A banca deve possuir no máximo 100 caracteres.'),
    ).toBeInTheDocument()

    expect(
      screen.getByText('O número do edital deve possuir no máximo 50 caracteres.'),
    ).toBeInTheDocument()

    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('preserva os valores e apresenta o erro quando o salvamento falha', async () => {
    const onSubmit = vi.fn().mockRejectedValue(
      new Error('Falha ao salvar o concurso.'),
    )

    renderForm({ mode: 'create', onSubmit })

    fillRequiredFields()

    fireEvent.click(
      screen.getByRole('button', { name: 'Cadastrar concurso' }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Falha ao salvar o concurso.',
    )

    expect(screen.getByLabelText('Nome do concurso')).toHaveValue(
      'Concurso Exemplo',
    )
    expect(screen.getByLabelText('Órgão')).toHaveValue(
      'Prefeitura Exemplo',
    )
  })

  it('impede submissões duplicadas enquanto o salvamento está em andamento', async () => {
    let resolveSubmission

    const onSubmit = vi.fn(
      () => new Promise((resolve) => {
        resolveSubmission = resolve
      }),
    )

    renderForm({ mode: 'create', onSubmit })

    fillRequiredFields()

    const form = screen.getByRole('form', {
      name: 'Formulário de cadastro de concurso',
    })

    fireEvent.submit(form)

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1)
    })

    expect(
      screen.getByRole('button', { name: 'Salvando…' }),
    ).toBeDisabled()

    fireEvent.submit(form)

    expect(onSubmit).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveSubmission()
    })
  })

  it('permite cancelar o formulário', () => {
    const onCancel = vi.fn()

    renderForm({ mode: 'create', onCancel })

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))

    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('bloqueia o formulário até reconciliar um resultado incerto', async () => {
    const onSubmit = vi.fn()
    const onCancel = vi.fn()
    const onReconcile = vi.fn().mockResolvedValue(undefined)

    renderForm({
      mode: 'create',
      mutationState: {
        status: 'uncertain',
        mode: 'create',
        message: 'O cadastro ainda não foi confirmado.',
        reconciliationError: 'A consulta falhou.',
      },
      onSubmit,
      onCancel,
      onReconcile,
    })

    expect(screen.getByRole('alert')).toHaveTextContent(
      'O cadastro ainda não foi confirmado.',
    )
    expect(screen.getByRole('alert')).toHaveTextContent('A consulta falhou.')
    expect(screen.getByLabelText('Nome do concurso')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cadastrar concurso' })).toBeDisabled()

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar antes de tentar novamente',
      }),
    )

    await waitFor(() => {
      expect(onReconcile).toHaveBeenCalledTimes(1)
    })
    expect(onSubmit).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('apresenta uma correspondência possível e encaminha a escolha explícita', () => {
    const possibleMatch = {
      id: 42,
      nome: 'Concurso existente',
      orgao: 'Órgão existente',
    }
    const onAcceptPossibleMatch = vi.fn()
    const onSubmit = vi.fn()

    renderForm({
      mode: 'create',
      mutationState: {
        status: 'uncertain',
        mode: 'create',
        message: 'A autoria do cadastro ainda não foi confirmada.',
        possibleMatch,
      },
      onAcceptPossibleMatch,
      onSubmit,
    })

    expect(screen.getByText('Registro encontrado')).toBeInTheDocument()
    expect(screen.getByText('Concurso existente — Órgão existente')).toBeInTheDocument()
    expect(screen.getByText('ID do cadastro: 42')).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Usar este cadastro existente',
      }),
    )

    expect(onAcceptPossibleMatch).toHaveBeenCalledTimes(1)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('permite encerrar o acompanhamento após alertar sobre o risco', () => {
    const onStopTracking = vi.fn()

    renderForm({
      mode: 'create',
      mutationState: {
        status: 'uncertain',
        mode: 'create',
        message: 'O cadastro ainda não foi confirmado.',
      },
      onStopTracking,
    })

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Encerrar o acompanhamento não cancela a operação original nem altera os dados no servidor.',
    )
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Uma nova tentativa pode gerar um cadastro duplicado ou sobrescrever dados.',
    )

    const stopButton = screen.getByRole('button', {
      name: 'Encerrar acompanhamento e voltar à lista',
    })
    expect(stopButton).toBeEnabled()
    expect(stopButton.closest('fieldset')).toBeNull()
    fireEvent.click(stopButton)

    expect(onStopTracking).toHaveBeenCalledTimes(1)
  })
})
