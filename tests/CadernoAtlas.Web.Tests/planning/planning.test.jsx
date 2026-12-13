import { describe, expect, it } from 'vitest'
import { mountAppWithPreview } from '../helpers/mountApp.js'
import { btn, click, expectAlert, expectBtnDisabled, requestBody, findText, expectNoRole } from '../helpers/ui.js'
import { buildPreview, getCurrentMondayIso } from '../helpers/fetchMocks.js'

const confirmPlanning = () => click('Confirmar planejamento'); describe('Planejamento semanal', () => {
  it('confirmação envia payload exato da proposta', async () => {
    const f = await mountAppWithPreview(); confirmPlanning(); await findText('Planejamento confirmado')
    const { inicioSemana, agora, propostaId, alocacoes } = buildPreview(getCurrentMondayIso())
    expect(requestBody(f, 'POST', '/api/planejamento-semanal/confirmar'))
      .toEqual({ inicioSemana, agora, propostaId, alocacoes })
  })
  it('confirmação incerta (500) exige nova prévia, sem repetir POST', async () => {
    const f = await mountAppWithPreview({ postResponse: { status: 500, data: { detail: 'Falha temporária.' } } })
    confirmPlanning(); await expectAlert('Não foi possível verificar se o planejamento foi salvo')
    expectNoRole('button', 'Confirmar planejamento'); click('Tentar novamente'); await findText('Revisar anatomia')
    expect([f.getPreviewRequests(), f.getConfirmationPostRequests()]).toEqual([2, 1])
  })
  it.each([
    [409, 'A proposta não pode mais ser confirmada.', 'Prévia desatualizada'],
    [400, 'A proposta enviada é inválida.', 'A proposta enviada é inválida.'],
  ])('confirmação HTTP %s: alerta e ramo próprios', async (status, detail, alerta) => {
    const f = await mountAppWithPreview({ postResponse: { status, data: { detail } } })
    confirmPlanning(); await expectAlert(alerta); if (status === 409) {
      await expectAlert('O planejamento não foi salvo. Nenhuma sessão desta proposta foi criada.')
      expectNoRole('button', 'Confirmar planejamento'); btn('Tentar novamente')
    } else {
      expectBtnDisabled('Confirmar planejamento'); expectNoRole('button', 'Tentar novamente')
    }; expect(f.getConfirmationPostRequests()).toBe(1)
  })
})
