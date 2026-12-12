import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderApp } from '../helpers/renderApp.jsx'
import { setupFetch } from '../helpers/fetchMocks.js'

const btn = (name) => screen.getByRole('button', { name })
const click = (name) => fireEvent.click(btn(name))
const set = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const alert = async (t) => expect(await screen.findByRole('alert')).toHaveTextContent(t)
const gate = () => { let release; const p = new Promise((r) => { release = r }); return [p, () => release()] }
async function preview() { click('Gerar prévia'); await screen.findByText('Revisar anatomia') }
function newDemand(titulo, tipo = '1', importancia = '2') {
  click('Nova demanda'); set('Título', titulo); set('Tipo', tipo); set('Importância', importancia)
}
async function openEdit() {
  click('Demandas acadêmicas'); await screen.findByText('Demanda gerenciada ativa')
  fireEvent.click(screen.getAllByRole('button', { name: 'Editar demanda' })[0])
}

describe('Demandas: cadastro', () => {
  it('envia payload normalizado, atualiza listas e invalida a prévia', async () => {
    const f = setupFetch(); renderApp(); await preview()
    const allBefore = f.getAllDemandRequests(); click('Nova demanda')
    expect(screen.getByRole('heading', { name: 'Nova demanda acadêmica' })).toBeInTheDocument()
    set('Título', '  Trabalho de Fisiologia  '); set('Descrição (opcional)', '  Preparar apresentação  ')
    set('Tipo', '1'); set('Importância', '2'); set('Prazo (opcional)', '2026-11-05'); set('Esforço estimado em minutos (opcional)', '90')
    click('Salvar demanda'); expect(await screen.findByRole('heading', { name: 'Trabalho de Fisiologia' })).toBeInTheDocument()
    expect(screen.queryByText('Revisar anatomia')).not.toBeInTheDocument()
    const post = f.mock.calls.find(([u, o]) => u === '/api/demandas-academicas' && o?.method === 'POST')
    expect(JSON.parse(post[1].body)).toEqual({
      titulo: 'Trabalho de Fisiologia', descricao: 'Preparar apresentação', tipo: 1,
      prazo: '2026-11-05', importancia: 2, esforcoEstimadoMinutos: 90,
    }); expect(f.getDemandListRequests()).toBe(2)
    expect(f.getAllDemandRequests()).toBeGreaterThan(allBefore); expect(f.getAvailabilityRequests()).toBe(1)
  })

  it('confirmada com falha de sincronização atualiza sem repetir o POST (MutationSyncError)', async () => {
    const f = setupFetch({ allDemandReconcileFailures: 1 }); renderApp(); newDemand('Trabalho de Fisiologia'); click('Salvar demanda')
    await alert(/A demanda foi criada, mas a lista não pôde ser atualizada/)
    expect(f.getDemandPostRequests()).toBe(1); click('Atualizar lista de demandas')
    expect(await screen.findByText('Trabalho de Fisiologia')).toBeInTheDocument(); expect(f.getDemandPostRequests()).toBe(1)
  })

  it('POST pendente bloqueia prévia/confirmação e duplicidade; libera após concluir', async () => {
    const [createGate, release] = gate(); const f = setupFetch({ createGate }); renderApp()
    await preview(); newDemand('Trabalho de Fisiologia'); click('Salvar demanda')
    const saving = btn('Salvando...'); expect(saving).toBeDisabled(); fireEvent.click(saving)
    for (const name of ['Gerar prévia', 'Confirmar planejamento']) {
      const b = btn(name); expect(b).toBeDisabled(); b.disabled = false; fireEvent.click(b)
    }; expect([f.getDemandPostRequests(), f.getPreviewRequests(), f.getConfirmationPostRequests()]).toEqual([1, 1, 0])
    release(); expect(await screen.findByRole('heading', { name: 'Trabalho de Fisiologia' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirmar planejamento' })).not.toBeInTheDocument()
    expect(btn('Gerar prévia')).toBeEnabled(); expect(f.getDemandPostRequests()).toBe(1)
  })

  it('HTTP 400 preserva campos e prévia, sem pedir reconciliação', async () => {
    const f = setupFetch({ createResponse: { status: 400, data: { detail: 'O prazo informado é inválido.' } } })
    renderApp(); await preview(); newDemand('Prova de Bioquímica', '0', '1'); set('Prazo (opcional)', '2026-10-01'); click('Salvar demanda')
    await alert('O prazo informado é inválido.')
    expect(screen.getByLabelText('Título')).toHaveValue('Prova de Bioquímica')
    expect(screen.getByLabelText('Prazo (opcional)')).toHaveValue('2026-10-01')
    expect(screen.getByText('Revisar anatomia')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Consultar demandas antes de tentar novamente' })).not.toBeInTheDocument()
    expect(f.getDemandPostRequests()).toBe(1)
  })

  it.each([503, 408, 429])('incerto HTTP %s exige consulta; consulta que falha mantém o bloqueio sem repetir POST', async (status) => {
    const f = setupFetch({
      createResponse: { status, data: { detail: 'Falha temporária de rede' } },
      allDemandReconcileFailures: 1,
    }); renderApp(); newDemand('Trabalho incerto'); click('Salvar demanda')
    await alert(/Não foi possível confirmar/); expect(btn('Salvar demanda')).toBeDisabled()
    click('Consultar demandas antes de tentar novamente')
    await alert(/Falha temporária na lista completa/)
    expect(btn('Salvar demanda')).toBeDisabled(); expect(f.getDemandPostRequests()).toBe(1)
  })

  it('transporte incerto + reconciliação bem-sucedida fecha o formulário e libera o fluxo sem repetir POST', async () => {
    const f = setupFetch(); let posts = 0; const impl = f.getMockImplementation()
    f.mockImplementation(async (url, opts) => {
      if (url === '/api/demandas-academicas' && opts?.method === 'POST') { posts += 1; throw new TypeError('Failed to fetch') }
      return impl(url, opts)
    }); renderApp(); await preview(); newDemand('Trabalho incerto'); click('Salvar demanda')
    await alert(/Não foi possível confirmar/); expect(btn('Salvar demanda')).toBeDisabled()
    expect(screen.getByRole('heading', { name: 'Nova demanda acadêmica' })).toBeInTheDocument()
    click('Consultar demandas antes de tentar novamente')
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Nova demanda acadêmica' })).not.toBeInTheDocument())
    expect(btn('Gerar prévia')).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Confirmar planejamento' })).not.toBeInTheDocument()
    expect(posts).toBe(1)
  })
})

describe('Demandas: edição', () => {
  it('PUT completo recarrega listas e invalida a prévia', async () => {
    const f = setupFetch(); renderApp(); await preview(); await openEdit()
    set('Título', 'Anatomia revisada'); set('Descrição', 'Conteúdo atualizado')
    set('Tipo da demanda', '1'); set('Importância da demanda', '1')
    set('Prazo da demanda', '2026-11-15'); set('Esforço da demanda', '75'); set('Situação da demanda', '1')
    const allBefore = f.getAllDemandRequests(); click('Salvar alterações')
    expect(await screen.findByText('Anatomia revisada')).toBeInTheDocument(); const put = f.mock.calls.find(([, o]) => o?.method === 'PUT')
    expect(put[0]).toBe('/api/demandas-academicas/1'); expect(JSON.parse(put[1].body)).toEqual({
      titulo: 'Anatomia revisada', descricao: 'Conteúdo atualizado', tipo: 1, prazo: '2026-11-15',
      importancia: 1, esforcoEstimadoMinutos: 75, situacao: 1,
    }); expect(f.getDemandPutRequests()).toBe(1)
    await waitFor(() => expect(f.getAllDemandRequests()).toBe(allBefore + 1)); click('Planejamento semanal')
    expect(screen.queryByRole('button', { name: 'Confirmar planejamento' })).not.toBeInTheDocument()
  })

  it('PUT pendente bloqueia planejamento e cadastros concorrentes; libera após concluir', async () => {
    const [updateGate, release] = gate(); const f = setupFetch({ updateGate }); renderApp()
    await preview(); newDemand('Cadastro durante PUT', '1', '1')
    await openEdit()
    fireEvent.change(within(btn('Salvar alterações').closest('form')).getByLabelText('Título'), { target: { value: 'Anatomia atualizada' } })
    click('Salvar alterações'); expect(btn('Salvando…')).toBeDisabled()
    const counts = [f.getDemandListRequests(), f.getAllDemandRequests(), f.getAvailabilityRequests(), f.getPreviewRequests()]
    click('Planejamento semanal'); for (const name of ['Atualizar dados', 'Gerar prévia', 'Confirmar planejamento']) {
      const b = btn(name); expect(b).toBeDisabled(); b.disabled = false; fireEvent.click(b)
    }; fireEvent.submit(document.getElementById('create-demand-form'))
    expect([f.getDemandListRequests(), f.getAllDemandRequests(), f.getAvailabilityRequests(), f.getPreviewRequests()]).toEqual(counts)
    expect([f.getDemandPutRequests(), f.getDemandPostRequests(), f.getConfirmationPostRequests()]).toEqual([1, 0, 0])
    release(); click('Demandas acadêmicas')
    expect(await screen.findByText('Anatomia atualizada')).toBeInTheDocument(); click('Planejamento semanal')
    expect(screen.queryByRole('button', { name: 'Confirmar planejamento' })).not.toBeInTheDocument()
    expect(btn('Gerar prévia')).toBeEnabled(); expect(f.getDemandPutRequests()).toBe(1)
  })

  it.each([
    [503, { updateFailures: 1 }],
    [408, { updateResponse: { status: 408, data: { detail: 'Falha temporária.' } } }],
    [429, { updateResponse: { status: 429, data: { detail: 'Falha temporária.' } } }],
  ])('PUT incerto HTTP %s exige consulta, fecha ao reconciliar e não repete o PUT', async (_status, opts) => {
    const f = setupFetch(opts); renderApp()
    await openEdit(); set('Título', 'Título mantido após erro'); click('Salvar alterações')
    await alert(
      'Não foi possível confirmar se a demanda foi atualizada. Consulte a lista antes de decidir se tentará novamente.')
    expect(screen.getByLabelText('Título')).toHaveValue('Título mantido após erro'); expect(btn('Salvar alterações')).toBeDisabled()
    click('Consultar demandas antes de tentar novamente')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Salvar alterações' })).not.toBeInTheDocument())
    expect(screen.getByText('Demanda gerenciada ativa')).toBeInTheDocument()
    expect(f.getDemandPutRequests()).toBe(1)
  })

  it.each([
    [400, 'Conclua ou resolva todas as tarefas antes de concluir a demanda.', '2'],
    [404, 'Demanda não encontrada.', null],
  ])('PUT HTTP %s preserva campos sem pedir reconciliação', async (status, detail, situacao) => {
    const f = setupFetch({ updateResponse: { status, data: { detail } } }); renderApp()
    await openEdit(); set('Título', 'Título preservado'); if (situacao) set('Situação da demanda', situacao)
    click('Salvar alterações'); await alert(detail)
    expect(screen.getByLabelText('Título')).toHaveValue('Título preservado')
    if (situacao) expect(screen.getByLabelText('Situação da demanda')).toHaveValue(situacao)
    expect(screen.queryByRole('button', { name: 'Consultar demandas antes de tentar novamente' })).not.toBeInTheDocument()
    expect(f.getDemandPutRequests()).toBe(1)
  })
})

describe('Demandas: listagem e filtros', () => {
  it('lista todas as situações e filtra isolado (tipo/importância) e combinado (situação/tipo/importância/prazo)', async () => {
    setupFetch(); renderApp(); click('Demandas acadêmicas')
    for (const t of ['Demanda gerenciada ativa', 'Trabalho concluído', 'Tarefa cancelada']) {
      expect(await screen.findByText(t)).toBeInTheDocument()
    }; expect(screen.queryByRole('button', { name: /Excluir/ })).not.toBeInTheDocument()
    set('Filtrar por tipo', '1')
    expect(screen.getByText('Trabalho concluído')).toBeInTheDocument()
    expect(screen.queryByText('Demanda gerenciada ativa')).not.toBeInTheDocument()
    expect(screen.queryByText('Tarefa cancelada')).not.toBeInTheDocument(); set('Filtrar por tipo', '')
    set('Filtrar por importância', '0')
    expect(screen.getByText('Tarefa cancelada')).toBeInTheDocument()
    expect(screen.queryByText('Demanda gerenciada ativa')).not.toBeInTheDocument()
    expect(screen.queryByText('Trabalho concluído')).not.toBeInTheDocument(); set('Filtrar por importância', '')
    set('Filtrar por situação', '3'); set('Filtrar por tipo', '4')
    set('Filtrar por importância', '0'); set('Filtrar por prazo máximo', '2026-12-01')
    expect(screen.getByText('Tarefa cancelada')).toBeInTheDocument()
    expect(screen.queryByText('Demanda gerenciada ativa')).not.toBeInTheDocument(); set('Filtrar por prazo máximo', '2026-11-30')
    expect(await screen.findByText('Nenhuma demanda encontrada')).toBeInTheDocument()
  })



})
