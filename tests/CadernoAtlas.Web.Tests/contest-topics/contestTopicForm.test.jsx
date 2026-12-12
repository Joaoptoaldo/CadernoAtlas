import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ContestTopicForm from '../../../src/CadernoAtlas.Web/src/features/contest-topics/ContestTopicForm'

const idleState = { status: 'idle' }

const parentOptions = [
  { id: 1, path: 'Direito Constitucional' },
  { id: 2, path: 'Direito Constitucional › Controle de Constitucionalidade' },
  { id: 3, path: 'Direito Administrativo' },
]

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function renderForm({
  mode = 'create',
  initialValue = {
    descricao: '',
    ordem: 2,
    topicoPaiId: null,
    status: 'Pendente',
  },
  parentOptions: options = parentOptions,
  mutationState = idleState,
  isEditOutcomeUnknown = false,
  isEditPersistenceUnavailable = false,
  isReconciling = false,
  isListReady = true,
  onSubmit = vi.fn().mockResolvedValue(undefined),
  onCancel = vi.fn(),
  onReconcile = vi.fn().mockResolvedValue(undefined),
  onAcceptPossibleMatch = vi.fn(),
} = {}) {
  const handlers = { onSubmit, onCancel, onReconcile, onAcceptPossibleMatch }

  render(
    <ContestTopicForm
      mode={mode}
      initialValue={initialValue}
      parentOptions={options}
      mutationState={mutationState}
      isEditOutcomeUnknown={isEditOutcomeUnknown}
      isEditPersistenceUnavailable={isEditPersistenceUnavailable}
      isReconciling={isReconciling}
      isListReady={isListReady}
      onSubmit={handlers.onSubmit}
      onCancel={handlers.onCancel}
      onReconcile={handlers.onReconcile}
      onAcceptPossibleMatch={handlers.onAcceptPossibleMatch}
    />,
  )

  return handlers
}

function getDescriptionInput() {
  return screen.getByLabelText('Descrição do tópico')
}

function getOrderInput() {
  return screen.getByLabelText('Ordem de apresentação')
}

function getParentSelect() {
  return screen.getByLabelText('Tópico pai')
}

function getStatusSelect() {
  return screen.getByLabelText('Status de estudo')
}

function submitForm() {
  fireEvent.click(
    screen.getByRole('button', { name: /cadastrar tópico|salvar alterações/i }),
  )
}

describe('ContestTopicForm', () => {
  it('abre o cadastro de tópico principal com pai nenhum e status Pendente', () => {
    renderForm()

    expect(getDescriptionInput()).toHaveValue('')
    expect(getOrderInput()).toHaveValue(2)
    expect(getParentSelect()).toHaveValue('')
    expect(getStatusSelect()).toHaveValue('Pendente')
    expect(
      screen.getByRole('heading', { name: 'Cadastrar tópico' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('option', { name: 'Nenhum (tópico principal)' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('option', {
        name: 'Direito Constitucional › Controle de Constitucionalidade',
      }),
    ).toBeInTheDocument()
  })

  it('abre o cadastro de subtópico com o pai pré-selecionado', async () => {
    const { onSubmit } = renderForm({
      initialValue: {
        descricao: '',
        ordem: 1,
        topicoPaiId: 1,
        status: 'Pendente',
      },
    })

    expect(getParentSelect()).toHaveValue('1')

    fireEvent.change(getDescriptionInput(), {
      target: { value: 'Direitos Fundamentais' },
    })
    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith({
      descricao: 'Direitos Fundamentais',
      ordem: 1,
      topicoPaiId: 1,
      status: 'Pendente',
    })
  })

  it('abre a edição com os valores atuais do tópico', () => {
    renderForm({
      mode: 'edit',
      initialValue: {
        descricao: 'Controle de Constitucionalidade',
        ordem: 0,
        topicoPaiId: 1,
        status: 'Estudando',
      },
    })

    expect(getDescriptionInput()).toHaveValue(
      'Controle de Constitucionalidade',
    )
    expect(getOrderInput()).toHaveValue(0)
    expect(getParentSelect()).toHaveValue('1')
    expect(getStatusSelect()).toHaveValue('Estudando')
    expect(
      screen.getByRole('heading', { name: 'Editar tópico' }),
    ).toBeInTheDocument()
  })

  it('informa erro quando a descrição está vazia', async () => {
    const { onSubmit } = renderForm()

    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe a descrição do tópico, com no mínimo 2 e no máximo 500 caracteres.',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('informa erro quando a descrição tem apenas espaços', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getDescriptionInput(), { target: { value: '   ' } })
    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe a descrição do tópico',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('rejeita descrição com menos de 2 caracteres', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getDescriptionInput(), { target: { value: 'A' } })
    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe a descrição do tópico',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('rejeita descrição com mais de 500 caracteres', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getDescriptionInput(), {
      target: { value: 'A'.repeat(501) },
    })
    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe a descrição do tópico',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('aceita descrição com 2 caracteres e descrição com 500 caracteres', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getDescriptionInput(), { target: { value: 'AB' } })
    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith({
      descricao: 'AB',
      ordem: 2,
      topicoPaiId: null,
      status: 'Pendente',
    })

    const descricao500 = 'A'.repeat(500)

    fireEvent.change(getDescriptionInput(), {
      target: { value: descricao500 },
    })
    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2))
    expect(onSubmit).toHaveBeenCalledWith({
      descricao: descricao500,
      ordem: 2,
      topicoPaiId: null,
      status: 'Pendente',
    })
  })

  it('remove espaços da descrição antes de enviar', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getDescriptionInput(), {
      target: { value: '  Direito Civil  ' },
    })
    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith({
      descricao: 'Direito Civil',
      ordem: 2,
      topicoPaiId: null,
      status: 'Pendente',
    })
  })

  it('rejeita ordem negativa', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getDescriptionInput(), {
      target: { value: 'Direito Civil' },
    })
    fireEvent.change(getOrderInput(), { target: { value: '-1' } })
    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe a ordem como um número inteiro entre 0 e 2147483647.',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('rejeita ordem decimal', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getDescriptionInput(), {
      target: { value: 'Direito Civil' },
    })
    fireEvent.change(getOrderInput(), { target: { value: '1.5' } })
    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe a ordem como um número inteiro entre 0 e 2147483647.',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('informa erro quando a ordem está vazia', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getDescriptionInput(), {
      target: { value: 'Direito Civil' },
    })
    fireEvent.change(getOrderInput(), { target: { value: '' } })
    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe a ordem como um número inteiro entre 0 e 2147483647.',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('rejeita ordem acima do limite de Int32', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getDescriptionInput(), {
      target: { value: 'Direito Civil' },
    })
    fireEvent.change(getOrderInput(), { target: { value: '2147483648' } })
    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe a ordem como um número inteiro entre 0 e 2147483647.',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('aceita ordem zero e ordem no limite de Int32', async () => {
    const { onSubmit } = renderForm({
      initialValue: {
        descricao: 'Direito Civil',
        ordem: 0,
        topicoPaiId: null,
        status: 'Pendente',
      },
    })

    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenLastCalledWith({
      descricao: 'Direito Civil',
      ordem: 0,
      topicoPaiId: null,
      status: 'Pendente',
    })

    fireEvent.change(getOrderInput(), { target: { value: '2147483647' } })
    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2))
    expect(onSubmit).toHaveBeenLastCalledWith({
      descricao: 'Direito Civil',
      ordem: 2147483647,
      topicoPaiId: null,
      status: 'Pendente',
    })
  })

  it('permite alterar o status de estudo', async () => {
    const { onSubmit } = renderForm({
      initialValue: {
        descricao: 'Direito Civil',
        ordem: 0,
        topicoPaiId: null,
        status: 'Pendente',
      },
    })

    fireEvent.change(getStatusSelect(), { target: { value: 'Revisar' } })
    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith({
      descricao: 'Direito Civil',
      ordem: 0,
      topicoPaiId: null,
      status: 'Revisar',
    })
  })

  it('permite mover um subtópico para a raiz na edição', async () => {
    const { onSubmit } = renderForm({
      mode: 'edit',
      initialValue: {
        descricao: 'Controle de Constitucionalidade',
        ordem: 0,
        topicoPaiId: 1,
        status: 'Estudando',
      },
    })

    fireEvent.change(getParentSelect(), { target: { value: '' } })
    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith({
      descricao: 'Controle de Constitucionalidade',
      ordem: 0,
      topicoPaiId: null,
      status: 'Estudando',
    })
  })

  it('permite trocar o tópico pai na edição', async () => {
    const { onSubmit } = renderForm({
      mode: 'edit',
      initialValue: {
        descricao: 'Controle de Constitucionalidade',
        ordem: 0,
        topicoPaiId: 1,
        status: 'Estudando',
      },
    })

    fireEvent.change(getParentSelect(), { target: { value: '3' } })
    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith({
      descricao: 'Controle de Constitucionalidade',
      ordem: 0,
      topicoPaiId: 3,
      status: 'Estudando',
    })
  })

  it('rejeita tópico pai fora das opções oferecidas', async () => {
    const { onSubmit } = renderForm({
      mode: 'edit',
      initialValue: {
        descricao: 'Controle de Constitucionalidade',
        ordem: 0,
        topicoPaiId: 999,
        status: 'Estudando',
      },
    })

    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Selecione um tópico pai válido.',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('envia somente descrição, ordem, pai e status no payload', async () => {
    const { onSubmit } = renderForm({
      mode: 'edit',
      initialValue: {
        descricao: 'Direito Constitucional',
        ordem: 0,
        topicoPaiId: null,
        status: 'Pendente',
      },
    })

    fireEvent.change(getDescriptionInput(), {
      target: { value: 'Direito Penal' },
    })
    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))

    expect(onSubmit).toHaveBeenCalledWith({
      descricao: 'Direito Penal',
      ordem: 0,
      topicoPaiId: null,
      status: 'Pendente',
    })
    expect(Object.keys(onSubmit.mock.calls[0][0])).toEqual([
      'descricao',
      'ordem',
      'topicoPaiId',
      'status',
    ])
  })

  it('preserva os dados após erro na submissão', async () => {
    const onSubmit = vi
      .fn()
      .mockRejectedValueOnce(new Error('Falha de conexão.'))
      .mockResolvedValue(undefined)

    renderForm({ onSubmit })

    fireEvent.change(getDescriptionInput(), {
      target: { value: 'Direito Civil' },
    })
    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Falha de conexão.',
    )
    expect(getDescriptionInput()).toHaveValue('Direito Civil')
    expect(getOrderInput()).toHaveValue(2)

    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2))
  })

  it('bloqueia o duplo envio enquanto a submissão está em andamento', async () => {
    let resolveSubmit

    const onSubmit = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveSubmit = resolve
        }),
    )

    renderForm({ onSubmit })

    fireEvent.change(getDescriptionInput(), {
      target: { value: 'Direito Civil' },
    })

    const submitButton = screen.getByRole('button', {
      name: 'Cadastrar tópico',
    })

    fireEvent.click(submitButton)

    expect(screen.getByRole('button', { name: 'Salvando…' })).toBeDisabled()
    expect(getDescriptionInput()).toBeDisabled()
    expect(getOrderInput()).toBeDisabled()
    expect(getParentSelect()).toBeDisabled()
    expect(getStatusSelect()).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Salvando…' }))

    expect(onSubmit).toHaveBeenCalledTimes(1)

    resolveSubmit()
    await screen.findByRole('button', { name: 'Cadastrar tópico' })

    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('exibe os controles desabilitados durante a reconciliação', () => {
    renderForm({ isReconciling: true })

    expect(getDescriptionInput()).toBeDisabled()
    expect(getOrderInput()).toBeDisabled()
    expect(getParentSelect()).toBeDisabled()
    expect(getStatusSelect()).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Cadastrar tópico' }),
    ).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled()
  })

  it('desabilita a submissão com a lista não pronta, mas mantém o Cancelar', () => {
    const { onCancel } = renderForm({ isListReady: false })

    expect(getDescriptionInput()).toBeDisabled()
    expect(getOrderInput()).toBeDisabled()
    expect(getParentSelect()).toBeDisabled()
    expect(getStatusSelect()).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Cadastrar tópico' }),
    ).toBeDisabled()

    const cancelButton = screen.getByRole('button', { name: 'Cancelar' })
    expect(cancelButton).toBeEnabled()

    fireEvent.click(cancelButton)

    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('exibe o aviso de resultado incerto e permite reconciliar', async () => {
    const { onReconcile } = renderForm({
      mutationState: {
        status: 'uncertain',
        mode: 'create',
        message: 'Não foi possível confirmar o cadastro.',
      },
    })

    expect(
      screen.getByText('Resultado da operação ainda não confirmado'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled()

    const reconcileButton = screen.getByRole('button', {
      name: 'Consultar antes de tentar novamente',
    })

    fireEvent.click(reconcileButton)

    expect(onReconcile).toHaveBeenCalledTimes(1)
  })

  it('oferece aceitar um cadastro existente quando há correspondência única', () => {
    const { onAcceptPossibleMatch } = renderForm({
      mutationState: {
        status: 'uncertain',
        mode: 'create',
        message: 'Não foi possível confirmar o cadastro.',
        possibleMatch: {
          id: 4,
          disciplinaEditalId: 2,
          topicoPaiId: 1,
          descricao: 'Direitos Fundamentais',
          ordem: 1,
          status: 'Pendente',
        },
      },
    })

    expect(screen.getByText('Registro encontrado')).toBeInTheDocument()
    expect(screen.getByText(/Direitos Fundamentais/)).toBeInTheDocument()
    expect(screen.getByText('ID do cadastro: 4')).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', { name: 'Usar este cadastro existente' }),
    )

    expect(onAcceptPossibleMatch).toHaveBeenCalledTimes(1)
  })

  it('desabilita os controles quando a sincronização falha, mas mantém o Cancelar', () => {
    const { onCancel } = renderForm({
      mutationState: {
        status: 'sync-failed',
        mode: 'create',
        message: 'Operação realizada, mas a lista não foi atualizada.',
      },
    })

    expect(getDescriptionInput()).toBeDisabled()
    expect(getOrderInput()).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Cadastrar tópico' }),
    ).toBeDisabled()

    const cancelButton = screen.getByRole('button', { name: 'Cancelar' })
    expect(cancelButton).toBeEnabled()

    fireEvent.click(cancelButton)

    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('edição incerta com persistência indisponível avisa acompanhamento só em memória', () => {
    renderForm({
      mode: 'edit',
      initialValue: {
        descricao: 'Direito Constitucional',
        ordem: 0,
        topicoPaiId: null,
        status: 'Estudando',
      },
      isEditOutcomeUnknown: true,
      isEditPersistenceUnavailable: true,
    })

    expect(
      screen.getByText(/acompanhamento está apenas em memória/),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/inclusive se a página for recarregada/),
    ).not.toBeInTheDocument()
    expect(getDescriptionInput()).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Cancelar' }),
    ).toBeEnabled()
  })
})
