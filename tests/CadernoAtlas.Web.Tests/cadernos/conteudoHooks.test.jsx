import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAnotacaoDetalhe } from '../../../src/CadernoAtlas.Web/src/features/study-notebooks/useAnotacaoDetalhe'
import { useAnotacoesSecao } from '../../../src/CadernoAtlas.Web/src/features/study-notebooks/useAnotacoesSecao'
import { useSecoesCaderno } from '../../../src/CadernoAtlas.Web/src/features/study-notebooks/useSecoesCaderno'
import { useSecaoCadernoMutations } from '../../../src/CadernoAtlas.Web/src/features/study-notebooks/useSecaoCadernoMutations'
import { isDotNetWhitespaceOnly, trimDotNetWhitespace, useAnotacaoCadernoMutations } from '../../../src/CadernoAtlas.Web/src/features/study-notebooks/useAnotacaoCadernoMutations'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { gate } from '../helpers/ui.js'

afterEach(() => { cleanup(); vi.clearAllMocks() })

const secao = { id: 10, cadernoId: 1, titulo: 'Álgebra', criadoEm: '2026-12-01T10:00:00Z',
  atualizadoEm: '2026-12-01T10:00:00Z', quantidadeAnotacoes: 2 }
const resumo = { id: 100, cadernoId: 1, secaoCadernoId: 10, titulo: 'Funções',
  criadoEm: '2026-12-01T10:00:00Z', atualizadoEm: '2026-12-02T10:00:00Z' }

describe('hooks de consulta do conteúdo dos cadernos', () => {
  it('consulta seções do caderno e repete manualmente após erro', async () => {
    const apiGet = vi.fn()
      .mockRejectedValueOnce(new Error('Falha temporária.'))
      .mockResolvedValueOnce([secao])
    const { result } = renderHook(() =>
      useSecoesCaderno({ active: true, cadernoId: 1, apiGet }))
    await waitFor(() => expect(result.current.state.status).toBe('error'))
    expect(result.current.state.error).toBe('Falha temporária.')
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.state.status).toBe('success'))
    expect(result.current.state.data).toEqual([secao])
    expect(apiGet).toHaveBeenLastCalledWith('/api/cadernos/1/secoes', expect.any(AbortSignal))
  })

  it('trocar de caderno isola os dados e cancela a requisição antiga', async () => {
    const [pending, release] = gate()
    const signals = []
    const apiGet = vi.fn((path, signal) => {
      signals.push(signal)
      if (path === '/api/cadernos/1/secoes') return pending.then(() => [secao])
      return Promise.resolve([{ ...secao, id: 20, cadernoId: 2, titulo: 'Outra' }])
    })
    const { result, rerender } = renderHook(
      ({ cadernoId }) => useSecoesCaderno({ active: true, cadernoId, apiGet }),
      { initialProps: { cadernoId: 1 } })
    rerender({ cadernoId: 2 })
    expect(result.current.state).toEqual({ status: 'loading', data: null, error: null })
    expect(signals[0].aborted).toBe(true)
    await waitFor(() => expect(result.current.state.status).toBe('success'))
    expect(result.current.state.data[0].titulo).toBe('Outra')
    await act(async () => { release() })
    expect(result.current.state.data[0].titulo).toBe('Outra')
  })

  it('consulta resumos sem conteúdo e detalhe sob demanda com a hierarquia completa', async () => {
    const apiGet = vi.fn(async (path) => path.endsWith('/anotacoes')
      ? [resumo]
      : { ...resumo, conteudoMarkdown: '# Funções\n\nTexto' })
    const lista = renderHook(() =>
      useAnotacoesSecao({ active: true, cadernoId: 1, secaoId: 10, apiGet }))
    await waitFor(() => expect(lista.result.current.state.status).toBe('success'))
    expect(lista.result.current.state.data[0]).not.toHaveProperty('conteudoMarkdown')
    expect(apiGet).toHaveBeenCalledWith('/api/cadernos/1/secoes/10/anotacoes', expect.any(AbortSignal))

    const detalhe = renderHook(() =>
      useAnotacaoDetalhe({ active: true, cadernoId: 1, secaoId: 10, anotacaoId: 100, apiGet }))
    await waitFor(() => expect(detalhe.result.current.state.status).toBe('success'))
    expect(detalhe.result.current.state.data.conteudoMarkdown).toContain('# Funções')
    expect(apiGet).toHaveBeenLastCalledWith(
      '/api/cadernos/1/secoes/10/anotacoes/100', expect.any(AbortSignal))
  })

  it('refresh no mesmo contexto preserva dados no loading e no erro (I1)', async () => {
    let rejectRefresh
    const apiGet = vi.fn()
      .mockResolvedValueOnce([secao])
      .mockImplementationOnce(() => new Promise((_, reject) => { rejectRefresh = reject }))
    const { result } = renderHook(() =>
      useSecoesCaderno({ active: true, cadernoId: 1, apiGet }))
    await waitFor(() => expect(result.current.state.status).toBe('success'))
    act(() => result.current.retry())
    // Lista continua visível durante a atualização, sem apagar para loading vazio.
    expect(result.current.state).toEqual({ status: 'loading', data: [secao], error: null })
    await act(async () => { rejectRefresh(new Error('Falha no refresh.')) })
    expect(result.current.state.status).toBe('error')
    expect(result.current.state.data).toEqual([secao])
    expect(result.current.state.error).toBe('Falha no refresh.')
  })

  it('anotações e detalhe preservam dados no refresh do mesmo contexto (I1)', async () => {
    const detalheData = { ...resumo, conteudoMarkdown: '# Funções' }
    const apiGet = vi.fn(async (path) => path.endsWith('/anotacoes') ? [resumo] : detalheData)
    const lista = renderHook(() =>
      useAnotacoesSecao({ active: true, cadernoId: 1, secaoId: 10, apiGet }))
    await waitFor(() => expect(lista.result.current.state.status).toBe('success'))
    act(() => lista.result.current.retry())
    expect(lista.result.current.state).toEqual({ status: 'loading', data: [resumo], error: null })
    await waitFor(() => expect(lista.result.current.state.status).toBe('success'))

    const detalhe = renderHook(() =>
      useAnotacaoDetalhe({ active: true, cadernoId: 1, secaoId: 10, anotacaoId: 100, apiGet }))
    await waitFor(() => expect(detalhe.result.current.state.status).toBe('success'))
    act(() => detalhe.result.current.retry())
    expect(detalhe.result.current.state).toEqual({ status: 'loading', data: detalheData, error: null })
    await waitFor(() => expect(detalhe.result.current.state.status).toBe('success'))
  })

  it('aceite de correspondência com 404 de caderno encerra o acompanhamento (I5)', async () => {
    const notFound = new Error('Não encontrado.'); notFound.status = 404
    const candidate = { ...secao, id: 12, titulo: 'Nova' }
    const apiGet = vi.fn()
      .mockResolvedValueOnce([]) // linha de base
      .mockResolvedValueOnce([candidate]) // reconciliação encontra candidato
      .mockRejectedValueOnce(notFound) // aceite: caderno sumiu
    const apiPost = vi.fn(async () => { throw new TypeError('Failed to fetch') })
    const { result } = renderHook(() =>
      useSecaoCadernoMutations({ cadernoId: 1, apiGet, apiPost }))
    await act(async () => {
      await result.current.createSecao({ titulo: 'Nova' }).catch(() => {})
    })
    expect(result.current.state.status).toBe('uncertain')
    await act(async () => { await result.current.reconcile() })
    expect(result.current.state.possibleMatch?.id).toBe(12)
    let accepted
    await act(async () => { accepted = await result.current.acceptPossibleMatch() })
    expect(accepted).toEqual({ resolved: true, deletedSecaoId: null })
    expect(result.current.state).toEqual({
      status: 'not-found',
      message: 'O caderno de estudo não foi encontrado. Volte à lista de cadernos e atualize.',
    })
  })

  it('sem seção ou anotação selecionada não consulta; 404 vira erro contextualizado', async () => {
    const apiGet = vi.fn(async () => {
      const error = new Error('Seção não encontrada.')
      error.status = 404
      throw error
    })
    const semSelecao = renderHook(() =>
      useAnotacoesSecao({ active: true, cadernoId: 1, secaoId: null, apiGet }))
    expect(semSelecao.result.current.state.status).toBe('loading')
    expect(apiGet).not.toHaveBeenCalled()

    const { result } = renderHook(() =>
      useAnotacoesSecao({ active: true, cadernoId: 1, secaoId: 999, apiGet }))
    await waitFor(() => expect(result.current.state.status).toBe('error'))
    expect(result.current.state.error).toBe('Seção não encontrada.')
  })

  it('exclusão incerta expõe o ID excluído; falha de consulta preserva a pendência', async () => {
    const geo = { ...secao, id: 11, titulo: 'Geometria', quantidadeAnotacoes: 0 }
    const notFound = new Error('Não encontrada.'); notFound.status = 404
    const unavailable = new Error('Consulta indisponível.'); unavailable.status = 503

    // Manter com consulta individual 404 confirma a exclusão da seção 11;
    // antes, uma falha de consulta na reconciliação preserva a pendência.
    let individualGets = 0
    const apiGetManter = vi.fn(async (path) => {
      if (path === '/api/cadernos/1/secoes') return [secao]
      individualGets += 1
      if (individualGets === 1) throw unavailable
      if (individualGets === 2) return geo
      throw notFound
    })
    const apiDeleteManter = vi.fn(async () => { throw new TypeError('Failed to fetch') })
    const manter = renderHook(() =>
      useSecaoCadernoMutations({ cadernoId: 1, apiGet: apiGetManter, apiDelete: apiDeleteManter }))
    await act(async () => {
      await manter.result.current.deleteSecao(geo).catch(() => {})
    })
    expect(manter.result.current.state.status).toBe('uncertain')
    await act(async () => {
      await manter.result.current.reconcile().catch(() => {})
    })
    expect(manter.result.current.state.status).toBe('uncertain')
    expect(manter.result.current.state.reconciliationError).toBe('Consulta indisponível.')
    let outcome
    await act(async () => { outcome = await manter.result.current.reconcile() })
    expect(outcome).toEqual({ resolved: false, deletedSecaoId: null })
    await act(async () => {
      outcome = await manter.result.current.keepAfterUncertainDelete()
    })
    expect(outcome).toEqual({ resolved: true, deletedSecaoId: 11 })
    expect(manter.result.current.state.status).toBe('deleted')

    // Excluir novamente também expõe o ID efetivamente excluído.
    const apiGetExcluir = vi.fn(async (path) =>
      path === '/api/cadernos/1/secoes' ? [secao] : geo)
    const apiDeleteExcluir = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(undefined)
    const excluir = renderHook(() =>
      useSecaoCadernoMutations({ cadernoId: 1, apiGet: apiGetExcluir, apiDelete: apiDeleteExcluir }))
    await act(async () => {
      await excluir.result.current.deleteSecao(geo).catch(() => {})
    })
    await act(async () => { await excluir.result.current.reconcile() })
    await act(async () => {
      outcome = await excluir.result.current.deleteAgainAfterUncertain()
    })
    expect(outcome).toEqual({ resolved: true, deletedSecaoId: 11 })
    expect(apiDeleteExcluir).toHaveBeenCalledTimes(2)
  })
})

describe('mutações de anotações (Entrega 3)', () => {
  const completa = { ...resumo, conteudoMarkdown: '# Funções\n\nTexto' }
  const request = { titulo: 'Funções', conteudoMarkdown: '# Novo\n\n  espaços  ' }

  it('edição incerta reconhece payload já aplicado sem repetir o PUT', async () => {
    const apiGet = vi.fn(async (path) => path.endsWith('/anotacoes')
      ? [resumo] : { ...completa, ...request })
    const apiPut = vi.fn(async () => { throw new HttpError('Erro.', 503) })
    const { result } = renderHook(() =>
      useAnotacaoCadernoMutations({ cadernoId: 1, apiGet, apiPut }))
    await act(async () => {
      await expect(result.current.updateAnotacao(10, 100, request)).rejects.toThrow()
    })
    expect(result.current.state.status).toBe('uncertain')
    let outcome
    await act(async () => { outcome = await result.current.reconcile() })
    expect(outcome).toEqual({ resolved: true, anotacaoId: 100, deletedAnotacaoId: null, unavailableAnotacaoId: null })
    expect(result.current.state.message).toMatch(/já são os enviados/)
    expect(apiPut).toHaveBeenCalledTimes(1)
  })

  it('edição incerta divergente reaplica só após nova consulta', async () => {
    const apiGet = vi.fn(async (path) => path.endsWith('/anotacoes')
      ? [resumo] : completa)
    const apiPut = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ ...completa, ...request })
    const { result } = renderHook(() =>
      useAnotacaoCadernoMutations({ cadernoId: 1, apiGet, apiPut }))
    await act(async () => {
      await expect(result.current.updateAnotacao(10, 100, request)).rejects.toThrow()
    })
    await act(async () => { await result.current.reconcile() })
    expect(result.current.state.current.conteudoMarkdown).toBe(completa.conteudoMarkdown)
    let outcome
    await act(async () => { outcome = await result.current.reapplyAfterUncertainEdit() })
    expect(outcome.anotacaoId).toBe(100)
    expect(apiPut).toHaveBeenCalledTimes(2)
    // Consulta individual antes da decisão: reconcile + decisão.
    expect(apiGet.mock.calls.filter(([path]) => path.endsWith('/100'))).toHaveLength(2)
  })

  it('falha só da lista após criação confirmada vira sync-failed sem repetir o POST', async () => {
    const criada = { ...completa, id: 101, titulo: 'Limites' }
    const apiGet = vi.fn()
      .mockResolvedValueOnce([resumo])
      .mockRejectedValueOnce(new Error('Lista indisponível.'))
    const apiPost = vi.fn(async () => criada)
    const { result } = renderHook(() =>
      useAnotacaoCadernoMutations({ cadernoId: 1, apiGet, apiPost }))
    let outcome
    await act(async () => {
      outcome = await result.current.createAnotacao(10,
        { titulo: 'Limites', conteudoMarkdown: '# Limites' })
    })
    expect(outcome).toEqual({ resolved: true, anotacaoId: 101, deletedAnotacaoId: null, unavailableAnotacaoId: null })
    expect(result.current.state.status).toBe('sync-failed')
    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('manter após exclusão incerta com consulta 404 confirma a exclusão', async () => {
    let gets = 0
    const apiGet = vi.fn(async (path) => {
      if (path.endsWith('/anotacoes')) return []
      gets += 1
      if (gets === 1) return completa
      throw new HttpError('Não encontrada.', 404)
    })
    const apiDelete = vi.fn(async () => { throw new TypeError('Failed to fetch') })
    const { result } = renderHook(() =>
      useAnotacaoCadernoMutations({ cadernoId: 1, apiGet, apiDelete }))
    await act(async () => {
      await expect(result.current.deleteAnotacao(10, resumo)).rejects.toThrow()
    })
    await act(async () => { await result.current.reconcile() })
    let outcome
    await act(async () => { outcome = await result.current.keepAfterUncertainDelete() })
    expect(outcome).toEqual({ resolved: true, anotacaoId: null, deletedAnotacaoId: 100, unavailableAnotacaoId: null })
    expect(apiDelete).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['edição normal com 404', 'normal'],
    ['reconciliação de edição incerta com consulta 404', 'reconcile'],
    ['decisão de manter com nova consulta 404', 'keep-current'],
  ])('%s expõe unavailableAnotacaoId sem afirmar exclusão', async (_nome, caminho) => {
    let individualGets = 0
    const apiGet = vi.fn(async (path) => {
      if (path.endsWith('/anotacoes')) return [resumo]
      individualGets += 1
      // Na decisão, a reconciliação ainda encontra a anotação
      // divergente; a nova consulta da decisão retorna 404.
      if (caminho === 'keep-current' && individualGets === 1) return completa
      throw new HttpError('Não encontrada.', 404)
    })
    const apiPut = vi.fn(async () => {
      if (caminho === 'normal') throw new HttpError('Não encontrada.', 404)
      throw new TypeError('Failed to fetch')
    })
    const { result } = renderHook(() =>
      useAnotacaoCadernoMutations({ cadernoId: 1, apiGet, apiPut }))
    let outcome
    if (caminho === 'normal') {
      await act(async () => {
        outcome = await result.current.updateAnotacao(10, 100, request)
      })
    } else {
      await act(async () => {
        await expect(result.current.updateAnotacao(10, 100, request)).rejects.toThrow()
      })
      await act(async () => { outcome = await result.current.reconcile() })
      if (caminho === 'keep-current') {
        expect(outcome.resolved).toBe(false)
        await act(async () => {
          outcome = await result.current.keepCurrentAfterUncertainEdit()
        })
      }
    }
    // ID afetado explícito e distinto de exclusão confirmada: o
    // workspace limpa só a seleção desse ID, preservando outra.
    expect(outcome).toEqual({ resolved: true, anotacaoId: null,
      deletedAnotacaoId: null, unavailableAnotacaoId: 100 })
    expect(result.current.state.status).toBe('not-found')
    expect(apiPut).toHaveBeenCalledTimes(1)
  })

  it('espaços Unicode seguem a semântica do .NET, não a do trim do JavaScript', async () => {
    // U+0085 (NEL): espaço no .NET, não removido pelo trim() do JS.
    expect(trimDotNetWhitespace('\u0085AB\u0085')).toBe('AB')
    expect(isDotNetWhitespaceOnly('\u0085\u00A0\u3000')).toBe(true)
    // U+FEFF: removido pelo trim() do JS, não é espaço no .NET.
    expect(trimDotNetWhitespace('\uFEFFAB\uFEFF')).toBe('\uFEFFAB\uFEFF')
    expect(isDotNetWhitespaceOnly('\uFEFF')).toBe(false)
    expect(isDotNetWhitespaceOnly(' \t\n')).toBe(true)

    // Payload: título aparado como no .NET e Markdown exato.
    const bodies = []
    const apiGet = vi.fn(async () => [resumo])
    const apiPut = vi.fn(async (_path, body) => {
      bodies.push(body)
      return { ...completa, ...body }
    })
    const { result } = renderHook(() =>
      useAnotacaoCadernoMutations({ cadernoId: 1, apiGet, apiPut }))
    await act(async () => {
      await result.current.updateAnotacao(10, 100, {
        titulo: '\u0085Funções\uFEFF',
        conteudoMarkdown: '  # Novo\n\n\tcódigo  \n',
      })
    })
    expect(bodies).toEqual([{ titulo: 'Funções\uFEFF',
      conteudoMarkdown: '  # Novo\n\n\tcódigo  \n' }])
  })
})
