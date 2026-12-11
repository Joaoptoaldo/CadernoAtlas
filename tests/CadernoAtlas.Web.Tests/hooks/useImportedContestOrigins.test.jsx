import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useImportedContestOrigins } from '../../../src/CadernoAtlas.Web/src/features/contest-discovery/useImportedContestOrigins'

afterEach(() => vi.clearAllMocks())

const concursoImportado = {
  id: 42,
  nome: 'Concurso municipal',
  orgao: 'Prefeitura Municipal',
  banca: 'Banca Exemplo',
  numeroEdital: null,
  dataPublicacao: null,
  dataProva: '2027-03-15',
  criadoEm: '2026-12-11T12:00:00Z',
  origensExternas: [{
    codigoFonte: 'vagalix',
    identificadorExterno: 'prefeitura-2027',
  }],
}

describe('useImportedContestOrigins', () => {
  it('consulta os concursos internos ao ativar a seção', async () => {
    const apiGet = vi.fn().mockResolvedValue([concursoImportado])
    const { result } = renderHook(() =>
      useImportedContestOrigins({ active: true, apiGet }),
    )

    expect(result.current.state.status).toBe('loading')

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(apiGet).toHaveBeenCalledWith(
      '/api/concursos',
      expect.any(AbortSignal),
    )
    expect(result.current.importedIdentifiers.has('prefeitura-2027')).toBe(true)
  })

  it('não consulta enquanto a seção estiver inativa', () => {
    const apiGet = vi.fn().mockResolvedValue([])

    renderHook(() =>
      useImportedContestOrigins({ active: false, apiGet }),
    )

    expect(apiGet).not.toHaveBeenCalled()
  })

  it('aborta a consulta quando a seção é desativada', () => {
    let requestSignal

    const apiGet = vi.fn((_path, signal) => {
      requestSignal = signal
      return new Promise(() => {})
    })

    const { rerender } = renderHook(
      ({ active }) => useImportedContestOrigins({ active, apiGet }),
      { initialProps: { active: true } },
    )

    expect(requestSignal).toBeInstanceOf(AbortSignal)

    rerender({ active: false })

    expect(requestSignal.aborted).toBe(true)
  })

  it('não libera identificadores quando a consulta falha', async () => {
    const apiGet = vi.fn().mockRejectedValue(new Error('Falha de rede'))

    const { result } = renderHook(() =>
      useImportedContestOrigins({ active: true, apiGet }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('error')
    })

    expect(result.current.state.error).toBe('Falha de rede')
    expect(result.current.importedIdentifiers.size).toBe(0)
  })

  it('permite repetir a consulta depois de uma falha', async () => {
    const apiGet = vi.fn()
      .mockRejectedValueOnce(new Error('Falha de rede'))
      .mockResolvedValueOnce([concursoImportado])

    const { result } = renderHook(() =>
      useImportedContestOrigins({ active: true, apiGet }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('error')
    })

    act(() => result.current.retry())

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(apiGet).toHaveBeenCalledTimes(2)
    expect(result.current.importedIdentifiers.has('prefeitura-2027')).toBe(true)
  })

  it('registra imediatamente um concurso importado com origem Vagalix', async () => {
    const apiGet = vi.fn().mockResolvedValue([])

    const { result } = renderHook(() =>
      useImportedContestOrigins({ active: true, apiGet }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    act(() => {
      result.current.registerImported(concursoImportado)
    })

    expect(result.current.importedIdentifiers.has('prefeitura-2027')).toBe(true)
    expect(result.current.state.concursos).toContainEqual(concursoImportado)
  })

  it('ignora concursos sem origem Vagalix ao registrar uma importação', async () => {
    const apiGet = vi.fn().mockResolvedValue([])

    const { result } = renderHook(() =>
      useImportedContestOrigins({ active: true, apiGet }),
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    act(() => {
      result.current.registerImported({
        ...concursoImportado,
        origensExternas: [{
          codigoFonte: 'outra-fonte',
          identificadorExterno: 'outro-id',
        }],
      })
    })

    expect(result.current.importedIdentifiers.size).toBe(0)
    expect(result.current.state.concursos).toEqual([])
  })

  it('descarta os identificadores anteriores ao desativar e consultar novamente', async () => {
    let resolveSecondRequest

    const apiGet = vi.fn()
      .mockResolvedValueOnce([concursoImportado])
      .mockImplementationOnce(
        () => new Promise((resolve) => {
          resolveSecondRequest = resolve
        }),
      )

    const { result, rerender } = renderHook(
      ({ active }) => useImportedContestOrigins({ active, apiGet }),
      { initialProps: { active: true } },
    )

    await waitFor(() => {
      expect(result.current.state.status).toBe('success')
    })

    expect(result.current.importedIdentifiers.has('prefeitura-2027')).toBe(true)

    rerender({ active: false })

    expect(result.current.state.status).toBe('idle')
    expect(result.current.importedIdentifiers.size).toBe(0)

    rerender({ active: true })

    expect(result.current.state.status).toBe('loading')

    await waitFor(() => {
      expect(apiGet).toHaveBeenCalledTimes(2)
    })

    await act(async () => {
      resolveSecondRequest([])
    })

    expect(result.current.state.status).toBe('success')
    expect(result.current.importedIdentifiers.size).toBe(0)
  })
})