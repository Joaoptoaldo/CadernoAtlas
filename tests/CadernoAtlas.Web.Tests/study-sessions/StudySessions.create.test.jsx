import { describe, expect, it } from 'vitest'
import { waitFor } from '@testing-library/react'
import { findRole, requestBody } from '../helpers/ui.js'
import { btn, clickBtn, consultSessions, expectFoundText, formOf, label, listQueue, openSessions, session, setup } from './helpers.jsx'

async function openCreate(user) {
  await openSessions(user)
  await clickBtn(user, 'Nova sessão de estudo')
  return formOf(undefined, 'Nova sessão de estudo')
}
async function fillAndSubmit(user, form, title) {
  await user.type(label('Título', form), title)
  await user.type(label('Data planejada', form), '2026-11-20')
  await user.type(label('Horário de início', form), '09:30')
  await clickBtn(user, 'Criar sessão', form)
}
const postBody = (fetchMock) => requestBody(fetchMock, 'POST', '/api/sessoes-estudo')

describe('Sessões de estudo — Criação', () => {
  it('cria com payload exato; com tarefa, não envia demanda junto', async () => {
    const { fetchMock, user } = setup({ studySessions: [], tasksByDemand: { 1: [
      { id: 8, demandaAcademicaId: 1, titulo: 'Lista de exercícios', situacao: 0 }] } })
    let form = await openCreate(user)
    await user.clear(label('Duração planejada (minutos)', form))
    await user.type(label('Duração planejada (minutos)', form), '45')
    await fillAndSubmit(user, form, 'Revisar fisiologia')
    await expectFoundText('Revisar fisiologia')
    expect(postBody(fetchMock)).toEqual({ titulo: 'Revisar fisiologia', dataPlanejada: '2026-11-20',
      horaInicioPlanejada: '09:30', duracaoPlanejadaMinutos: 45, demandaAcademicaId: null,
      tarefaDemandaId: null, observacoes: null })

    form = await openCreate(user)
    await user.selectOptions(label('Demanda acadêmica (opcional)', form), '1')
    await findRole('option', 'Lista de exercícios', form)
    await user.selectOptions(label('Tarefa (opcional)', form), '8')
    await fillAndSubmit(user, form, 'Resolver lista')
    await waitFor(() => expect(fetchMock.getStudySessionPostRequests()).toBe(2))
    expect(postBody(fetchMock)).toMatchObject({ demandaAcademicaId: null, tarefaDemandaId: 8 })
  })

  it('criação incerta não repete POST nem assume idêntica preexistente', async () => {
    const preexisting = session({ id: 42, titulo: 'Duplicada', dataPlanejada: '2026-11-20',
      horaInicioPlanejada: '09:30:00', duracaoPlanejadaMinutos: 60 })
    const { fetchMock, user } = setup({ studySessions: [preexisting], studySessionCreateNetworkFailures: 1,
      ...listQueue([preexisting]) })
    const form = await openCreate(user)
    await fillAndSubmit(user, form, 'Duplicada')
    await expectFoundText(/resultado da operação é incerto/, form)
    expect(btn('Criar sessão', form)).toBeDisabled()
    await consultSessions(user, form)
    await expectFoundText(/Não foi possível confirmar a criação/, form)
    expect(fetchMock.getStudySessionPostRequests()).toBe(1)
  })
})
