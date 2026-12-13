import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { click, set, expectAlert, gate, clickDisabled, noConfirm, noReconcile, goPlanning, goDemands, consultDemands, expectPreview, expectNoPreview, expectBtnDisabled, expectBtnEnabled, findRequest, requestBody, findText, findRole, expectNoRole, expectNoText, expectText, label, clickFirstButton } from '../helpers/ui.js'
import { mountApp, mountAppWithPreview } from '../helpers/mountApp.js'

function newDemand(titulo, tipo = '1', importancia = '2') {
  click('Nova demanda'); set('Título', titulo); set('Tipo', tipo); set('Importância', importancia)
}
const saveDemand = () => click('Salvar demanda')
const saveChanges = () => click('Salvar alterações')
async function editTitleAndSave(titulo, situacao) {
  await openEdit(); set('Título', titulo)
  if (situacao) set('Situação da demanda', situacao)
  saveChanges()
}
async function openEdit() {
  goDemands(); await findText('Demanda gerenciada ativa')
  clickFirstButton(/^Editar demanda /)
}

describe('Demandas', () => {
  it('cadastro: 400 preserva prévia; payload atualiza e invalida', async () => {
    const f = await mountAppWithPreview(); const impl = f.getMockImplementation(); let posts = 0
    f.mockImplementation(async (url, opts) => {
      if (url === '/api/demandas-academicas' && opts?.method === 'POST' && ++posts === 1) {
        return { ok: false, status: 400, json: async () => ({ detail: 'O prazo informado é inválido.' }) }
      }
      return impl(url, opts)
    })
    click('Nova demanda')
    set('Título', '  Trabalho de Fisiologia  '); set('Descrição (opcional)', '  Preparar apresentação  ')
    set('Tipo', '1'); set('Importância', '2'); set('Prazo (opcional)', '2026-11-05')
    set('Esforço estimado em minutos (opcional)', '90'); saveDemand()
    await expectAlert('O prazo informado é inválido.')
    expect(label('Título')).toHaveValue('  Trabalho de Fisiologia  ')
    expectPreview(); noReconcile(); saveDemand()
    await findRole('heading', 'Trabalho de Fisiologia')
    expectNoPreview()
    expect(requestBody(f, 'POST', '/api/demandas-academicas')).toEqual({
      titulo: 'Trabalho de Fisiologia', descricao: 'Preparar apresentação', tipo: 1,
      prazo: '2026-11-05', importancia: 2, esforcoEstimadoMinutos: 90,
    })
    expect([f.getDemandListRequests(), f.getAllDemandRequests(), f.getAvailabilityRequests()]).toEqual([2, 2, 1])
  })

  it('POST pendente bloqueia; sync falho não vira incerto (MutationSyncError)', async () => {
    const [createGate, release] = gate()
    const f = await mountAppWithPreview({ createGate, allDemandReconcileFailures: 1 })
    newDemand('Trabalho de Fisiologia'); saveDemand()
    clickDisabled('Salvando...'); clickDisabled('Gerar prévia'); clickDisabled('Confirmar planejamento')
    expect([f.getDemandPostRequests(), f.getPreviewRequests(), f.getConfirmationPostRequests()]).toEqual([1, 1, 0])
    release(); await expectAlert(/A demanda foi criada, mas a lista não pôde ser atualizada/)
    expectNoText(/Não foi possível confirmar/); noConfirm()
    click('Atualizar lista de demandas'); await findText('Trabalho de Fisiologia')
    expectBtnEnabled('Gerar prévia'); expect(f.getDemandPostRequests()).toBe(1)
  })

  it('cadastro incerto (503): reconcilia sem repetir POST', async () => {
    const f = await mountAppWithPreview({
      createResponse: { status: 503, data: { detail: 'Falha temporária de rede' } },
      allDemandReconcileFailures: 1,
    }); newDemand('Trabalho incerto'); saveDemand()
    await expectAlert(/Não foi possível confirmar/); expectBtnDisabled('Salvar demanda')
    consultDemands(); await expectAlert(/Falha temporária na lista completa/)
    expectBtnDisabled('Salvar demanda'); expect(f.getDemandPostRequests()).toBe(1)
    consultDemands()
    await waitFor(() => expectNoRole('heading', 'Nova demanda acadêmica'))
    expectBtnEnabled('Gerar prévia'); noConfirm(); expect(f.getDemandPostRequests()).toBe(1)
  })

  it('edição: PUT completo invalida a prévia; filtros combinados', async () => {
    const f = await mountAppWithPreview(); await openEdit()
    set('Título', 'Anatomia revisada'); set('Descrição', 'Conteúdo atualizado')
    set('Tipo da demanda', '1'); set('Importância da demanda', '1')
    set('Prazo da demanda', '2026-11-15'); set('Esforço da demanda', '75'); set('Situação da demanda', '1')
    const allBefore = f.getAllDemandRequests(); saveChanges()
    await findText('Anatomia revisada')
    const put = findRequest(f, 'PUT')
    expect(put[0]).toBe('/api/demandas-academicas/1'); expect(JSON.parse(put[1].body)).toEqual({
      titulo: 'Anatomia revisada', descricao: 'Conteúdo atualizado', tipo: 1, prazo: '2026-11-15',
      importancia: 1, esforcoEstimadoMinutos: 75, situacao: 1,
    })
    await waitFor(() => expect(f.getAllDemandRequests()).toBe(allBefore + 1))
    goPlanning(); noConfirm(); expect(f.getDemandPutRequests()).toBe(1)
    goDemands(); await findText('Tarefa cancelada')
    set('Filtrar por situação', '3'); set('Filtrar por tipo', '4')
    set('Filtrar por importância', '0'); set('Filtrar por prazo máximo', '2026-12-01')
    expectText('Tarefa cancelada')
    expectNoText('Trabalho concluído')
    set('Filtrar por prazo máximo', '2026-11-30'); await findText('Nenhuma demanda encontrada')
  })

  it('PUT incerto (503) reconcilia sem repetir', async () => {
    const f = mountApp({ updateFailures: 1 }); await editTitleAndSave('Título mantido após erro')
    await expectAlert('Não foi possível confirmar se a demanda foi atualizada. Consulte a lista antes de decidir se tentará novamente.')
    expect(label('Título')).toHaveValue('Título mantido após erro')
    expectBtnDisabled('Salvar alterações'); consultDemands()
    await waitFor(() => expectNoRole('button', 'Salvar alterações'))
    expect(f.getDemandPutRequests()).toBe(1)
  })

  it.each([
    [400, 'Conclua ou resolva todas as tarefas antes de concluir a demanda.', '2'],
    [404, 'Demanda não encontrada.', null],
  ])('PUT HTTP %s preserva campos, sem reconciliação', async (status, detail, situacao) => {
    const f = mountApp({ updateResponse: { status, data: { detail } } })
    await editTitleAndSave('Título preservado', situacao); await expectAlert(detail)
    expect(label('Título')).toHaveValue('Título preservado')
    if (situacao) expect(label('Situação da demanda')).toHaveValue(situacao)
    noReconcile(); expect(f.getDemandPutRequests()).toBe(1)
  })

  it('erro de campo no cadastro é anunciado e associado ao campo', async () => {
    mountApp(); newDemand('A'); saveDemand()
    await waitFor(() => expect(screen.getAllByRole('status').some((el) => /pelo menos 2 caracteres/.test(el.textContent))).toBe(true))
    expect(label('Título')).toHaveAttribute('aria-invalid', 'true')
    expect(label('Título')).toHaveAttribute('aria-describedby', 'create-demand-title-error')
  })
})
