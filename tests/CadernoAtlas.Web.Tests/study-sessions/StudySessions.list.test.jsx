import { describe, it } from 'vitest'
import { screen } from '@testing-library/react'
import { expectNoText, expectText } from '../helpers/ui.js'
import { clickBtn, session, setupAndOpen } from './helpers.jsx'

describe('Sessões de estudo — Listagem', () => {
  it('filtro por situação restringe e limpar restaura', async () => {
    const sessions = [session({ titulo: 'Planejada A' }),
      session({ id: 2, titulo: 'Ativa B', situacao: 1 })]
    const { user } = await setupAndOpen({ studySessions: sessions }, 'Planejada A')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filtrar situação' }), 'EmAndamento')
    expectText('Ativa B'); expectNoText('Planejada A')
    await clickBtn(user, 'Limpar filtros'); expectText('Planejada A')
  })
})
