import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { expectNoText, expectText } from '../helpers/ui.js'
import { clickBtn, session, setupAndOpen } from './helpers.jsx'

describe('Sessões de estudo — Listagem', () => {
  it('lista situações com rótulos e vínculo; filtro por situação restringe e limpar restaura', async () => {
    const sessions = [0, 1, 2, 3].map((situacao) => session({ id: situacao + 1,
      titulo: `Sessão ${situacao}`, situacao, demandaAcademicaId: situacao === 0 ? 1 : null }))
    sessions.push(session({ id: 99, titulo: 'Estranha', situacao: 99 }))
    const { user } = await setupAndOpen({ studySessions: sessions }, 'Sessão 0')
    for (const label of ['Planejada', 'Em andamento', 'Concluída', 'Cancelada', 'Desconhecida']) {
      expect(screen.getAllByText(label, { selector: '.study-session-status' }).length).toBeGreaterThan(0)
    }
    expectText('Demanda acadêmica #1')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filtrar situação' }), 'EmAndamento')
    expectText('Sessão 1')
    expectNoText('Sessão 0')
    await clickBtn(user, 'Limpar filtros')
    expectText('Sessão 0')
  })
})
