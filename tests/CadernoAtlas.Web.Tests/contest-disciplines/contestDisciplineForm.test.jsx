import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ContestDisciplineForm from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/ContestDisciplineForm'

const idleState = { status: 'idle' }

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function renderForm({
  mode = 'create',
  initialValue = { nome: '', ordem: 3 },
  mutationState = idleState,
  isReconciling = false,
  isListReady = true,
  onSubmit = vi.fn().mockResolvedValue(undefined),
  onCancel = vi.fn(),
  onReconcile = vi.fn().mockResolvedValue(undefined),
  onAcceptPossibleMatch = vi.fn(),
} = {}) {
  const handlers = { onSubmit, onCancel, onReconcile, onAcceptPossibleMatch }

  render(
    <ContestDisciplineForm
      mode={mode}
      initialValue={initialValue}
      mutationState={mutationState}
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

function getNameInput() {
  return screen.getByLabelText('Nome da disciplina')
}

function getOrderInput() {
  return screen.getByLabelText('Ordem de apresentação')
}

function submitForm() {
  fireEvent.click(
    screen.getByRole('button', { name: /cadastrar disciplina|salvar alterações/i }),
  )
}

describe('ContestDisciplineForm', () => {
  it('abre o cadastro com nome vazio e a ordem sugerida', () => {
    renderForm({ initialValue: { nome: '', ordem: 3 } })

    expect(getNameInput()).toHaveValue('')
    expect(getOrderInput()).toHaveValue(3)
    expect(
      screen.getByRole('heading', { name: 'Cadastrar disciplina' }),
    ).toBeInTheDocument()
  })

  it('abre a edição com os valores atuais da disciplina', () => {
    renderForm({
      mode: 'edit',
      initialValue: { nome: 'Direito Constitucional', ordem: 0 },
    })

    expect(getNameInput()).toHaveValue('Direito Constitucional')
    expect(getOrderInput()).toHaveValue(0)
    expect(
      screen.getByRole('heading', { name: 'Editar disciplina' }),
    ).toBeInTheDocument()
  })

  it('informa erro quando o nome está vazio', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getOrderInput(), { target: { value: '0' } })
    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe o nome da disciplina, com no mínimo 2 e no máximo 120 caracteres.',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('informa erro quando o nome tem apenas espaços', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getNameInput(), { target: { value: '   ' } })
    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe o nome da disciplina',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('rejeita nome com menos de 2 caracteres', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getNameInput(), { target: { value: 'A' } })
    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe o nome da disciplina',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('rejeita nome com mais de 120 caracteres', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getNameInput(), { target: { value: 'A'.repeat(121) } })
    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe o nome da disciplina',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('aceita nome com 2 caracteres e nome com 120 caracteres', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getNameInput(), { target: { value: 'AB' } })
    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith({ nome: 'AB', ordem: 3 })

    const nome120 = 'A'.repeat(120)

    fireEvent.change(getNameInput(), { target: { value: nome120 } })
    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2))
    expect(onSubmit).toHaveBeenCalledWith({ nome: nome120, ordem: 3 })
  })

  it('remove espaços do nome antes de enviar', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getNameInput(), {
      target: { value: '  Direito Civil  ' },
    })
    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith({ nome: 'Direito Civil', ordem: 3 })
  })

  it('informa erro quando a ordem não é um número inteiro', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getNameInput(), { target: { value: 'Direito Civil' } })
    fireEvent.change(getOrderInput(), { target: { value: '1.5' } })
    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe a ordem como um número inteiro entre -2147483648 e 2147483647.',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('informa erro quando a ordem está vazia', async () => {
    const { onSubmit } = renderForm()

    fireEvent.change(getNameInput(), { target: { value: 'Direito Civil' } })
    fireEvent.change(getOrderInput(), { target: { value: '' } })
    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe a ordem como um número inteiro entre -2147483648 e 2147483647.',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('aceita os limites Int32 e mantém a ordem negativa válida', async () => {
    const { onSubmit } = renderForm({
      initialValue: { nome: 'Direito Civil', ordem: -2_147_483_648 },
    })

    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenLastCalledWith({
      nome: 'Direito Civil',
      ordem: -2_147_483_648,
    })

    fireEvent.change(getOrderInput(), {
      target: { value: '2147483647' },
    })
    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2))
    expect(onSubmit).toHaveBeenLastCalledWith({
      nome: 'Direito Civil',
      ordem: 2_147_483_647,
    })
  })

  it.each([
    ['abaixo do limite mínimo', '-2147483649'],
    ['acima do limite máximo', '2147483648'],
  ])('rejeita ordem %s', async (_description, ordem) => {
    const { onSubmit } = renderForm({
      initialValue: { nome: 'Direito Civil', ordem: 0 },
    })

    fireEvent.change(getOrderInput(), { target: { value: ordem } })
    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe a ordem como um número inteiro entre -2147483648 e 2147483647.',
    )
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('desabilita submissão quando a lista do concurso não está atualizada', () => {
    renderForm({ isListReady: false })

    expect(getNameInput()).toBeDisabled()
    expect(getOrderInput()).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Cadastrar disciplina' }),
    ).toBeDisabled()
  })

  it('envia somente nome e ordem no payload', async () => {
    const { onSubmit } = renderForm({
      mode: 'edit',
      initialValue: { nome: 'Direito Constitucional', ordem: 0 },
    })

    fireEvent.change(getNameInput(), { target: { value: 'Direito Penal' } })
    submitForm()

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))

    expect(onSubmit).toHaveBeenCalledWith({ nome: 'Direito Penal', ordem: 0 })
    expect(Object.keys(onSubmit.mock.calls[0][0])).toEqual(['nome', 'ordem'])
  })

  it('preserva os dados após erro na submissão', async () => {
    const onSubmit = vi
      .fn()
      .mockRejectedValueOnce(new Error('Falha de conexão.'))
      .mockResolvedValue(undefined)

    renderForm({ onSubmit })

    fireEvent.change(getNameInput(), { target: { value: 'Direito Civil' } })
    submitForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Falha de conexão.',
    )
    expect(getNameInput()).toHaveValue('Direito Civil')
    expect(getOrderInput()).toHaveValue(3)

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

    fireEvent.change(getNameInput(), { target: { value: 'Direito Civil' } })

    const submitButton = screen.getByRole('button', {
      name: 'Cadastrar disciplina',
    })

    fireEvent.click(submitButton)

    expect(screen.getByRole('button', { name: 'Salvando…' })).toBeDisabled()
    expect(getNameInput()).toBeDisabled()
    expect(getOrderInput()).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Salvando…' }))

    expect(onSubmit).toHaveBeenCalledTimes(1)

    resolveSubmit()
    await screen.findByRole('button', { name: 'Cadastrar disciplina' })

    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('exibe os controles desabilitados durante a reconciliação', () => {
    renderForm({ isReconciling: true })

    expect(getNameInput()).toBeDisabled()
    expect(getOrderInput()).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Cadastrar disciplina' }),
    ).toBeDisabled()
  })

  it('exibe o aviso de resultado incerto e permite reconciliar', async () => {
    const { onReconcile } = renderForm({
      mutationState: {
        status: 'uncertain',
        mode: 'create',
        message: 'Não foi possível confirmar o cadastro.',
        possibleMatch: null,
        reconciliationError: null,
      },
    })

    expect(
      screen.getByText('Resultado da operação ainda não confirmado'),
    ).toBeInTheDocument()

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
          concursoId: 10,
          nome: 'Direito Administrativo',
          ordem: 3,
        },
        reconciliationError: null,
      },
    })

    fireEvent.click(
      screen.getByRole('button', { name: 'Usar este cadastro existente' }),
    )

    expect(onAcceptPossibleMatch).toHaveBeenCalledTimes(1)
  })

  it('desabilita os controles quando a sincronização falha após a mutação', () => {
    renderForm({
      mutationState: {
        status: 'sync-failed',
        mode: 'create',
        message: 'Operação realizada, mas a lista não foi atualizada.',
      },
    })

    expect(getNameInput()).toBeDisabled()
    expect(getOrderInput()).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Cadastrar disciplina' }),
    ).toBeDisabled()
  })
})
