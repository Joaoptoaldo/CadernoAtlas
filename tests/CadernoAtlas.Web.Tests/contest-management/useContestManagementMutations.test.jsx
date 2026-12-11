import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useContestManagementMutations } from '../../../src/CadernoAtlas.Web/src/features/contest-management/useContestManagementMutations'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const request = {
  nome: 'Concurso Exemplo',
  orgao: 'Prefeitura Exemplo',
  banca: 'Banca Exemplo',
  numeroEdital: '01/2027',
  dataPublicacao: '2026-12-01',
  dataProva: '2027-03-15',
}

const manualContest = {
  id: 10,
  ...request,
  criadoEm: '2026-12-11T12:00:00Z',
  origensExternas: [],
}

const importedContest = {
  id: 20,
  ...request,
  criadoEm: '2026-12-11T12:00:00Z',
  origensExternas: [
    {
      codigoFonte: 'vagalix',
      identificadorExterno: 'concurso-2027',
      nomeFonte: 'Vagalix',
      urlFonte: 'https://exemplo.com',
      urlOrigem: null,
      urlEditalOuPaginaOficial: null,
      licenca: 'CC BY 4.0',
      urlLicenca: null,
      atribuicao: 'Dados disponibilizados pela fonte.',
      dataReferenciaCatalogo: '2026-12-10',
      catalogoAtualizadoEm: null,
      importadoEmUtc: '2026-12-11T12:00:00Z',
    },
  ],
}

describe('useContestManagementMutations', () => {
  it('cadastra um concurso após consultar a lista existente', async () => {
    const apiGet = vi.fn().mockResolvedValue([])
    const apiPost = vi.fn().mockResolvedValue(manualContest)

    const { result } = renderHook(() =>
      useContestManagementMutations({ apiGet, apiPost }),
    )

    await act(async () => {
      await expect(result.current.createContest(request))
        .resolves.toEqual(manualContest)
    })

    expect(apiGet).toHaveBeenCalledWith('/api/concursos')
    expect(apiPost).toHaveBeenCalledWith('/api/concursos', request)
    expect(result.current.state).toEqual({
      status: 'success',
      mode: 'create',
      contest: manualContest,
    })
  })

  it('não envia o cadastro quando a consulta inicial falha', async () => {
    const apiGet = vi.fn().mockRejectedValue(
      new Error('Falha ao consultar concursos'),
    )
    const apiPost = vi.fn()

    const { result } = renderHook(() =>
      useContestManagementMutations({ apiGet, apiPost }),
    )

    await act(async () => {
      await expect(result.current.createContest(request))
        .rejects.toThrow('Falha ao consultar concursos')
    })

    expect(apiPost).not.toHaveBeenCalled()
    expect(result.current.state).toMatchObject({
      status: 'error',
      mode: 'create',
    })
  })

  it('mantém o cadastro incerto quando encontra um único registro compatível', async () => {
    const apiGet = vi.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([manualContest])

    const apiPost = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )

    const { result } = renderHook(() =>
      useContestManagementMutations({ apiGet, apiPost }),
    )

    await act(async () => {
      await expect(result.current.createContest(request))
        .rejects.toThrow('Failed to fetch')
    })

    expect(result.current.state.status).toBe('uncertain')
    expect(result.current.state.mode).toBe('create')

    await act(async () => {
      await expect(result.current.reconcile())
        .resolves.toBeNull()
    })

    expect(result.current.state).toMatchObject({
      status: 'uncertain',
      mode: 'create',
      possibleMatch: manualContest,
    })
    expect(result.current.state.message).toMatch(
      /não é possível confirmar/i,
    )

    await expect(
      result.current.createContest(request),
    ).rejects.toThrow(/reconcilie a operação anterior/i)

    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('permite aceitar explicitamente um registro compatível após a reconciliação', async () => {
    const apiGet = vi.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([manualContest])

    const apiPost = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )

    const { result } = renderHook(() =>
      useContestManagementMutations({ apiGet, apiPost }),
    )

    await act(async () => {
      await expect(result.current.createContest(request))
        .rejects.toThrow('Failed to fetch')
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    let acceptedContest
    act(() => {
      acceptedContest = result.current.acceptPossibleMatch()
    })

    expect(acceptedContest).toEqual(manualContest)
    expect(result.current.state).toMatchObject({
      status: 'reconciled',
      contest: manualContest,
    })
    expect(result.current.state.message).toMatch(/optou por utilizar/i)
    expect(result.current.acceptPossibleMatch()).toBeNull()
    await expect(result.current.reconcile())
      .rejects.toThrow('Não existe uma operação pendente de reconciliação.')
    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('mantém o cadastro incerto quando nenhum registro correspondente é encontrado', async () => {
    const apiGet = vi.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])

    const apiPost = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )

    const { result } = renderHook(() =>
      useContestManagementMutations({ apiGet, apiPost }),
    )

    await act(async () => {
      await expect(result.current.createContest(request)).rejects.toThrow()
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state.status).toBe('uncertain')

    await expect(
      result.current.createContest(request),
    ).rejects.toThrow(/reconcilie a operação anterior/i)

    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('encerra o acompanhamento do cadastro incerto e permite iniciar outro', async () => {
    const apiGet = vi.fn().mockResolvedValue([])
    const apiPost = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(manualContest)

    const { result } = renderHook(() =>
      useContestManagementMutations({ apiGet, apiPost }),
    )

    await act(async () => {
      await expect(result.current.createContest(request)).rejects.toThrow()
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state.status).toBe('uncertain')
    const getCallsBeforeStop = apiGet.mock.calls.length
    const postCallsBeforeStop = apiPost.mock.calls.length

    let stopped
    act(() => {
      stopped = result.current.stopTrackingUncertainMutation()
    })

    expect(stopped).toBe(true)
    expect(result.current.state).toEqual({ status: 'idle' })
    expect(apiGet).toHaveBeenCalledTimes(getCallsBeforeStop)
    expect(apiPost).toHaveBeenCalledTimes(postCallsBeforeStop)

    await act(async () => {
      await expect(result.current.createContest(request))
        .resolves.toEqual(manualContest)
    })

    expect(apiPost).toHaveBeenCalledTimes(2)
    expect(result.current.state).toMatchObject({
      status: 'success',
      contest: manualContest,
    })
  })

  it('não identifica automaticamente um cadastro quando há vários registros compatíveis', async () => {
    const anotherContest = {
      ...manualContest,
      id: 11,
    }

    const apiGet = vi.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([manualContest, anotherContest])

    const apiPost = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )

    const { result } = renderHook(() =>
      useContestManagementMutations({ apiGet, apiPost }),
    )

    await act(async () => {
      await expect(result.current.createContest(request)).rejects.toThrow()
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state.status).toBe('uncertain')
    expect(result.current.state.message).toMatch(/vários cadastros/i)
  })

  it('bloqueia uma segunda submissão enquanto a primeira está em andamento', async () => {
    let resolvePost

    const apiGet = vi.fn().mockResolvedValue([])
    const apiPost = vi.fn(
      () => new Promise((resolve) => {
        resolvePost = resolve
      }),
    )

    const { result } = renderHook(() =>
      useContestManagementMutations({ apiGet, apiPost }),
    )

    let firstSubmission

    await act(async () => {
      firstSubmission = result.current.createContest(request)

      await waitFor(() => {
        expect(apiPost).toHaveBeenCalledTimes(1)
      })
    })

    expect(result.current.isSubmitting).toBe(true)

    await expect(
      result.current.createContest(request),
    ).rejects.toThrow(/operação de concurso em andamento/i)

    expect(apiPost).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolvePost(manualContest)
      await firstSubmission
    })

    expect(result.current.isSubmitting).toBe(false)
  })

  it('atualiza um concurso e preserva a proveniência retornada pela API', async () => {
    const apiPut = vi.fn().mockResolvedValue(importedContest)

    const { result } = renderHook(() =>
      useContestManagementMutations({ apiPut }),
    )

    await act(async () => {
      await expect(result.current.updateContest(20, request))
        .resolves.toEqual(importedContest)
    })

    expect(apiPut).toHaveBeenCalledWith(
      '/api/concursos/20',
      request,
    )

    expect(apiPut.mock.calls[0][1]).not.toHaveProperty('origensExternas')

    expect(result.current.state).toMatchObject({
      status: 'success',
      mode: 'edit',
      contest: {
        id: 20,
        origensExternas: importedContest.origensExternas,
      },
    })
  })

  it('impede reconciliação enquanto uma edição ainda está em andamento', async () => {
    let resolvePut

    const apiGet = vi.fn()
    const apiPut = vi.fn(
      () => new Promise((resolve) => {
        resolvePut = resolve
      }),
    )

    const { result } = renderHook(() =>
      useContestManagementMutations({ apiGet, apiPut }),
    )

    let updatePromise
    await act(async () => {
      updatePromise = result.current.updateContest(20, request)
      await waitFor(() => {
        expect(apiPut).toHaveBeenCalledTimes(1)
      })
    })

    await expect(result.current.reconcile()).rejects.toThrow(
      'Aguarde a operação de concurso em andamento antes de reconciliar.',
    )
    expect(apiGet).not.toHaveBeenCalled()

    await act(async () => {
      resolvePut(importedContest)
      await expect(updatePromise).resolves.toEqual(importedContest)
    })

    expect(result.current.state).toEqual({
      status: 'success',
      mode: 'edit',
      contest: importedContest,
    })
    expect(apiGet).not.toHaveBeenCalled()
  })

  it('confirma uma edição incerta pela consulta individual do concurso', async () => {
    const apiPut = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )
    const apiGet = vi.fn().mockResolvedValue(importedContest)

    const { result } = renderHook(() =>
      useContestManagementMutations({ apiGet, apiPut }),
    )

    await act(async () => {
      await expect(result.current.updateContest(20, request))
        .rejects.toThrow('Failed to fetch')
    })

    expect(result.current.state.status).toBe('uncertain')

    await act(async () => {
      await expect(result.current.reconcile())
        .resolves.toEqual(importedContest)
    })

    expect(apiGet).toHaveBeenCalledWith('/api/concursos/20')
    expect(result.current.state).toMatchObject({
      status: 'success',
      mode: 'edit',
      contest: importedContest,
    })
  })

  it('mantém a edição incerta quando os dados atuais diferem dos enviados', async () => {
    const contestWithOldData = {
      ...importedContest,
      nome: 'Nome anterior',
    }

    const apiPut = vi.fn().mockRejectedValue(
      new TypeError('Failed to fetch'),
    )
    const apiGet = vi.fn().mockResolvedValue(contestWithOldData)

    const { result } = renderHook(() =>
      useContestManagementMutations({ apiGet, apiPut }),
    )

    await act(async () => {
      await expect(result.current.updateContest(20, request)).rejects.toThrow()
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state.status).toBe('uncertain')

    await expect(
      result.current.updateContest(20, request),
    ).rejects.toThrow(/reconcilie a operação anterior/i)

    expect(apiPut).toHaveBeenCalledTimes(1)
  })

  it('encerra o acompanhamento da edição incerta e permite iniciar outra', async () => {
    const contestWithOldData = {
      ...importedContest,
      nome: 'Nome anterior',
    }
    const apiGet = vi.fn().mockResolvedValue(contestWithOldData)
    const apiPut = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(importedContest)

    const { result } = renderHook(() =>
      useContestManagementMutations({ apiGet, apiPut }),
    )

    await act(async () => {
      await expect(result.current.updateContest(20, request)).rejects.toThrow()
    })

    await act(async () => {
      await expect(result.current.reconcile()).resolves.toBeNull()
    })

    expect(result.current.state.status).toBe('uncertain')
    const getCallsBeforeStop = apiGet.mock.calls.length
    const putCallsBeforeStop = apiPut.mock.calls.length

    let stopped
    act(() => {
      stopped = result.current.stopTrackingUncertainMutation()
    })

    expect(stopped).toBe(true)
    expect(result.current.state).toEqual({ status: 'idle' })
    expect(apiGet).toHaveBeenCalledTimes(getCallsBeforeStop)
    expect(apiPut).toHaveBeenCalledTimes(putCallsBeforeStop)

    await act(async () => {
      await expect(result.current.updateContest(20, request))
        .resolves.toEqual(importedContest)
    })

    expect(apiPut).toHaveBeenCalledTimes(2)
    expect(result.current.state).toMatchObject({
      status: 'success',
      mode: 'edit',
      contest: importedContest,
    })
  })

  it('informa quando o concurso não existe durante uma edição', async () => {
    const apiPut = vi.fn().mockRejectedValue(
      new HttpError('Concurso não encontrado.', 404),
    )

    const { result } = renderHook(() =>
      useContestManagementMutations({ apiPut }),
    )

    await act(async () => {
      await expect(result.current.updateContest(20, request))
        .rejects.toThrow('Concurso não encontrado.')
    })

    expect(result.current.state).toMatchObject({
      status: 'not-found',
    })

    await act(async () => {
      await expect(result.current.updateContest(20, request))
        .rejects.toThrow()
    })

    expect(apiPut).toHaveBeenCalledTimes(2)
  })
})
