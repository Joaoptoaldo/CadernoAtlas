import { describe, expect, it } from 'vitest'
import { screen, within } from '@testing-library/react'
import { btn, closeModal, openDetails, openSessions, session, setup, status } from './helpers.jsx'

describe('Sessões de estudo — Listagem', () => {
  it('lista as situações com rótulos, vínculos e detalhes; situação desconhecida não quebra', async () => {
    const sessions = [
      session({ id: 1, titulo: 'Planejada A', situacao: 0, demandaAcademicaId: 1 }),
      session({ id: 2, titulo: 'Ativa B', situacao: 1, duracaoPlanejadaMinutos: 120, observacoes: 'Foco cardiovascular' }),
      session({ id: 3, titulo: 'Feita C', situacao: 2, duracaoRealMinutos: 55, tarefaDemandaId: 3 }),
      session({ id: 4, titulo: 'Cancelada D', situacao: 3 }),
      session({ id: 99, titulo: 'Estranha E', situacao: 99 }),
      session({ id: 999, titulo: 'Removida F' }),
    ]
    const { user } = setup({
      studySessions: sessions,
      studySessionDetails: { 999: { status: 404, data: { title: 'Sessão de estudo não encontrada.' } } },
    })
    await openSessions(user, 'Planejada A')

    for (const label of ['Planejada', 'Em andamento', 'Concluída', 'Cancelada', 'Desconhecida']) {
      expect(screen.getAllByText(label, { selector: '.study-session-status' }).length).toBeGreaterThan(0)
    }
    expect(screen.getByText('Demanda acadêmica #1')).toBeInTheDocument()
    expect(screen.getByText('Tarefa #3')).toBeInTheDocument()

    const modal = await openDetails(user, 'Ativa B')
    expect(within(modal).getByText('Foco cardiovascular')).toBeInTheDocument()
    expect(within(modal).getByText('2 h')).toBeInTheDocument()
    expect(status('Em andamento', modal)).toBeInTheDocument()
    await closeModal(user, modal)

    const unknown = await openDetails(user, 'Estranha E')
    expect(status('Desconhecida', unknown)).toBeInTheDocument()
    await closeModal(user, unknown)
    const gone = await openDetails(user, 'Removida F', 'Sessão não encontrada')
    expect(within(gone).getByText(/não existe ou foi removida/)).toBeInTheDocument()
  })

  it('erro na consulta permite tentar novamente e então mostra o estado vazio', async () => {
    const { user } = setup({ studySessions: [], studySessionFailures: 1 })
    await openSessions(user)
    expect(await screen.findByText('Não foi possível carregar as sessões de estudo')).toBeInTheDocument()
    await user.click(btn('Tentar novamente'))
    expect(await screen.findByText('Nenhuma sessão de estudo encontrada')).toBeInTheDocument()
  })

  it('filtra por situação e intervalo de datas (labels associados aos campos)', async () => {
    const sessions = [0, 1, 2, 3].map((situacao) => session({
      id: situacao + 1,
      titulo: `Sessão ${situacao}`,
      situacao,
      dataPlanejada: `2026-11-${10 + situacao * 3}`,
    }))
    const { user } = setup({
      studySessions: sessions,
      studySessionDetails: { 999: { status: 404, data: { title: 'Sessão de estudo não encontrada.' } } },
    })
    await openSessions(user, 'Sessão 0')

    const select = screen.getByRole('combobox', { name: 'Filtrar situação' })
    for (const [value, visible] of [['Planejada', 0], ['EmAndamento', 1], ['Concluida', 2], ['Cancelada', 3]]) {
      await user.selectOptions(select, value)
      expect(screen.getByText(`Sessão ${visible}`)).toBeInTheDocument()
      expect(screen.queryByText(`Sessão ${(visible + 1) % 4}`)).not.toBeInTheDocument()
    }
    await user.click(btn('Limpar filtros'))
    expect(screen.getByText('Sessão 3')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Data inicial'), '2026-11-13')
    expect(screen.queryByText('Sessão 0')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Data final'), '2026-11-16')
    expect(screen.queryByText('Sessão 3')).not.toBeInTheDocument()
    expect(screen.getByText('Sessão 1')).toBeInTheDocument()
  })

})
