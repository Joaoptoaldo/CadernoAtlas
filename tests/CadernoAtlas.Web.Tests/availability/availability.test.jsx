import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderApp } from '../helpers/renderApp.jsx'
import { setupFetch, getCurrentMondayIso } from '../helpers/fetchMocks.js'

const btn = (name) => screen.getByRole('button', { name })
const click = (name) => fireEvent.click(btn(name))
const set = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const alert = async (t) => expect(await screen.findByRole('alert')).toHaveTextContent(t)
const gate = () => { let release; const p = new Promise((r) => { release = r }); return [p, () => release()] }
function fill(ini = '10:00', fim = '12:00') {
  click('Novo horário'); set('Data', getCurrentMondayIso()); set('Horário inicial', ini); set('Horário final', fim)
}
async function preview() { click('Gerar prévia'); await screen.findByText('Revisar anatomia') }
const incerto = (status = 500, data = { detail: 'Falha temporária.' }) => ({ availabilityPostResponse: { status, data } })

describe('Disponibilidades de estudo', () => {

  it('cria, atualiza só a lista semanal e invalida a prévia', async () => {
    const f = setupFetch(); renderApp(); await preview(); fill(); click('Salvar horário')
    expect(await screen.findByText('10:00–12:00')).toBeInTheDocument()
    expect(screen.queryByText('Revisar anatomia')).not.toBeInTheDocument()
    const post = f.mock.calls.find(([u, o]) => u === '/api/disponibilidades-estudo' && o?.method === 'POST')
    expect(JSON.parse(post[1].body)).toEqual({ data: getCurrentMondayIso(), horaInicio: '10:00', horaFim: '12:00' })
    expect(f.getAvailabilityRequests()).toBe(2); expect(f.getDemandListRequests()).toBe(1)
  })

  it('criação pendente mantém formulário, bloqueia planejamento e impede duplicidade', async () => {
    const [availabilityCreateGate, release] = gate(); const f = setupFetch({ availabilityCreateGate }); renderApp()
    await preview(); fill(); click('Salvar horário')
    for (const name of ['Salvando...', 'Fechar formulário', 'Gerar prévia', 'Confirmar planejamento']) {
      const b = btn(name); expect(b).toBeDisabled(); b.disabled = false; fireEvent.click(b)
    }; expect(screen.getByRole('heading', { name: 'Novo horário de estudo' })).toBeInTheDocument()
    expect(screen.getByText('Revisar anatomia')).toBeInTheDocument()
    expect([f.getAvailabilityPostRequests(), f.getAvailabilityRequests(), f.getPreviewRequests(), f.getConfirmationPostRequests()]).toEqual([1, 1, 1, 0])
    release(); expect(await screen.findByText('10:00–12:00')).toBeInTheDocument()
    expect(screen.queryByText('Revisar anatomia')).not.toBeInTheDocument()
  })

  it('confirmação pendente bloqueia o cadastro sem virar resultado incerto', async () => {
    const [confirmationGate, release] = gate(); const f = setupFetch({ confirmationGate }); renderApp()
    await preview(); fill(); click('Confirmar planejamento')
    expect(await screen.findByRole('button', { name: 'Confirmando…' })).toBeDisabled()
    const save = btn('Salvar horário'); expect(save).toBeDisabled(); save.disabled = false; fireEvent.click(save)
    await alert('Aguarde a operação em andamento antes de cadastrar uma disponibilidade.')
    expect(screen.queryByRole('button', { name: 'Consultar horários antes de tentar novamente' })).not.toBeInTheDocument()
    expect(f.getAvailabilityPostRequests()).toBe(0); release()
    expect(await screen.findByText('Planejamento confirmado')).toBeInTheDocument(); click('Salvar horário')
    expect(await screen.findByText('10:00–12:00')).toBeInTheDocument(); expect(f.getAvailabilityPostRequests()).toBe(1)
  })

  it('rejeita horário final anterior ao inicial sem chamar a API', () => {
    const f = setupFetch(); renderApp(); fill('16:00', '15:00'); click('Salvar horário')
    expect(screen.getByRole('alert')).toHaveTextContent('O horário final deve ser posterior ao horário inicial.')
    expect(f.getAvailabilityPostRequests()).toBe(0)
  })

  it.each([
    [400, 'A data informada é inválida.', true, false],
    [409, 'Já existe uma disponibilidade sobreposta.', false, false],
    [408, 'Não foi possível confirmar se a disponibilidade foi cadastrada', false, true],
    [429, 'Não foi possível confirmar se a disponibilidade foi cadastrada', false, true],
  ])('HTTP %s preserva campos; prévia e reconciliação conforme o ramo', async (status, detail, mantemPrevia, incertoStatus) => {
    const f = setupFetch(incerto(status, { detail })); renderApp(); await preview(); fill('13:00', '14:00'); click('Salvar horário')
    await alert(detail)
    expect(screen.getByLabelText('Data')).toHaveValue(getCurrentMondayIso())
    expect(screen.getByLabelText('Horário inicial')).toHaveValue('13:00')
    expect(screen.getByLabelText('Horário final')).toHaveValue('14:00')
    if (mantemPrevia) expect(screen.getByText('Revisar anatomia')).toBeInTheDocument()
    else expect(screen.queryByText('Revisar anatomia')).not.toBeInTheDocument()
    const consultar = screen.queryByRole('button', { name: 'Consultar horários antes de tentar novamente' })
    if (incertoStatus) expect(consultar).toBeInTheDocument(); else expect(consultar).not.toBeInTheDocument()
    expect(f.getAvailabilityPostRequests()).toBe(1)
  })

  it('incerto bloqueia prévia/fechar/trocar semana e reconcilia sem repetir o POST', async () => {
    const [availabilityGetGate, release] = gate(); const f = setupFetch({
      availability: [], availabilityGetGate, availabilityPostPersistsOnError: true,
      ...incerto(500, { id: 11, data: getCurrentMondayIso(), horaInicio: '10:00:00', horaFim: '12:00:00' }),
    }); renderApp(); fill(); click('Salvar horário')
    await alert('Não foi possível confirmar se a disponibilidade foi cadastrada')
    for (const name of ['Gerar prévia', 'Cancelar', 'Próxima semana', 'Nova demanda']) {
      expect(btn(name)).toBeDisabled()
    }; click('Consultar horários antes de tentar novamente'); expect(btn('Consultando horários…')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Novo horário de estudo' })).toBeInTheDocument(); release()
    expect(await screen.findByText('10:00–12:00')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Novo horário de estudo' })).not.toBeInTheDocument()
    expect(f.getAvailabilityPostRequests()).toBe(1); expect(btn('Próxima semana')).toBeEnabled()
  })

  it.each([
    ['consulta falha', () => ({ ...incerto(), availabilityGetGate: Promise.reject(new TypeError('Failed to fetch')) }), 'Failed to fetch'],
    ['não encontra o cadastro', () => ({
      availability: [{ id: 10, data: getCurrentMondayIso(), horaInicio: '08:00:00', horaFim: '09:00:00' }],
      ...incerto(500, { id: 11, data: getCurrentMondayIso(), horaInicio: '10:00:00', horaFim: '12:00:00' }),
    }), 'O horário informado ainda não aparece na lista'],
  ])('reconciliação (%s) mantém formulário e pendência sem repetir o POST', async (_n, opts, texto) => {
    const f = setupFetch(opts()); renderApp(); fill(); click('Salvar horário')
    expect(await screen.findByText((c) => c.includes('Não foi possível confirmar se a disponibilidade foi cadastrada'))).toBeInTheDocument()
    click('Consultar horários antes de tentar novamente')
    await waitFor(() => expect(screen.getAllByRole('alert').some((a) => a.textContent.includes(texto))).toBe(true))
    expect(screen.getByRole('heading', { name: 'Novo horário de estudo' })).toBeInTheDocument()
    expect(btn('Consultar horários antes de tentar novamente')).toBeEnabled(); expect(f.getAvailabilityPostRequests()).toBe(1)
  })
})
