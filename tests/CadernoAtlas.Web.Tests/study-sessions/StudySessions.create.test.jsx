import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { btn, openSessions, session, setup } from './helpers.jsx'

async function openCreate(user) {
  await openSessions(user)
  await user.click(btn('Nova sessão de estudo'))
  return screen.getByRole('heading', { name: 'Nova sessão de estudo' }).closest('form')
}

async function fillAndSubmit(user, form, title) {
  await user.type(within(form).getByLabelText('Título'), title)
  await user.type(within(form).getByLabelText('Data planejada'), '2026-11-20')
  await user.type(within(form).getByLabelText('Horário de início'), '09:30')
  await user.click(btn('Criar sessão', form))
}

const postBody = (fetchMock) => JSON.parse(
  fetchMock.mock.calls.filter(([path, init]) => path === '/api/sessoes-estudo' && init?.method === 'POST').at(-1)[1].body,
)

describe('Sessões de estudo — Criação', () => {
  it('cria sem vínculo com payload exato e, com tarefa, não envia demanda e tarefa juntas', async () => {
    const { fetchMock, user } = setup({ studySessions: [],
      tasksByDemand: { 1: [{ id: 8, demandaAcademicaId: 1, titulo: 'Lista de exercícios', descricao: null, ordem: 0, esforcoEstimadoMinutos: 30, situacao: 0 }] },
    })
    let form = await openCreate(user)
    await user.clear(within(form).getByLabelText('Duração planejada (minutos)'))
    await user.type(within(form).getByLabelText('Duração planejada (minutos)'), '45')
    await fillAndSubmit(user, form, 'Revisar fisiologia')
    expect(await screen.findByText('Revisar fisiologia')).toBeInTheDocument()
    expect(postBody(fetchMock)).toEqual({
      titulo: 'Revisar fisiologia', dataPlanejada: '2026-11-20', horaInicioPlanejada: '09:30',
      duracaoPlanejadaMinutos: 45, demandaAcademicaId: null, tarefaDemandaId: null, observacoes: null, })

    form = await openCreate(user)
    await user.selectOptions(within(form).getByLabelText('Demanda acadêmica (opcional)'), '1')
    expect(await within(form).findByRole('option', { name: 'Lista de exercícios' })).toBeInTheDocument()
    await user.selectOptions(within(form).getByLabelText('Tarefa (opcional)'), '8')
    await fillAndSubmit(user, form, 'Resolver lista')
    await waitFor(() => expect(fetchMock.getStudySessionPostRequests()).toBe(2))
    expect(postBody(fetchMock)).toMatchObject({ demandaAcademicaId: null, tarefaDemandaId: 8 })
  })

  it('criação incerta não repete o POST nem assume sessão idêntica preexistente como confirmação', async () => {
    const preexisting = session({ id: 42, titulo: 'Duplicada', dataPlanejada: '2026-11-20', horaInicioPlanejada: '09:30:00', duracaoPlanejadaMinutos: 60 })
    const { fetchMock, user } = setup({ studySessions: [preexisting], studySessionCreateNetworkFailures: 1,
      studySessionListQueues: { '/api/sessoes-estudo': [{ data: [preexisting] }] }, })
    const form = await openCreate(user)
    await fillAndSubmit(user, form, 'Duplicada')

    expect(await within(form).findByText(/resultado da operação é incerto/)).toBeInTheDocument()
    expect(btn('Criar sessão', form)).toBeDisabled()
    await user.click(btn('Consultar sessões antes de tentar novamente', form))
    expect(await within(form).findByText(/Não foi possível confirmar a criação/)).toBeInTheDocument()
    expect(btn('Criar sessão', form)).toBeDisabled()
    expect(fetchMock.getStudySessionPostRequests()).toBe(1)
  })

  it('criação confirmada com falha de sincronização: atualizar fecha o formulário sem novo POST', async () => {
    const { fetchMock, user } = setup({ studySessions: [], studySessionListQueues: {
        '/api/sessoes-estudo': [{ data: [] }, { data: [] }, { error: new TypeError('Failed to fetch') }], }, })
    const form = await openCreate(user)
    await fillAndSubmit(user, form, 'Confirmada sem sync')

    expect((await screen.findAllByText(/A sessão foi criada, mas a lista não pôde ser atualizada/)).length).toBeGreaterThan(0)
    expect(btn('Criar sessão', form)).toBeDisabled()
    await user.click(btn('Atualizar lista de sessões', form))
    expect(await screen.findByText('Confirmada sem sync')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Nova sessão de estudo' })).not.toBeInTheDocument())
    expect(fetchMock.getStudySessionPostRequests()).toBe(1)
  })
})
