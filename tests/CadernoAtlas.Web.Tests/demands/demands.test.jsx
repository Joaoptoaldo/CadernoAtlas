import { describe, expect, it } from 'vitest'
import { click, set, expectAlert, gate, clickDisabled, noConfirm, noReconcile, goPlanning, goDemands, expectNoPreview, expectBtnEnabled, findRequest, requestBody, findText, findRole, expectNoText, label, clickFirstButton } from '../helpers/ui.js'
import { mountApp, mountAppWithPreview } from '../helpers/mountApp.js'

const saveDemand = () => click('Salvar demanda'); const saveChanges = () => click('Salvar alterações')
async function openEdit() { goDemands(); await findText('Demanda gerenciada ativa'); clickFirstButton(/^Editar demanda /) }
async function editTitleAndSave(titulo, situacao) {
  await openEdit(); set('Título', titulo); if (situacao) set('Situação da demanda', situacao)
  saveChanges()
}

describe('Demandas', () => {
  // 400 preservando prévia/campo coberto em disponibilidades; aqui payload + invalidação.
  it('cadastro: payload normalizado atualiza e invalida a prévia', async () => {
    const f = await mountAppWithPreview(); click('Nova demanda')
    set('Título', '  Trabalho de Fisiologia  '); set('Descrição (opcional)', '  Preparar apresentação  ')
    set('Tipo', '1'); set('Importância', '2'); set('Prazo (opcional)', '2026-11-05')
    set('Esforço estimado em minutos (opcional)', '90'); saveDemand()
    await findRole('heading', 'Trabalho de Fisiologia'); expectNoPreview()
    expect(requestBody(f, 'POST', '/api/demandas-academicas')).toEqual({ titulo: 'Trabalho de Fisiologia',
      descricao: 'Preparar apresentação', tipo: 1, prazo: '2026-11-05', importancia: 2, esforcoEstimadoMinutos: 90 })
  })
  it('sync falho não vira incerto (MutationSyncError)', async () => {
    const [createGate, release] = gate()
    const f = await mountAppWithPreview({ createGate, allDemandReconcileFailures: 1 })
    click('Nova demanda'); set('Título', 'Trabalho de Fisiologia'); set('Tipo', '1'); set('Importância', '2'); saveDemand()
    clickDisabled('Salvando...'); clickDisabled('Gerar prévia'); clickDisabled('Confirmar planejamento')
    expect(f.getDemandPostRequests()).toBe(1)
    release(); await expectAlert(/A demanda foi criada, mas a lista não pôde ser atualizada/)
    expectNoText(/Não foi possível confirmar/); noConfirm()
    click('Atualizar lista de demandas'); await findText('Trabalho de Fisiologia')
    expectBtnEnabled('Gerar prévia'); expect(f.getDemandPostRequests()).toBe(1)
  })
  it('edição: PUT completo com payload exato invalida a prévia', async () => {
    const f = await mountAppWithPreview(); await openEdit()
    set('Título', 'Anatomia revisada'); set('Descrição', 'Conteúdo atualizado')
    set('Tipo da demanda', '1'); set('Importância da demanda', '1')
    set('Prazo da demanda', '2026-11-15'); set('Esforço da demanda', '75'); set('Situação da demanda', '1')
    saveChanges(); await findText('Anatomia revisada')
    const put = findRequest(f, 'PUT'); expect(put[0]).toBe('/api/demandas-academicas/1')
    expect(JSON.parse(put[1].body)).toEqual({ titulo: 'Anatomia revisada', descricao: 'Conteúdo atualizado',
      tipo: 1, prazo: '2026-11-15', importancia: 1, esforcoEstimadoMinutos: 75, situacao: 1 })
    goPlanning(); noConfirm(); expect(f.getDemandPutRequests()).toBe(1)
  })
  it('PUT 400 preserva campos, sem reconciliação', async () => {
    const detail = 'Conclua ou resolva todas as tarefas antes de concluir a demanda.'
    const f = await mountApp({ updateResponse: { status: 400, data: { detail } } })
    await editTitleAndSave('Título preservado', '2'); await expectAlert(detail)
    expect(label('Título')).toHaveValue('Título preservado'); expect(label('Situação da demanda')).toHaveValue('2')
    noReconcile(); expect(f.getDemandPutRequests()).toBe(1)
  })
})
