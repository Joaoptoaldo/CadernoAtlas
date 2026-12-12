import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react'
import { renderApp } from '../helpers/renderApp.jsx'
import { setupFetch, buildPreview, getCurrentMondayIso } from '../helpers/fetchMocks.js'
import { usePlanningWorkflow } from '../../../src/CadernoAtlas.Web/src/features/planning/usePlanningWorkflow'

const btn = (name) => screen.getByRole('button', { name })
const click = (name) => fireEvent.click(btn(name))
const alert = async (t) => expect(await screen.findByRole('alert')).toHaveTextContent(t)
const gate = () => { let release; const p = new Promise((r) => { release = r }); return [p, () => release()] }
async function preview() { click('Gerar prévia'); await screen.findByText('Revisar anatomia') }
const confirmPosts = (f) => f.mock.calls.filter(([u, o]) => u === '/api/planejamento-semanal/confirmar' && o?.method === 'POST').length

describe('Planejamento semanal', () => {
  it('skip-link, main focável e aria-controls do formulário', () => {
    setupFetch(); renderApp(); expect(screen.getByRole('link', { name: 'Pular para o conteúdo' })).toHaveAttribute('href', '#planejamento')
    expect(screen.getByRole('main')).toHaveAttribute('tabindex', '-1'); const toggle = btn('Nova demanda')
    expect(toggle).not.toHaveAttribute('aria-controls'); fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-controls', 'create-demand-form')
  })


  it.each([
    ['demandas', { demandFailures: 1 }, 'Falha temporária', '09:00–11:00', 'Prova de Anatomia', [2, 1]],
    ['disponibilidades', { availabilityFailures: 1 }, 'Falha temporária ao carregar horários', 'Prova de Anatomia', '09:00–11:00', [1, 2]],
  ])('falha inicial de %s: retry recarrega só essa lista (contadores cruzados)', async (_n, opts, erro, jaCarregado, recuperado, contadores) => {
    const f = setupFetch(opts); renderApp()
    expect(await screen.findByText(erro)).toBeInTheDocument()
    expect(await screen.findByText(jaCarregado)).toBeInTheDocument()
    expect([f.getDemandListRequests(), f.getAvailabilityRequests()]).toEqual([1, 1])
    click('Tentar novamente'); expect(await screen.findByText(recuperado)).toBeInTheDocument()
    expect([f.getDemandListRequests(), f.getAvailabilityRequests()]).toEqual(contadores)
  })

  it('semana atual já selecionada não recarrega nem limpa a prévia', async () => {
    const f = setupFetch(); renderApp(); await preview(); const before = f.getAvailabilityRequests(); click('Semana atual')
    expect(screen.getByText('Revisar anatomia')).toBeInTheDocument(); expect(f.getAvailabilityRequests()).toBe(before)
    click('Próxima semana'); await waitFor(() => expect(f.getAvailabilityRequests()).toBe(before + 1))
  })

  it('prévia mostra alocadas/não alocadas sem salvar e confirma com o payload da proposta', async () => {
    const f = setupFetch({ studySessions: [] }); renderApp(); await preview()
    expect(screen.getByText('Preparar seminário')).toBeInTheDocument()
    expect(screen.getByText('Sem disponibilidade na semana')).toBeInTheDocument()
    expect(f.getConfirmationPostRequests()).toBe(0); click('Confirmar planejamento')
    expect(await screen.findByText('Planejamento confirmado')).toBeInTheDocument()
    const { inicioSemana, agora, propostaId, alocacoes } = buildPreview(getCurrentMondayIso())
    const call = f.mock.calls.find(([u, o]) => u === '/api/planejamento-semanal/confirmar' && o?.method === 'POST')
    expect(JSON.parse(call[1].body)).toEqual({ inicioSemana, agora, propostaId, alocacoes })
    // Sessões criadas vêm da resposta da confirmação, sem POST extra do frontend.
    expect(f.getStudySessionPostRequests()).toBe(0); click('Sessões de estudo')
    await waitFor(() => expect(f.getStudySessionListRequests()).toBeGreaterThan(1))
  })

  it('nenhuma sessão alocada impede a confirmação', async () => {
    const f = setupFetch({ previewOverrides: { alocacoes: [] } }); renderApp(); click('Gerar prévia')
    expect(await screen.findByText('Nenhuma sessão sugerida')).toBeInTheDocument()
    const confirm = btn('Confirmar planejamento'); expect(confirm).toBeDisabled()
    confirm.disabled = false; fireEvent.click(confirm); expect(f.getConfirmationPostRequests()).toBe(0)
  })

  it.each([
    ['falha de rede', null],
    ['HTTP 500', { status: 500, data: { detail: 'Falha temporária.' } }],
    ['HTTP 408', { status: 408, data: { detail: 'Falha temporária.' } }],
    ['HTTP 429', { status: 429, data: { detail: 'Falha temporária.' } }],
  ])('exige nova prévia quando a confirmação falha (%s), sem reenviar a mesma', async (_n, postResponse) => {
    const f = setupFetch(postResponse ? { postResponse } : {}); if (!postResponse) {
      const impl = f.getMockImplementation(); f.mockImplementation(async (url, opts) => {
        if (url === '/api/planejamento-semanal/confirmar') throw new TypeError('Failed to fetch'); return impl(url, opts)
      })
    }; renderApp(); await preview(); click('Confirmar planejamento')
    await alert('Não foi possível verificar se o planejamento foi salvo')
    expect(screen.queryByRole('button', { name: 'Confirmar planejamento' })).not.toBeInTheDocument()
    click('Tentar novamente'); expect(await screen.findByText('Revisar anatomia')).toBeInTheDocument()
    expect(f.getPreviewRequests()).toBe(2); expect(confirmPosts(f)).toBe(1)
  })

  it.each([
    [409, 'A proposta não pode mais ser confirmada.', 'Prévia desatualizada'],
    [400, 'A proposta enviada é inválida.', 'A proposta enviada é inválida.'],
  ])('confirmação HTTP %s: alerta próprio e sem reenvio da mesma prévia', async (status, detail, alerta) => {
    const f = setupFetch({ postResponse: { status, data: { detail } } }); renderApp()
    await preview(); click('Confirmar planejamento'); await alert(alerta)
    if (status === 409) {
      expect(screen.getByRole('alert')).toHaveTextContent('O planejamento não foi salvo. Nenhuma sessão desta proposta foi criada.')
      expect(screen.queryByRole('button', { name: 'Confirmar planejamento' })).not.toBeInTheDocument()
      expect(btn('Tentar novamente')).toBeInTheDocument()
    } else {
      expect(btn('Confirmar planejamento')).toBeDisabled()
      expect(screen.queryByRole('button', { name: 'Tentar novamente' })).not.toBeInTheDocument()
    }; expect(f.getConfirmationPostRequests()).toBe(1)
  })

  it('impede confirmação duplicada enquanto a requisição está pendente', async () => {
    const [confirmationGate, release] = gate(); const f = setupFetch({ confirmationGate }); renderApp()
    await preview(); click('Confirmar planejamento')
    const pending = await screen.findByRole('button', { name: 'Confirmando…' }); expect(pending).toBeDisabled()
    pending.disabled = false; fireEvent.click(pending); expect(f.getConfirmationPostRequests()).toBe(1)
    release(); expect(await screen.findByText('Planejamento confirmado')).toBeInTheDocument()
    expect(f.getConfirmationPostRequests()).toBe(1)
  })

  it('disponibilidade incerta bloqueia confirmar prévia já gerada (hook)', async () => {
    const f = setupFetch(); const locks = { setDataMutationInProgress: (v) => { locks.dataMutationInProgressRef.current = v } }
    for (const k of ['confirmation', 'demandUpdate', 'demandCreation', 'availabilityCreation', 'taskMutation', 'studySessionMutation', 'dataMutation']) {
      locks[`${k}InProgressRef`] = { current: false }
    }; const { result, rerender } = renderHook(
      ({ unknown }) => usePlanningWorkflow({
        mondayIso: getCurrentMondayIso(), concurrencyLocks: locks, availabilityOutcomeUnknown: unknown,
        onRefreshAllDataOnly: vi.fn(), onRefreshStudySessions: vi.fn().mockResolvedValue(undefined),
        getErrorMessage: (e, fb) => (e instanceof Error ? e.message : fb), hasUncertainTransitions: () => false,
      }),
      { initialProps: { unknown: false } },
    ); await act(async () => { await result.current.generatePreview() })
    expect(result.current.previewState.status).toBe('success'); rerender({ unknown: true })
    await act(async () => { await result.current.confirmPreview() }); expect(f.getConfirmationPostRequests()).toBe(0)
    expect(result.current.confirmState.status).toBe('idle'); expect(locks.dataMutationInProgressRef.current).toBe(false)
  })
})
