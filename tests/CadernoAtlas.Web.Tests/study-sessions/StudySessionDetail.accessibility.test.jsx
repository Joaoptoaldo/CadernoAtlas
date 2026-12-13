import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import {
  btn, clickBtn, detailsQueue, session, setupAndOpen, setupAndOpenDetails,
} from './helpers.jsx'

describe('Detalhe da sessão — acessibilidade e foco', () => {
  it('abrir move o foco para dentro; Tab/Shift+Tab contidos; Escape fecha e restaura o foco', async () => {
    const target = session({ titulo: 'Foco detalhe' })
    const { user, modal } = await setupAndOpenDetails({ studySessions: [target] }, target.titulo)

    const closeButton = btn('Fechar detalhes da sessão', modal)
    expect(closeButton).toHaveFocus()

    // Tab a partir do último focável volta para o primeiro do diálogo.
    btn('Fechar', modal).focus()
    await user.tab()
    expect(modal.contains(document.activeElement)).toBe(true)
    expect(closeButton).toHaveFocus()

    // Shift+Tab a partir do primeiro vai para o último.
    await user.tab({ shift: true })
    expect(btn('Fechar', modal)).toHaveFocus()

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(btn(`Ver detalhes da sessão ${target.titulo}`)).toHaveFocus()
  })

  it('confirmação aninhada gerencia o próprio foco sem fechar o detalhe no Escape', async () => {
    const target = session({ titulo: 'Confirmação aninhada' })
    const { user, modal } = await setupAndOpenDetails({ studySessions: [target] }, target.titulo)

    await clickBtn(user, 'Excluir sessão', modal)
    const confirm = await screen.findByRole('dialog', { name: /Excluir sessão de estudo/i })
    expect(btn('Cancelar', confirm)).toHaveFocus()

    // Escape fecha só a confirmação; o detalhe continua aberto e focado.
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Excluir sessão/i }))
      .not.toBeInTheDocument())
    const detail = screen.getByRole('dialog', { name: target.titulo })
    expect(detail.contains(document.activeElement)).toBe(true)

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(btn(`Ver detalhes da sessão ${target.titulo}`)).toHaveFocus()
  })

  it('edição mantém diálogo nomeado e Escape volta à visualização', async () => {
    const target = session({ titulo: 'Editar com teclado' })
    const { user, modal } = await setupAndOpenDetails({ studySessions: [target] }, target.titulo)

    await clickBtn(user, 'Editar sessão', modal)
    const editing = await screen.findByRole('dialog', { name: 'Editar sessão de estudo' })
    expect(editing.contains(document.activeElement)).toBe(true)

    await user.keyboard('{Escape}')
    const view = await screen.findByRole('dialog', { name: target.titulo })
    expect(within(view).getByRole('heading', { name: target.titulo })).toBeInTheDocument()
    expect(view.contains(document.activeElement)).toBe(true)
  })

  it('erro ao carregar anuncia alerta, recebe foco e Escape fecha restaurando', async () => {
    const target = session({ titulo: 'Detalhe com erro' })
    const { user } = await setupAndOpen(
      { studySessions: [target], ...detailsQueue({ status: 500, data: { detail: 'Falha.' } }) },
      target.titulo,
    )
    await clickBtn(user, `Ver detalhes da sessão ${target.titulo}`)
    const modal = await screen.findByRole('dialog', { name: 'Erro ao carregar' })
    expect(within(modal).getByRole('alert')).toBeInTheDocument()
    expect(modal.contains(document.activeElement)).toBe(true)

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(btn(`Ver detalhes da sessão ${target.titulo}`)).toHaveFocus()
  })

  it('ações repetidas dos cards têm nome com a sessão', async () => {
    const first = session({ id: 1, titulo: 'Primeira' })
    const second = session({ id: 2, titulo: 'Segunda' })
    await setupAndOpen({ studySessions: [first, second] }, first.titulo)
    expect(btn('Iniciar sessão Primeira')).toBeInTheDocument()
    expect(btn('Excluir sessão Segunda')).toBeInTheDocument()
    expect(btn('Cancelar sessão Segunda')).toBeInTheDocument()
  })

  it('trocar de seção move o foco ao conteúdo e atualiza o título', async () => {
    const { user } = await setupAndOpen({ studySessions: [session()] }, 'Sessão A')
    await clickBtn(user, 'Meus concursos')
    expect(document.title).toContain('Meus concursos')
    expect(document.activeElement?.tagName).toBe('MAIN')
  })
})
