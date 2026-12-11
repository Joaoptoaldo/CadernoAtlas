import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useContestImport } from '../../../src/CadernoAtlas.Web/src/features/contest-discovery/useContestImport'

afterEach(() => vi.clearAllMocks())

const request = {
  nome: 'Concurso municipal',
  orgao: 'Prefeitura Municipal',
  banca: 'Banca Exemplo',
  numeroEdital: null,
  dataPublicacao: null,
  dataProva: '2027-03-15',
}

const concursoImportado = {
  id: 42,
  nome: request.nome,
  orgao: request.orgao,
  banca: request.banca,
  numeroEdital: request.numeroEdital,
  dataPublicacao: request.dataPublicacao,
  dataProva: request.dataProva,
  criadoEm: '2026-12-11T12:00:00Z',
  origensExternas: [{
    codigoFonte: 'vagalix',
    identificadorExterno: 'prefeitura-2027',
  }],
}

const concursoExistente = {
  ...concursoImportado,
  id: 17,
}

function startImport(result, identificadorExterno = 'prefeitura-2027', body = request) {
  let promise
  act(() => {
    promise = result.current.importContest(identificadorExterno, body)
  })
  return promise
}

async function settle(promise) {
  let outcome
  await act(async () => {
    try {
      outcome = { value: await promise }
    } catch (error) {
      outcome = { error }
    }
  })
  return outcome
}

async function reconcile(result) {
  let promise
  act(() => {
    promise = result.current.reconcile()
  })
  return settle(promise)
}

describe('useContestImport', () => {
  it('importa o concurso uma vez e retorna a resposta da API', async () => {
    const apiPost = vi.fn().mockResolvedValue(concursoImportado)
    const { result } = renderHook(() => useContestImport({ apiPost }))

    const outcome = await settle(startImport(result))

    expect(outcome).toEqual({ value: concursoImportado })
    expect(apiPost).toHaveBeenCalledWith(
      '/api/concursos/descobertas/prefeitura-2027/importar',
      request,
    )
    expect(result.current.state).toEqual({ status: 'success', concurso: concursoImportado })
  })

  it('impede submissões simultâneas usando a trava síncrona', async () => {
    let resolvePost
    const apiPost = vi.fn(() => new Promise((resolve) => { resolvePost = resolve }))
    const { result } = renderHook(() => useContestImport({ apiPost }))

    const firstSubmission = startImport(result)

    const secondSubmission = await settle(startImport(result))
    expect(secondSubmission.error.message).toContain('Já existe uma importação')
    expect(apiPost).toHaveBeenCalledTimes(1)

    const firstOutcome = settle(firstSubmission)
    await act(async () => resolvePost(concursoImportado))
    expect(await firstOutcome).toEqual({ value: concursoImportado })
  })

  it.each([
    [400, 'validation-error'],
    [404, 'not-found'],
    [503, 'error'],
  ])('mantém o status HTTP %i como resposta conhecida', async (status, expectedState) => {
    const apiPost = vi.fn().mockRejectedValue(new HttpError('Falha conhecida', status))
    const apiGet = vi.fn()
    const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))

    const outcome = await settle(startImport(result))

    expect(outcome.error.message).toBe('Falha conhecida')
    expect(result.current.state.status).toBe(expectedState)
    expect(apiGet).not.toHaveBeenCalled()
    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it.each([
    [400, 'validation-error'],
    [404, 'not-found'],
    [403, 'error'],
  ])('limpa o estado recuperável %s ao dispensar a revisão', async (status, expectedState) => {
    const apiPost = vi.fn().mockRejectedValue(
      new HttpError('Falha conhecida', status),
    )
    const { result } = renderHook(() => useContestImport({ apiPost }))

    await settle(startImport(result))

    expect(result.current.state.status).toBe(expectedState)

    act(() => {
      result.current.dismissRecoverableState('prefeitura-2027')
    })

    expect(result.current.state).toEqual({ status: 'idle' })
  })

  it('não limpa um estado recuperável pertencente a outro concurso', async () => {
    const apiPost = vi.fn().mockRejectedValue(
      new HttpError('Falha conhecida', 404),
    )
    const { result } = renderHook(() => useContestImport({ apiPost }))

    await settle(startImport(result))
    const stateBeforeDismiss = result.current.state

    act(() => {
      result.current.dismissRecoverableState('outro-concurso')
    })

    expect(result.current.state).toEqual(stateBeforeDismiss)
  })

  it('não limpa um resultado incerto ao dispensar a revisão', async () => {
    const apiPost = vi.fn().mockRejectedValue(new TypeError('Falha de rede'))
    const apiGet = vi.fn().mockResolvedValue([])
    const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))

    await settle(startImport(result))

    expect(result.current.state.status).toBe('uncertain')

    act(() => {
      result.current.dismissRecoverableState('prefeitura-2027')
    })

    expect(result.current.state.status).toBe('uncertain')
    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('reconcilia o conflito 409 e retorna o concurso já importado quando localizado', async () => {
    const apiPost = vi.fn().mockRejectedValue(new HttpError('Já importado', 409))
    const apiGet = vi.fn().mockResolvedValue([concursoExistente])
    const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))

    const outcome = await settle(startImport(result))

    expect(outcome).toEqual({ value: concursoExistente })
    expect(apiGet).toHaveBeenCalledWith('/api/concursos')
    expect(result.current.state).toEqual({ status: 'already-imported', concurso: concursoExistente })
    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('mantém o conflito durante a reconciliação e passa a incerto se a origem não aparece', async () => {
    let resolveGet
    const apiPost = vi.fn().mockRejectedValue(new HttpError('Já importado', 409))
    const apiGet = vi.fn(() => new Promise((resolve) => { resolveGet = resolve }))
    const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))

    const importPromise = startImport(result)
    const importOutcome = importPromise.then(
      (value) => ({ value }),
      (error) => ({ error }),
    )

    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1))
    expect(result.current.state.status).toBe('conflict')
    expect(result.current.isReconciling).toBe(true)

    await act(async () => {
      resolveGet([])
      await importOutcome
    })
    expect((await importOutcome).error.message).toBe('Já importado')

    expect(result.current.state.status).toBe('uncertain')
    expect(result.current.state.reconciliationSource).toBe('conflict')
    expect(result.current.state.message).toContain('não comprova')
    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('preserva a duplicidade confirmada ao reconciliar novamente após um 409 sem correspondência inicial', async () => {
    const apiPost = vi.fn().mockRejectedValue(new HttpError('Já importado', 409))
    const apiGet = vi.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([concursoExistente])
    const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))

    await settle(startImport(result))
    expect(result.current.state.status).toBe('uncertain')

    expect(await reconcile(result)).toEqual({ value: concursoExistente })

    expect(result.current.state).toEqual({
      status: 'already-imported',
      concurso: concursoExistente,
    })
    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('mantém o 409 reconciliável após falha do GET e marca como já importado ao encontrar o cadastro', async () => {
    const apiPost = vi.fn().mockRejectedValue(new HttpError('Já importado', 409))
    const apiGet = vi.fn()
      .mockRejectedValueOnce(new TypeError('Falha no GET'))
      .mockResolvedValueOnce([concursoExistente])
    const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))

    const importOutcome = await settle(startImport(result))

    expect(importOutcome.error.message).toBe('Já importado')
    expect(result.current.state.status).toBe('conflict')
    expect(result.current.state.reconciliationError).toBe('Falha no GET')

    expect(await reconcile(result)).toEqual({ value: concursoExistente })

    expect(result.current.state).toEqual({
      status: 'already-imported',
      concurso: concursoExistente,
    })
    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(apiGet).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['falha de rede', new TypeError('Falha de rede')],
    ['timeout', new HttpError('Timeout', 408)],
    ['limite de requisições', new HttpError('Muitas requisições', 429)],
    ['erro 500', new HttpError('Erro interno', 500)],
  ])('marca %s como incerto e tenta reconciliar sem repetir o POST', async (_label, error) => {
    const apiPost = vi.fn().mockRejectedValue(error)
    const apiGet = vi.fn().mockResolvedValue([])
    const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))

    const outcome = await settle(startImport(result))

    expect(outcome.error).toBe(error)
    expect(result.current.state.status).toBe('uncertain')
    expect(result.current.state.message).toContain('não comprova')
    expect(apiGet).toHaveBeenCalledTimes(1)
    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('permite repetir manualmente após 503 conhecido sem reconciliar', async () => {
    const apiPost = vi.fn()
      .mockRejectedValueOnce(new HttpError('Serviço indisponível', 503))
      .mockResolvedValueOnce(concursoImportado)
    const apiGet = vi.fn()
    const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))

    const firstOutcome = await settle(startImport(result))

    expect(firstOutcome.error.message).toBe('Serviço indisponível')
    expect(result.current.state).toEqual({
      status: 'error',
      identificadorExterno: 'prefeitura-2027',
      message: 'Serviço indisponível',
    })
    expect(apiGet).not.toHaveBeenCalled()
    expect(apiPost).toHaveBeenCalledTimes(1)

    const secondOutcome = await settle(startImport(result))

    expect(secondOutcome).toEqual({ value: concursoImportado })
    expect(result.current.state).toEqual({
      status: 'success',
      concurso: concursoImportado,
    })
    expect(apiGet).not.toHaveBeenCalled()
    expect(apiPost).toHaveBeenCalledTimes(2)
  })

  it('retorna o concurso reconciliado após uma falha de rede no POST', async () => {
    const apiPost = vi.fn().mockRejectedValue(new TypeError('Falha de rede'))
    const apiGet = vi.fn().mockResolvedValue([concursoImportado])
    const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))

    const outcome = await settle(startImport(result))

    expect(outcome).toEqual({ value: concursoImportado })
    expect(result.current.state).toEqual({ status: 'reconciled', concurso: concursoImportado })
    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('permite reconciliar novamente sem repetir o POST', async () => {
    const apiPost = vi.fn().mockRejectedValue(new TypeError('Falha de rede'))
    const apiGet = vi.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([concursoImportado])
    const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))

    const outcome = await settle(startImport(result))
    expect(outcome.error).toBeInstanceOf(TypeError)
    expect(result.current.state.status).toBe('uncertain')

    expect(await reconcile(result)).toEqual({ value: concursoImportado })

    expect(apiGet).toHaveBeenCalledTimes(2)
    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(result.current.state).toEqual({ status: 'reconciled', concurso: concursoImportado })
  })

  it('preserva o resultado incerto se a reconciliação falhar e permite reconciliar outra vez', async () => {
    const apiPost = vi.fn().mockRejectedValue(new TypeError('Falha no POST'))
    const apiGet = vi.fn()
      .mockRejectedValueOnce(new TypeError('Falha no GET'))
      .mockResolvedValueOnce([concursoImportado])
    const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))

    const outcome = await settle(startImport(result))
    expect(outcome.error.message).toBe('Falha no POST')
    expect(result.current.state.status).toBe('uncertain')
    expect(result.current.state.reconciliationError).toBe('Falha no GET')

    expect(await reconcile(result)).toEqual({ value: concursoImportado })

    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(result.current.state).toEqual({ status: 'reconciled', concurso: concursoImportado })
  })

  it('não permite novo POST enquanto o resultado anterior permanece incerto', async () => {
    const apiPost = vi.fn().mockRejectedValue(new TypeError('Falha de rede'))
    const apiGet = vi.fn().mockResolvedValue([])
    const { result } = renderHook(() => useContestImport({ apiGet, apiPost }))

    const firstOutcome = await settle(startImport(result))
    expect(firstOutcome.error).toBeInstanceOf(TypeError)
    const secondOutcome = await settle(startImport(result))
    expect(secondOutcome.error.message).toContain('Reconcilie a importação pendente')

    expect(apiPost).toHaveBeenCalledTimes(1)
  })
})
