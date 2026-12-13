import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CadernoForm from '../../../src/CadernoAtlas.Web/src/features/study-notebooks/CadernoForm'
import CadernosPanel from '../../../src/CadernoAtlas.Web/src/features/study-notebooks/CadernosPanel'
import { buttons, click, set as change, label, expectCalledOnce, expectNotCalled, expectBtnDisabled, expectText, expectNoText, role, queryRole, waitCalledWith, mockResolvedValue, gate } from '../helpers/ui.js'

afterEach(() => { cleanup(); vi.clearAllMocks() })

const caderno = { id: 1, titulo: 'Matemática', descricao: 'Funções', criadoEm: '2026-12-01T10:00:00Z' }
const semDescricao = { id: 2, titulo: 'História', descricao: null, criadoEm: '2026-12-02T10:00:00Z' }
const tituloLabel = 'Título do caderno de estudo'
const descricaoLabel = 'Descrição (opcional)'

function renderPanel(props = {}) {
  cleanup()
  const all = {
    state: { status: 'success', data: [caderno, semDescricao], error: null },
    onRetry: vi.fn(), formMode: null, editingCaderno: null,
    mutationState: { status: 'idle' }, isSubmitting: false, isReconciling: false,
    onStartCreate: vi.fn(), onStartEdit: vi.fn(), onDelete: mockResolvedValue(undefined),
    onSubmit: mockResolvedValue(undefined), onCancelForm: vi.fn(),
    onReconcile: mockResolvedValue(undefined), onDecision: mockResolvedValue(undefined),
    ...props,
  }
  render(<CadernosPanel {...all} />)
  return all
}

function renderForm(props = {}) {
  cleanup()
  const all = {
    mode: 'create', mutationState: { status: 'idle' }, isReconciling: false,
    onSubmit: mockResolvedValue(undefined), onCancel: vi.fn(),
    onReconcile: mockResolvedValue(undefined), onRequestDecision: vi.fn(),
    ...props,
  }
  render(<CadernoForm {...all} />)
  return all
}

describe('CadernosPanel — listagem e estados', () => {
  it('lista título, descrição, sem descrição e data pt-BR; editar/excluir por registro', () => {
    const props = renderPanel()
    expectText('Matemática'); expectText('Funções'); expectText('Sem descrição')
    expectText(/Criado em 01\/12\/2026/)
    click('Editar caderno Matemática (ID 1)')
    expect(props.onStartEdit).toHaveBeenCalledWith(caderno)
    click('Cadastrar caderno')
    expectCalledOnce(props.onStartCreate)
    click('Atualizar lista')
    expectCalledOnce(props.onRetry)
  })

  it('vazio, carregamento inicial, erro inicial e atualização com lista visível', () => {
    renderPanel({ state: { status: 'success', data: [], error: null } })
    expectText('Nenhum caderno de estudo cadastrado')
    renderPanel({ state: { status: 'loading', data: null, error: null } })
    expectText('Carregando cadernos de estudo...')
    expectBtnDisabled('Cadastrar caderno')
    const erro = renderPanel({ state: { status: 'error', data: null, error: 'API fora do ar' } })
    expectText('Não foi possível carregar os cadernos de estudo')
    click('Tentar novamente')
    expectCalledOnce(erro.onRetry)
    renderPanel({ state: { status: 'loading', data: [caderno], error: null } })
    expectText('Atualizando lista de cadernos de estudo...')
    expectText('Matemática')
    renderPanel({ state: { status: 'error', data: [caderno], error: 'Falha ao atualizar' } })
    expectText('A lista pode estar desatualizada')
    expectText('Matemática')
  })

  it('exclusão exige confirmação com título; cancelar não exclui', async () => {
    const props = renderPanel()
    click('Excluir caderno Matemática (ID 1)')
    const dialog = role('dialog', 'Excluir caderno de estudo')
    expect(within(dialog).getByText(/“Matemática”/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    expectNotCalled(props.onDelete)
    click('Excluir caderno Matemática (ID 1)')
    fireEvent.click(within(role('dialog', 'Excluir caderno de estudo'))
      .getByRole('button', { name: 'Excluir caderno' }))
    await waitCalledWith(props.onDelete, caderno)
    await waitFor(() => expect(queryRole('dialog', 'Excluir caderno de estudo')).not.toBeInTheDocument())
  })

  it('sync-failed oferece atualizar lista; sucesso e não encontrado são anunciados', () => {
    const props = renderPanel({ state: { status: 'error', data: [caderno], error: 'Lista indisponível.' },
      mutationState: { status: 'sync-failed', mode: 'create',
      message: 'O caderno de estudo foi cadastrado, mas a lista não pôde ser atualizada.' } })
    expectText('Operação realizada, lista não atualizada')
    fireEvent.click(buttons('Tentar novamente')[0])
    expectCalledOnce(props.onRetry)
    renderPanel({ mutationState: { status: 'sync-failed', mode: 'create',
      message: 'O caderno de estudo foi cadastrado, mas a lista não pôde ser atualizada.' } })
    expectNoText('Operação realizada, lista não atualizada')
    renderPanel({ mutationState: { status: 'deleted', cadernoId: 1, titulo: 'Matemática',
      message: 'Caderno de estudo excluído.' } })
    expect(role('status')).toHaveTextContent('Caderno de estudo excluído.')
    renderPanel({ mutationState: { status: 'not-found', message: 'Atualize a lista.' } })
    expectText('Caderno de estudo não encontrado')
  })
})

describe('CadernoForm — validação e envio', () => {
  it('limites de título/descrição, descrição vazia vira null e payload normalizado', async () => {
    const props = renderForm()
    change(tituloLabel, ' A ')
    click('Cadastrar caderno de estudo')
    expectText(/no mínimo 2 e no máximo 150/)
    expect(label(tituloLabel)).toHaveAttribute('aria-invalid', 'true')
    expectNotCalled(props.onSubmit)
    change(tituloLabel, 'X'.repeat(151))
    click('Cadastrar caderno de estudo')
    expectText(/no mínimo 2 e no máximo 150/)
    change(tituloLabel, '  Matemática  ')
    change(descricaoLabel, 'D'.repeat(1001))
    click('Cadastrar caderno de estudo')
    expectText(/descrição deve possuir no máximo 1000/i)
    expectNotCalled(props.onSubmit)
    change(descricaoLabel, '   ')
    click('Cadastrar caderno de estudo')
    await waitCalledWith(props.onSubmit, { titulo: 'Matemática', descricao: null })
  })

  it('edição inicia preenchida; falha preserva campos; pendente desabilita controles', async () => {
    const falha = renderForm({ mode: 'edit', initialValue: caderno,
      onSubmit: vi.fn().mockRejectedValue(new Error('API recusou')) })
    expect(label(tituloLabel)).toHaveValue('Matemática')
    expect(label(descricaoLabel)).toHaveValue('Funções')
    change(tituloLabel, 'Matemática II')
    click('Salvar alterações')
    await screen.findByText('API recusou')
    expect(label(tituloLabel)).toHaveValue('Matemática II')
    expectNotCalled(falha.onCancel)

    const [promise, resolve] = gate()
    renderForm({ onSubmit: vi.fn(() => promise) })
    change(tituloLabel, 'Geografia')
    click('Cadastrar caderno de estudo')
    await waitFor(() => expectBtnDisabled('Salvando…'))
    expect(label(tituloLabel)).toBeDisabled()
    expectBtnDisabled('Cancelar')
    resolve()
  })
})

describe('incertos na interface', () => {
  it('cadastro incerto bloqueia formulário, mostra correspondência e pede decisão confirmada', async () => {
    const props = renderPanel({ formMode: 'create', mutationState: {
      status: 'uncertain', mode: 'create', message: 'Autoria não confirmada.',
      possibleMatch: caderno, requested: { titulo: 'Matemática', descricao: 'Funções' } } })
    expect(label(tituloLabel)).toBeDisabled()
    expectText('Registro encontrado')
    expectText(/Recarregar a página encerra este acompanhamento local/)
    click('Consultar antes de decidir')
    await waitCalledWith(props.onReconcile)
    click('Usar este cadastro existente')
    const dialog = role('dialog', 'Usar cadastro existente')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    expectNotCalled(props.onDecision)
    click('Usar este cadastro existente')
    fireEvent.click(within(role('dialog', 'Usar cadastro existente'))
      .getByRole('button', { name: 'Usar este cadastro' }))
    await waitCalledWith(props.onDecision, 'accept-match')
    click('Encerrar acompanhamento e voltar à lista')
    expect(within(role('dialog', 'Encerrar acompanhamento')).getByText(/pode gerar um cadastro duplicado/)).toBeInTheDocument()
    fireEvent.click(within(role('dialog', 'Encerrar acompanhamento'))
      .getByRole('button', { name: 'Encerrar acompanhamento' }))
    await waitCalledWith(props.onDecision, 'stop-tracking')
  })

  it('edição incerta mostra enviados × atuais e decisões só após consulta', async () => {
    const props = renderPanel({ formMode: 'edit', editingCaderno: caderno, mutationState: {
      status: 'uncertain', mode: 'edit', message: 'Dados diferem.',
      requested: { titulo: 'Matemática II', descricao: null },
      current: { ...caderno, titulo: 'Matemática antiga', descricao: null } } })
    expectText(/Dados enviados:/)
    expectText(/Matemática II/)
    expectText(/Dados atuais do servidor:/)
    expectText(/Matemática antiga/)
    click('Reaplicar minhas alterações')
    fireEvent.click(within(role('dialog', 'Reaplicar alterações'))
      .getByRole('button', { name: 'Reaplicar alterações' }))
    await waitCalledWith(props.onDecision, 'reapply')
    click('Usar dados atuais do servidor')
    fireEvent.click(within(role('dialog', 'Usar dados atuais'))
      .getByRole('button', { name: 'Cancelar' }))
    expect(props.onDecision).toHaveBeenCalledTimes(1)
  })

  it('exclusão incerta: decisões desabilitadas sem consulta; com atuais, confirmação antes de decidir', async () => {
    const semConsulta = renderPanel({ mutationState: {
      status: 'uncertain', mode: 'delete', titulo: 'Matemática', message: 'Consulte antes.' } })
    expectText('Resultado da exclusão ainda não confirmado')
    expectBtnDisabled('Manter caderno')
    expectBtnDisabled('Excluir novamente')
    expectBtnDisabled('Cadastrar caderno')
    expectBtnDisabled('Editar caderno Matemática (ID 1)')
    click('Consultar antes de decidir')
    await waitCalledWith(semConsulta.onReconcile)

    const props = renderPanel({ mutationState: {
      status: 'uncertain', mode: 'delete', titulo: 'Matemática',
      message: 'Ainda existe.', current: caderno } })
    expectText(/Dados atuais do servidor:/)
    click('Excluir novamente')
    fireEvent.click(within(role('dialog', 'Excluir novamente'))
      .getByRole('button', { name: 'Cancelar' }))
    expectNotCalled(props.onDecision)
    click('Manter caderno')
    fireEvent.click(within(role('dialog', 'Manter caderno de estudo'))
      .getByRole('button', { name: 'Manter caderno' }))
    await waitCalledWith(props.onDecision, 'keep-notebook')
    expectNoText('Nenhum caderno de estudo cadastrado')
  })
})
