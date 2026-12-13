import { describe, expect, it } from 'vitest'
import { mountApp, mountAppWithPreview } from '../helpers/mountApp.js'
import { btn, click, expectAlert, set, gate, clickDisabled, expectBtnDisabled, requestBody, findText, findRole, expectNoRole } from '../helpers/ui.js'
import { buildPreview, getCurrentMondayIso } from '../helpers/fetchMocks.js'

const confirmPlanning = () => click('Confirmar planejamento')
describe('Planejamento semanal', () => {
  it.each([
    ['demandas', { demandFailures: 1 }, 'Falha temporária', '09:00–11:00', 'Prova de Anatomia', [2, 1]],
    ['disponibilidades', { availabilityFailures: 1 }, 'Falha temporária ao carregar horários', 'Prova de Anatomia', '09:00–11:00', [1, 2]],
  ])('falha inicial de %s: retry só dessa lista', async (_n, opts, erro, jaCarregado, recuperado, contadores) => {
    const f = mountApp(opts)
    await findText(erro); await findText(jaCarregado)
    click('Tentar novamente'); await findText(recuperado)
    expect([f.getDemandListRequests(), f.getAvailabilityRequests()]).toEqual(contadores)
  })

  it('confirmação pendente bloqueia cadastro; payload da proposta', async () => {
    const [confirmationGate, release] = gate(); const f = await mountAppWithPreview({ confirmationGate })
    click('Novo horário'); set('Data', getCurrentMondayIso()); set('Horário inicial', '10:00'); set('Horário final', '12:00')
    confirmPlanning()
    expect(await findRole('button', 'Confirmando…')).toBeDisabled()
    clickDisabled('Confirmando…'); clickDisabled('Salvar horário')
    await expectAlert('Aguarde a operação em andamento antes de cadastrar uma disponibilidade.')
    expect([f.getConfirmationPostRequests(), f.getAvailabilityPostRequests()]).toEqual([1, 0]); release()
    await findText('Planejamento confirmado')
    const { inicioSemana, agora, propostaId, alocacoes } = buildPreview(getCurrentMondayIso())
    expect(requestBody(f, 'POST', '/api/planejamento-semanal/confirmar'))
      .toEqual({ inicioSemana, agora, propostaId, alocacoes })
  })

  it('confirmação incerta (500) exige nova prévia', async () => {
    const f = await mountAppWithPreview({ postResponse: { status: 500, data: { detail: 'Falha temporária.' } } })
    confirmPlanning()
    await expectAlert('Não foi possível verificar se o planejamento foi salvo')
    expectNoRole('button', 'Confirmar planejamento')
    click('Tentar novamente'); await findText('Revisar anatomia')
    expect([f.getPreviewRequests(), f.getConfirmationPostRequests()]).toEqual([2, 1])
  })

  it.each([
    [409, 'A proposta não pode mais ser confirmada.', 'Prévia desatualizada'],
    [400, 'A proposta enviada é inválida.', 'A proposta enviada é inválida.'],
  ])('confirmação HTTP %s: alerta próprio', async (status, detail, alerta) => {
    const f = await mountAppWithPreview({ postResponse: { status, data: { detail } } })
    confirmPlanning(); await expectAlert(alerta)
    if (status === 409) {
      await expectAlert('O planejamento não foi salvo. Nenhuma sessão desta proposta foi criada.')
      expectNoRole('button', 'Confirmar planejamento')
      btn('Tentar novamente')
    } else {
      expectBtnDisabled('Confirmar planejamento')
      expectNoRole('button', 'Tentar novamente')
    }
    expect(f.getConfirmationPostRequests()).toBe(1)
  })
})
