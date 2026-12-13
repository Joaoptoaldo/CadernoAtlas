import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { btn, clickBtn, detailsQueue, session, setupAndOpen, setupAndOpenDetails } from './helpers.jsx'

describe('Detalhe da sessão — acessibilidade e foco', () => {
  it('abrir foca dentro; Tab/Shift+Tab contidos; Escape fecha e restaura', async () => {
    const target = session({ titulo: 'Foco detalhe' })
    const { user, modal } = await setupAndOpenDetails({ studySessions: [target] }, target.titulo)
    const closeButton = btn('Fechar detalhes da sessão', modal); expect(closeButton).toHaveFocus()
    btn('Fechar', modal).focus(); await user.tab() // último -> primeiro
    expect(closeButton).toHaveFocus()
    await user.tab({ shift: true }) // primeiro -> último
    expect(btn('Fechar', modal)).toHaveFocus(); await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(btn(`Ver detalhes da sessão ${target.titulo}`)).toHaveFocus()
  })
  it('confirmação aninhada tem foco próprio; Escape não fecha o detalhe', async () => {
    const target = session({ titulo: 'Confirmação aninhada' })
    const { user, modal } = await setupAndOpenDetails({ studySessions: [target] }, target.titulo)
    await clickBtn(user, 'Excluir sessão', modal)
    const confirm = await screen.findByRole('dialog', { name: /Excluir sessão de estudo/i })
    expect(btn('Cancelar', confirm)).toHaveFocus()
    await user.keyboard('{Escape}') // fecha só a confirmação
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Excluir sessão/i })).not.toBeInTheDocument())
    const detail = screen.getByRole('dialog', { name: target.titulo })
    expect(detail.contains(document.activeElement)).toBe(true)
  })
  it('edição mantém diálogo nomeado; Escape volta à visualização', async () => {
    const target = session({ titulo: 'Editar com teclado' })
    const { user, modal } = await setupAndOpenDetails({ studySessions: [target] }, target.titulo)
    await clickBtn(user, 'Editar sessão', modal)
    const editing = await screen.findByRole('dialog', { name: 'Editar sessão de estudo' })
    expect(editing.contains(document.activeElement)).toBe(true); await user.keyboard('{Escape}')
    const view = await screen.findByRole('dialog', { name: target.titulo })
    expect(view.contains(document.activeElement)).toBe(true)
  })
  it('erro ao carregar anuncia alerta, recebe foco e Escape restaura', async () => {
    const target = session({ titulo: 'Detalhe com erro' })
    const { user } = await setupAndOpen(
      { studySessions: [target], ...detailsQueue({ status: 500, data: { detail: 'Falha.' } }) }, target.titulo)
    await clickBtn(user, `Ver detalhes da sessão ${target.titulo}`)
    const modal = await screen.findByRole('dialog', { name: 'Erro ao carregar' })
    expect(within(modal).getByRole('alert')).toBeInTheDocument()
    expect(modal.contains(document.activeElement)).toBe(true); await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(btn(`Ver detalhes da sessão ${target.titulo}`)).toHaveFocus()
  })
})
