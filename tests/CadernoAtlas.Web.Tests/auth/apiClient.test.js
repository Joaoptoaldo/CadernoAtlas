import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import {
  apiDelete,
  apiGet,
  apiPost,
  apiPut,
  clearCsrfToken,
  fetchCsrfToken,
  HttpError,
  setCsrfToken,
  setUnauthorizedHandler,
} from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useAvailabilityMutations } from '../../../src/CadernoAtlas.Web/src/features/availability/useAvailabilityMutations'

// Forma exata do 400 do antiforgery confirmada na API
// (AuthTests.EscritaSemCsrf_400_ComCsrf_Cria): ProblemDetails
// genérico, título "Bad Request", sem detail e sem errors.
const antiforgery400 = () =>
  new Response(
    JSON.stringify({
      type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1',
      title: 'Bad Request',
      status: 400,
      traceId: 'trace-teste',
    }),
    { status: 400, headers: { 'Content-Type': 'application/problem+json' } },
  )

const problem = (status, data) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  })

const okJson = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

let fetchMock

function queueResponses(...responses) {
  for (const response of responses) {
    if (response instanceof Error) {
      fetchMock.mockRejectedValueOnce(response)
    } else {
      fetchMock.mockResolvedValueOnce(response)
    }
  }
}

function callsTo(path) {
  return fetchMock.mock.calls.filter(([url]) => url === path)
}

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  clearCsrfToken()
  setUnauthorizedHandler(null)
})

afterEach(() => {
  clearCsrfToken()
  setUnauthorizedHandler(null)
  vi.unstubAllGlobals()
})

describe('apiClient — CSRF e credentials', () => {
  it('escrita envia X-CSRF-TOKEN e credentials; leitura não envia o header', async () => {
    setCsrfToken('token-1')
    queueResponses(okJson({ id: 1 }, 201), okJson([]))

    await apiPost('/api/cadernos', { titulo: 'Caderno' })
    await apiGet('/api/cadernos')

    const [, escrita] = fetchMock.mock.calls[0]
    expect(escrita.credentials).toBe('same-origin')
    expect(escrita.headers['X-CSRF-TOKEN']).toBe('token-1')

    const [, leitura] = fetchMock.mock.calls[1]
    expect(leitura.credentials).toBe('same-origin')
    expect(leitura.headers['X-CSRF-TOKEN']).toBeUndefined()
  })

  it('sem token guardado, a escrita não envia o header', async () => {
    queueResponses(okJson({ id: 1 }, 201))

    await apiPost('/api/cadernos', { titulo: 'Caderno' })

    expect(fetchMock.mock.calls[0][1].headers['X-CSRF-TOKEN'])
      .toBeUndefined()
  })

  it('login não envia o header; logout envia', async () => {
    setCsrfToken('token-1')
    queueResponses(
      okJson({ id: 'u1', email: 'a@b.c', nome: null }),
      new Response(null, { status: 204 }),
    )

    await apiPost('/api/auth/login', { email: 'a@b.c', senha: 'x' })
    await apiPost('/api/auth/logout', {})

    expect(fetchMock.mock.calls[0][1].headers['X-CSRF-TOKEN'])
      .toBeUndefined()
    expect(fetchMock.mock.calls[1][1].headers['X-CSRF-TOKEN'])
      .toBe('token-1')
  })

  it('fetchCsrfToken guarda o token em memória e clearCsrfToken remove', async () => {
    queueResponses(
      okJson({ token: 'token-buscado' }),
      okJson({ id: 1 }, 201),
      okJson({ id: 2 }, 201),
    )

    await fetchCsrfToken()
    await apiPut('/api/cadernos/1', { titulo: 'Novo' })
    clearCsrfToken()
    await apiPut('/api/cadernos/2', { titulo: 'Outro' })

    expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/csrf')
    expect(fetchMock.mock.calls[0][1].credentials).toBe('same-origin')
    expect(fetchMock.mock.calls[1][1].headers['X-CSRF-TOKEN'])
      .toBe('token-buscado')
    expect(fetchMock.mock.calls[2][1].headers['X-CSRF-TOKEN'])
      .toBeUndefined()
  })
})

describe('apiClient — renovação controlada de CSRF (D-E4-2)', () => {
  it('400 do antiforgery renova o token e repete uma vez com mesmo método e corpo', async () => {
    setCsrfToken('token-vencido')
    queueResponses(
      antiforgery400(),
      okJson({ token: 'token-novo' }),
      okJson({ id: 1 }, 201),
    )

    const criado = await apiPost('/api/cadernos', { titulo: 'Caderno' })

    expect(criado).toEqual({ id: 1 })
    const escritas = callsTo('/api/cadernos')
    expect(escritas).toHaveLength(2)
    expect(escritas[0][1].method).toBe('POST')
    expect(escritas[1][1].method).toBe('POST')
    expect(escritas[1][1].body).toBe(escritas[0][1].body)
    expect(escritas[0][1].headers['X-CSRF-TOKEN']).toBe('token-vencido')
    expect(escritas[1][1].headers['X-CSRF-TOKEN']).toBe('token-novo')
    expect(callsTo('/api/auth/csrf')).toHaveLength(1)
  })

  it('segundo 400 do antiforgery propaga o erro sem repetir de novo', async () => {
    setCsrfToken('token-vencido')
    queueResponses(
      antiforgery400(),
      okJson({ token: 'token-novo' }),
      antiforgery400(),
    )

    await expect(apiDelete('/api/cadernos/1'))
      .rejects.toMatchObject({ status: 400 })

    expect(callsTo('/api/cadernos/1')).toHaveLength(2)
    expect(callsTo('/api/auth/csrf')).toHaveLength(1)
  })

  it('400 de validação (com errors) não renova nem repete', async () => {
    setCsrfToken('token-1')
    queueResponses(problem(400, {
      title: 'One or more validation errors occurred.',
      status: 400,
      errors: { Titulo: ['O título é obrigatório.'] },
    }))

    await expect(apiPost('/api/cadernos', { titulo: '' }))
      .rejects.toThrow('O título é obrigatório.')

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('400 de domínio (com detail) não renova nem repete', async () => {
    setCsrfToken('token-1')
    queueResponses(problem(400, {
      title: 'Requisição inválida',
      detail: 'Conclua as tarefas antes de concluir a demanda.',
      status: 400,
    }))

    await expect(apiPut('/api/demandas-academicas/1', { titulo: 'X' }))
      .rejects.toThrow('Conclua as tarefas antes de concluir a demanda.')

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('400 "Bad Request" com detail não é evidência de antiforgery', async () => {
    setCsrfToken('token-1')
    queueResponses(problem(400, {
      title: 'Bad Request',
      detail: 'Motivo específico do domínio.',
      status: 400,
    }))

    await expect(apiPost('/api/cadernos', { titulo: 'Caderno' }))
      .rejects.toThrow('Motivo específico do domínio.')

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('falha de rede na renovação propaga o 400 original sem repetir a escrita', async () => {
    setCsrfToken('token-vencido')
    queueResponses(antiforgery400(), new TypeError('Failed to fetch'))

    await expect(apiPost('/api/cadernos', { titulo: 'Caderno' }))
      .rejects.toMatchObject({ status: 400 })

    expect(callsTo('/api/cadernos')).toHaveLength(1)
  })

  it('401 na renovação notifica sessão expirada e propaga o 401', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    setCsrfToken('token-vencido')
    queueResponses(
      antiforgery400(),
      problem(401, { title: 'Unauthorized', status: 401 }),
    )

    await expect(apiPost('/api/cadernos', { titulo: 'Caderno' }))
      .rejects.toMatchObject({ status: 401 })

    expect(handler).toHaveBeenCalledTimes(1)
    expect(callsTo('/api/cadernos')).toHaveLength(1)
  })
})

describe('apiClient — callback de 401', () => {
  it('401 em operação protegida notifica uma vez, mesmo com requisições simultâneas', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    queueResponses(
      problem(401, { title: 'Unauthorized', status: 401 }),
      problem(401, { title: 'Unauthorized', status: 401 }),
      problem(401, { title: 'Unauthorized', status: 401 }),
    )

    const resultados = await Promise.allSettled([
      apiGet('/api/cadernos'),
      apiPost('/api/cadernos', { titulo: 'Caderno' }),
      apiGet('/api/demandas-academicas'),
    ])

    expect(handler).toHaveBeenCalledTimes(1)
    for (const resultado of resultados) {
      expect(resultado.status).toBe('rejected')
      expect(resultado.reason).toBeInstanceOf(HttpError)
      expect(resultado.reason.status).toBe(401)
    }
  })

  it('401 nas rotas de autenticação não notifica', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    queueResponses(
      problem(401, { title: 'Credenciais inválidas', status: 401 }),
      problem(401, { title: 'Unauthorized', status: 401 }),
      problem(401, { title: 'Unauthorized', status: 401 }),
    )

    await expect(apiPost('/api/auth/login', { email: 'a@b.c', senha: 'x' }))
      .rejects.toMatchObject({ status: 401 })
    await expect(apiGet('/api/auth/me'))
      .rejects.toMatchObject({ status: 401 })
    await expect(apiPost('/api/auth/logout', {}))
      .rejects.toMatchObject({ status: 401 })

    expect(handler).not.toHaveBeenCalled()
  })

  it('403 não notifica sessão expirada', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    queueResponses(problem(403, { title: 'Forbidden', status: 403 }))

    await expect(apiGet('/api/cadernos'))
      .rejects.toMatchObject({ status: 403 })

    expect(handler).not.toHaveBeenCalled()
  })

  it('resposta protegida bem-sucedida rearma o aviso para um próximo 401', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    queueResponses(
      problem(401, { title: 'Unauthorized', status: 401 }),
      okJson([]),
      problem(401, { title: 'Unauthorized', status: 401 }),
    )

    await expect(apiGet('/api/cadernos'))
      .rejects.toMatchObject({ status: 401 })
    await apiGet('/api/cadernos')
    await expect(apiGet('/api/cadernos'))
      .rejects.toMatchObject({ status: 401 })

    expect(handler).toHaveBeenCalledTimes(2)
  })
})

describe('apiClient — 401 não vira resultado incerto', () => {
  it('mutação de disponibilidade com 401 não marca incerteza nem invalida a prévia', async () => {
    queueResponses(problem(401, { title: 'Unauthorized', status: 401 }))

    const setOutcomeUnknown = vi.fn()
    const invalidatePreview = vi.fn()
    const options = {
      concurrencyLocks: {
        availabilityCreationInProgressRef: { current: false },
        dataMutationInProgressRef: { current: false },
        setAvailabilityCreationInProgress: vi.fn(),
        setDataMutationInProgress: vi.fn(),
      },
      invalidatePreview,
      setAvailabilityState: vi.fn(),
      setAvailabilityReloadToken: vi.fn(),
      setOutcomeUnknown,
      refreshAvailabilityNow: vi.fn(),
    }

    const { result } = renderHook(() => useAvailabilityMutations(options))

    await act(async () => {
      await expect(
        result.current.createAvailability({
          data: '2026-12-21',
          horaInicio: '09:00',
          horaFim: '11:00',
        }),
      ).rejects.toMatchObject({ status: 401 })
    })

    // A autenticação barra antes do controller: a escrita não
    // executou, então nada de resultado incerto.
    expect(setOutcomeUnknown).not.toHaveBeenCalledWith(true)
    expect(invalidatePreview).not.toHaveBeenCalled()
  })
})

describe('apiClient — Retry-After do 429 (D-E4-3)', () => {
  it('429 com Retry-After em segundos expõe retryAfterSeconds', async () => {
    queueResponses(
      new Response(
        JSON.stringify({ title: 'Too Many Requests', status: 429 }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/problem+json',
            'Retry-After': '125',
          },
        },
      ),
    )

    await expect(
      apiPost('/api/auth/login', { email: 'a@b.c', senha: 'x' }),
    ).rejects.toMatchObject({ status: 429, retryAfterSeconds: 125 })
  })

  it('Retry-After inválido ou ausente fica undefined', async () => {
    queueResponses(
      new Response(JSON.stringify({ title: 'Too Many Requests' }), {
        status: 429,
        headers: { 'Retry-After': 'em breve' },
      }),
      problem(429, { title: 'Too Many Requests' }),
    )

    const primeiro = await apiPost('/api/auth/login', {
      email: 'a@b.c',
      senha: 'x',
    }).catch((error) => error)
    expect(primeiro).toBeInstanceOf(HttpError)
    expect(primeiro.retryAfterSeconds).toBeUndefined()

    const segundo = await apiPost('/api/auth/login', {
      email: 'a@b.c',
      senha: 'x',
    }).catch((error) => error)
    expect(segundo.retryAfterSeconds).toBeUndefined()
  })
})
