import { describe, expect, it } from 'vitest'
import { mountAppWithPreview } from '../helpers/mountApp.js'
import { click, set, expectAlert, expectPreview, expectNoPreview, requestBody, findText, label, queryRole, expectRoleText } from '../helpers/ui.js'
import { getCurrentMondayIso } from '../helpers/fetchMocks.js'

function fill(ini = '10:00', fim = '12:00') {
  click('Novo horário'); set('Data', getCurrentMondayIso()); set('Horário inicial', ini); set('Horário final', fim)
}
const fillAndSave = (ini, fim) => { fill(ini, fim); click('Salvar horário') }
const postError = (status, data) => ({ availabilityPostResponse: { status, data } })

describe('Disponibilidades', () => {
  it('valida horário sem API; payload exato invalida prévia', async () => {
    const f = await mountAppWithPreview(); fillAndSave('16:00', '15:00')
    expectRoleText('alert', 'O horário final deve ser posterior ao horário inicial.')
    expect(f.getAvailabilityPostRequests()).toBe(0); expectPreview()
    set('Horário inicial', '10:00'); set('Horário final', '12:00'); click('Salvar horário')
    await findText('10:00–12:00'); expectNoPreview()
    expect(requestBody(f, 'POST', '/api/disponibilidades-estudo'))
      .toEqual({ data: getCurrentMondayIso(), horaInicio: '10:00', horaFim: '12:00' })
  })
  // Classe 400/409/408: 400 mantém prévia, 409 invalida, 408 é incerto (consultar).
  it.each([[400, 'A data informada é inválida.', true, false],
    [409, 'Já existe uma disponibilidade sobreposta.', false, false],
    [408, 'Não foi possível confirmar se a disponibilidade foi cadastrada', false, true]])('HTTP %s preserva campos; prévia conforme o ramo', async (status, detail, mantemPrevia, incerto) => {
    const f = await mountAppWithPreview(postError(status, { detail })); fillAndSave('13:00', '14:00')
    await expectAlert(detail); expect(label('Horário inicial')).toHaveValue('13:00')
    if (mantemPrevia) expectPreview(); else expectNoPreview()
    const consultar = queryRole('button', 'Consultar horários antes de tentar novamente')
    if (incerto) expect(consultar).toBeInTheDocument(); else expect(consultar).not.toBeInTheDocument()
    expect(f.getAvailabilityPostRequests()).toBe(1)
  })
})
