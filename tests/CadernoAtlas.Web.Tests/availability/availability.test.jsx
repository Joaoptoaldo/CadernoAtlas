import { describe, expect, it } from 'vitest'
import { mountApp, mountAppWithPreview } from '../helpers/mountApp.js'
import { btn, click, set, expectAlert, gate, clickDisabled, expectPreview, expectNoPreview, expectBtnDisabled, expectBtnEnabled, requestBody, findText, label, queryRole, expectNoRole, expectRoleText } from '../helpers/ui.js'
import { getCurrentMondayIso } from '../helpers/fetchMocks.js'

function fill(ini = '10:00', fim = '12:00') {
  click('Novo horário'); set('Data', getCurrentMondayIso()); set('Horário inicial', ini); set('Horário final', fim)
}
const fillAndSave = (ini, fim) => { fill(ini, fim); click('Salvar horário') }
const postError = (status, data) => ({ availabilityPostResponse: { status, data } })

describe('Disponibilidades', () => {
  it('valida horário; pendente bloqueia; payload', async () => {
    const [availabilityCreateGate, release] = gate()
    const f = await mountAppWithPreview({ availabilityCreateGate }); fillAndSave('16:00', '15:00')
    expectRoleText('alert', 'O horário final deve ser posterior ao horário inicial.')
    expect(f.getAvailabilityPostRequests()).toBe(0)
    set('Horário inicial', '10:00'); set('Horário final', '12:00'); click('Salvar horário')
    for (const name of ['Salvando...', 'Fechar formulário', 'Gerar prévia', 'Confirmar planejamento']) clickDisabled(name)
    expectPreview()
    expect([f.getAvailabilityPostRequests(), f.getPreviewRequests(), f.getConfirmationPostRequests()]).toEqual([1, 1, 0])
    release(); await findText('10:00–12:00')
    expectNoPreview()
    expect(requestBody(f, 'POST', '/api/disponibilidades-estudo'))
      .toEqual({ data: getCurrentMondayIso(), horaInicio: '10:00', horaFim: '12:00' })
    expect([f.getAvailabilityRequests(), f.getDemandListRequests()]).toEqual([2, 1])
  })

  it.each([
    [400, 'A data informada é inválida.', true, false],
    [409, 'Já existe uma disponibilidade sobreposta.', false, false],
    [408, 'Não foi possível confirmar se a disponibilidade foi cadastrada', false, true],
  ])('HTTP %s preserva campos; prévia conforme o ramo', async (status, detail, mantemPrevia, incerto) => {
    const f = await mountAppWithPreview(postError(status, { detail })); fillAndSave('13:00', '14:00')
    await expectAlert(detail); expect(label('Horário inicial')).toHaveValue('13:00')
    if (mantemPrevia) expectPreview()
    else expectNoPreview()
    const consultar = queryRole('button', 'Consultar horários antes de tentar novamente')
    if (incerto) expect(consultar).toBeInTheDocument(); else expect(consultar).not.toBeInTheDocument()
    expect(f.getAvailabilityPostRequests()).toBe(1)
  })

  it('incerto bloqueia e reconcilia sem repetir o POST', async () => {
    const [availabilityGetGate, release] = gate(); const f = mountApp({
      availability: [], availabilityGetGate, availabilityPostPersistsOnError: true,
      ...postError(500, { id: 11, data: getCurrentMondayIso(), horaInicio: '10:00:00', horaFim: '12:00:00' }),
    }); fillAndSave()
    await expectAlert('Não foi possível confirmar se a disponibilidade foi cadastrada')
    for (const name of ['Gerar prévia', 'Cancelar', 'Próxima semana']) expectBtnDisabled(name)
    click('Consultar horários antes de tentar novamente'); btn('Consultando horários…')
    release(); await findText('10:00–12:00')
    expectNoRole('heading', 'Novo horário de estudo')
    expect(f.getAvailabilityPostRequests()).toBe(1); expectBtnEnabled('Próxima semana')
  })
})
