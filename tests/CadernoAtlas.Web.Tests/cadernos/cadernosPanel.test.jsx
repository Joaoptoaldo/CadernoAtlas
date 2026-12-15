import { cleanup, render, waitFor } from '@testing-library/react'
import { useState } from 'react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CadernoForm from '../../../src/CadernoAtlas.Web/src/features/study-notebooks/CadernoForm'
import CadernosPanel from '../../../src/CadernoAtlas.Web/src/features/study-notebooks/CadernosPanel'
import { buttons, click, set as change, label, expectCalledOnce, expectNotCalled,
  expectBtnDisabled, expectText, expectNoText, role, queryRole, waitCalledWith,
  mockResolvedValue, dialogClick } from '../helpers/ui.js'
afterEach(() => { cleanup(); vi.clearAllMocks() })
const caderno = { id: 1, titulo: 'Matemática', descricao: 'Funções', criadoEm: '2026-12-01T10:00:00Z' }
const semDescricao = { id: 2, titulo: 'História', descricao: null, criadoEm: '2026-12-02T10:00:00Z' }
const tituloLabel = 'Título do caderno de estudo'; const descricaoLabel = 'Descrição (opcional)'
const ok = () => mockResolvedValue(undefined); function renderPanel(props = {}) {
  cleanup(); const all = { state: { status: 'success', data: [caderno, semDescricao], error: null },
    onRetry: vi.fn(), formMode: null, editingCaderno: null, mutationState: { status: 'idle' },
    isSubmitting: false, isReconciling: false, onStartCreate: vi.fn(), onStartEdit: vi.fn(), onOpenContent: vi.fn(),
    onDelete: ok(), onSubmit: ok(), onCancelForm: vi.fn(), onReconcile: ok(), onDecision: ok(),
    ...props }; render(<CadernosPanel {...all} />); return all
} function renderForm(props = {}) {
  cleanup(); const all = { mode: 'create', mutationState: { status: 'idle' }, isReconciling: false,
    onSubmit: ok(), onCancel: vi.fn(), onReconcile: ok(), onRequestDecision: vi.fn(), ...props }; render(<CadernoForm {...all} />); return all
}; const uncertain = (mode, extra = {}) =>
  ({ mutationState: { status: 'uncertain', mode, message: 'Não confirmado.', ...extra } })
describe('CadernosPanel — listagem e estados', () => {
  it('lista título, descrição, sem descrição e data pt-BR; editar/excluir por registro', () => {
    const props = renderPanel(); expectText('Matemática'); expectText('Funções'); expectText('Sem descrição')
    expectText(/Criado em 01\/12\/2026/); click('Editar caderno Matemática (ID 1)'); expect(props.onStartEdit).toHaveBeenCalledWith(caderno)
  })
  it('exclusão exige confirmação com título; cancelar não exclui', async () => {
    const props = renderPanel(); click('Excluir caderno Matemática (ID 1)')
    expect(role('dialog', 'Excluir caderno de estudo')).toHaveTextContent(/“Matemática”/)
    expect(role('dialog', 'Excluir caderno de estudo')).toHaveTextContent(/Todas as seções e anotações deste caderno também serão excluídas/)
    dialogClick('Excluir caderno de estudo', 'Cancelar'); expectNotCalled(props.onDelete)
    await waitFor(() => expect(queryRole('dialog', 'Excluir caderno de estudo')).not.toBeInTheDocument())
  })
  it('caderno travado por operação de seção: abrir outro e editar/excluir o aberto desabilitados (B1)', () => {
    renderPanel({ lockedCadernoId: 1 })
    expectBtnDisabled('Abrir conteúdo do caderno História (ID 2)')
    expectBtnDisabled('Editar caderno Matemática (ID 1)')
    expectBtnDisabled('Excluir caderno Matemática (ID 1)')
    expect(buttons('Editar caderno História (ID 2)')[0]).toBeEnabled()
    expect(buttons('Abrir conteúdo do caderno Matemática (ID 1)')[0]).toBeEnabled()
  })
  it('sync-failed oferece atualizar lista sem repetir a operação', () => {
    const props = renderPanel({ state: { status: 'error', data: [caderno], error: 'Lista indisponível.' },
      mutationState: { status: 'sync-failed', mode: 'create',
        message: 'O caderno de estudo foi cadastrado, mas a lista não pôde ser atualizada.' } })
    expectText('Operação realizada, lista não atualizada'); buttons('Tentar novamente')[0].click(); expectCalledOnce(props.onRetry)
  })
})
describe('CadernoForm — validação e envio', () => {
  it('limite de título, descrição vazia vira null e payload normalizado', async () => {
    const props = renderForm(); change(tituloLabel, ' A '); click('Cadastrar caderno de estudo')
    expectText(/no mínimo 2 e no máximo 150/); expect(label(tituloLabel)).toHaveAttribute('aria-invalid', 'true')
    expectNotCalled(props.onSubmit); change(tituloLabel, '  Matemática  '); change(descricaoLabel, '   ')
    click('Cadastrar caderno de estudo'); await waitCalledWith(props.onSubmit, { titulo: 'Matemática', descricao: null })
  })
})
describe('incertos na interface', () => {
  it('cadastro incerto bloqueia formulário, mostra correspondência e pede decisão confirmada', async () => {
    const props = renderPanel({ formMode: 'create', ...uncertain('create',
      { message: 'Autoria não confirmada.', possibleMatch: caderno,
        requested: { titulo: 'Matemática', descricao: 'Funções' } }) }); expect(label(tituloLabel)).toBeDisabled(); expectText('Registro encontrado')
    expectText(/Recarregar a página encerra este acompanhamento local/); click('Consultar antes de decidir'); await waitCalledWith(props.onReconcile)
    click('Usar este cadastro existente'); dialogClick('Usar cadastro existente', 'Cancelar'); expectNotCalled(props.onDecision)
    click('Usar este cadastro existente'); dialogClick('Usar cadastro existente', 'Usar este cadastro')
    await waitCalledWith(props.onDecision, 'accept-match'); click('Encerrar acompanhamento e voltar à lista')
    expect(role('dialog', 'Encerrar acompanhamento')).toHaveTextContent(/pode gerar um cadastro duplicado/)
    dialogClick('Encerrar acompanhamento', 'Encerrar acompanhamento'); await waitCalledWith(props.onDecision, 'stop-tracking')
  })
  it('edição incerta mostra enviados × atuais e decisões só após consulta', async () => {
    const props = renderPanel({ formMode: 'edit', editingCaderno: caderno, ...uncertain('edit',
      { message: 'Dados diferem.', requested: { titulo: 'Matemática II', descricao: null },
        current: { ...caderno, titulo: 'Matemática antiga', descricao: null } }) }); expectText(/Dados enviados:/); expectText(/Matemática II/)
    expectText(/Dados atuais do servidor:/); expectText(/Matemática antiga/); click('Reaplicar minhas alterações')
    dialogClick('Reaplicar alterações', 'Reaplicar alterações'); await waitCalledWith(props.onDecision, 'reapply')
    click('Usar dados atuais do servidor'); dialogClick('Usar dados atuais', 'Cancelar'); expect(props.onDecision).toHaveBeenCalledTimes(1)
  })
  it('exclusão incerta: decisões desabilitadas sem consulta; com atuais, confirmação antes de decidir', async () => {
    const semConsulta = renderPanel(uncertain('delete',
      { titulo: 'Matemática', message: 'Consulte antes.' })); expectText('Resultado da exclusão ainda não confirmado')
    for (const name of ['Manter caderno', 'Excluir novamente', 'Cadastrar caderno',
      'Editar caderno Matemática (ID 1)']) expectBtnDisabled(name)
    click('Consultar antes de decidir'); await waitCalledWith(semConsulta.onReconcile); const props = renderPanel(uncertain('delete',
      { titulo: 'Matemática', message: 'Ainda existe.', current: caderno })); expectText(/Dados atuais do servidor:/)
    click('Excluir novamente'); dialogClick('Excluir novamente', 'Cancelar'); expectNotCalled(props.onDecision)
    click('Manter caderno'); dialogClick('Manter caderno de estudo', 'Manter caderno')
    await waitCalledWith(props.onDecision, 'keep-notebook'); expectNoText('Nenhum caderno de estudo cadastrado')
  })
})

describe('CadernosPanel — foco do formulário (A1)', () => {
  // Harness com o mesmo ciclo da página: abrir define o modo,
  // cancelar/salvar fecha, erro mantém aberto.
  function Harness({ onSubmitImpl }) {
    const [formMode, setFormMode] = useState(null)
    const [editing, setEditing] = useState(null)
    return <CadernosPanel state={{ status: 'success', data: [caderno, semDescricao], error: null }}
      onRetry={vi.fn()} formMode={formMode} editingCaderno={editing}
      mutationState={{ status: 'idle' }} isSubmitting={false} isReconciling={false}
      onStartCreate={() => setFormMode('create')}
      onStartEdit={(c) => { setEditing(c); setFormMode('edit') }}
      onOpenContent={vi.fn()} onDelete={ok()}
      onSubmit={async (request) => { await onSubmitImpl(request); setFormMode(null); setEditing(null) }}
      onCancelForm={() => { setFormMode(null); setEditing(null) }}
      onReconcile={ok()} onDecision={ok()} />
  }
  const renderHarness = (onSubmitImpl = async () => {}) => {
    cleanup(); render(<Harness onSubmitImpl={onSubmitImpl} />); return userEvent.setup()
  }
  it('abrir cadastro foca o título; cancelar restaura o foco ao botão Cadastrar caderno', async () => {
    const user = renderHarness()
    await user.click(buttons('Cadastrar caderno')[0])
    expect(label(tituloLabel)).toHaveFocus()
    await user.click(buttons('Cancelar')[0])
    await waitFor(() => expect(buttons('Cadastrar caderno')[0]).toHaveFocus())
  })
  it('abrir edição foca o título; cancelar restaura o foco ao botão Editar do registro', async () => {
    const user = renderHarness()
    await user.click(buttons('Editar caderno Matemática (ID 1)')[0])
    expect(label(tituloLabel)).toHaveFocus()
    expect(label(tituloLabel)).toHaveValue('Matemática')
    await user.click(buttons('Cancelar')[0])
    await waitFor(() => expect(buttons('Editar caderno Matemática (ID 1)')[0]).toHaveFocus())
  })
  it('salvar cadastro com sucesso restaura o foco ao botão Cadastrar caderno', async () => {
    const user = renderHarness()
    await user.click(buttons('Cadastrar caderno')[0])
    await user.type(label(tituloLabel), 'Biologia')
    await user.click(buttons('Cadastrar caderno de estudo')[0])
    await waitFor(() => expect(buttons('Cadastrar caderno')[0]).toHaveFocus())
  })
  it('salvar edição com sucesso restaura o foco ao botão Editar do registro', async () => {
    const user = renderHarness()
    await user.click(buttons('Editar caderno História (ID 2)')[0])
    await user.type(label(descricaoLabel), 'Brasil colonial')
    await user.click(buttons('Salvar alterações')[0])
    await waitFor(() => expect(buttons('Editar caderno História (ID 2)')[0]).toHaveFocus())
  })
  it('erro ao salvar preserva formulário, valores e foco dentro do formulário', async () => {
    const user = renderHarness(async () => { throw new Error('Falha definida.') })
    await user.click(buttons('Cadastrar caderno')[0])
    await user.type(label(tituloLabel), 'Biologia')
    await user.type(label(descricaoLabel), 'Células')
    await user.click(buttons('Cadastrar caderno de estudo')[0])
    expectText('Falha definida.')
    expect(label(tituloLabel)).toHaveValue('Biologia')
    expect(label(descricaoLabel)).toHaveValue('Células')
    expect(buttons('Cancelar')[0]).toBeEnabled()
    expect(document.activeElement).not.toBe(document.body)
  })
})
