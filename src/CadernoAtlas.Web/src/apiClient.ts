export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    // Segundos do cabeçalho Retry-After, quando a API o envia
    // de forma válida (429 do rate limiting do login). Ausente
    // ou inválido fica undefined: quem apresenta usa a
    // mensagem genérica, sem inventar tempo de espera.
    readonly retryAfterSeconds?: number,
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

interface ProblemDetails {
  detail?: unknown
  title?: unknown
  errors?: unknown
  status?: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isProblemDetails(value: unknown): value is ProblemDetails {
  return isRecord(value)
}

function getProblemMessage(problem: unknown, fallback: string): string {
  if (!isProblemDetails(problem)) return fallback
  if (typeof problem.detail === 'string') return problem.detail
  if (typeof problem.title === 'string') return problem.title
  return fallback
}

function getValidationMessage(problem: unknown): string | undefined {
  if (!isProblemDetails(problem) || !isRecord(problem.errors)) {
    return undefined
  }

  return Object.values(problem.errors)
    .flatMap((value) => Array.isArray(value) ? value : [value])
    .find(
      (value): value is string =>
        typeof value === 'string' && Boolean(value),
    )
}

interface ErrorResponseInfo {
  message: string
  retryAfterSeconds?: number
  // Verdadeiro somente para a forma exata do 400 do antiforgery:
  // ProblemDetails genérico do framework, título "Bad Request",
  // status 400, sem detail e sem errors. Um 400 de validação traz
  // errors; um 400 de domínio traz detail ou título próprio. A
  // ausência de errors, sozinha, não é evidência suficiente.
  isAntiforgeryFailure: boolean
}

// Retry-After válido: segundos inteiros positivos (forma que a
// API envia no 429) ou data HTTP futura. Qualquer outra coisa é
// ignorada, para a interface não exibir espera inventada.
function parseRetryAfterSeconds(response: Response): number | undefined {
  const header = response.headers?.get?.('Retry-After')
  if (!header) return undefined

  const trimmed = header.trim()
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed)
    return seconds > 0 ? seconds : undefined
  }

  const date = Date.parse(trimmed)
  if (!Number.isNaN(date)) {
    const seconds = Math.ceil((date - Date.now()) / 1000)
    return seconds > 0 ? seconds : undefined
  }

  return undefined
}

async function readErrorInfo(
  response: Response,
  includeValidationErrors: boolean,
): Promise<ErrorResponseInfo> {
  const fallback = `A API respondeu com o status ${response.status}.`
  const retryAfterSeconds = parseRetryAfterSeconds(response)
  let problem: unknown

  try {
    if (typeof response.text === 'function') {
      const text = await response.text()
      if (!text.trim()) {
        return {
          message: fallback,
          retryAfterSeconds,
          isAntiforgeryFailure: false,
        }
      }
      problem = JSON.parse(text) as unknown
    } else {
      problem = await response.json()
    }
  } catch {
    // Algumas respostas de erro não possuem corpo JSON.
    return {
      message: fallback,
      retryAfterSeconds,
      isAntiforgeryFailure: false,
    }
  }

  const isAntiforgeryFailure =
    response.status === 400 &&
    isProblemDetails(problem) &&
    problem.title === 'Bad Request' &&
    problem.status === 400 &&
    !('detail' in problem) &&
    !('errors' in problem)

  const message = getProblemMessage(problem, fallback)

  return {
    message: includeValidationErrors
      ? getValidationMessage(problem) ?? message
      : message,
    retryAfterSeconds,
    isAntiforgeryFailure,
  }
}

export function isHttpError(error: unknown): error is HttpError {
  return (
    error instanceof Error &&
    'status' in error &&
    typeof error.status === 'number'
  )
}

// Token antiforgery guardado somente em memória: nunca em
// localStorage/sessionStorage. A camada de sessão (E4.2/E4.3)
// busca o token após o login e ao restaurar a sessão.
let csrfToken: string | null = null

export function setCsrfToken(token: string | null): void {
  csrfToken = token
  if (token !== null) {
    // Nova sessão/token: um futuro 401 volta a notificar.
    unauthorizedNotified = false
  }
}

export function clearCsrfToken(): void {
  csrfToken = null
}

// Busca GET /api/auth/csrf e guarda o token em memória. Lança
// HttpError em falha HTTP; quem chama decide como apresentar
// (por exemplo, erro recuperável sem derrubar a sessão).
export async function fetchCsrfToken(): Promise<void> {
  const response = await fetch('/api/auth/csrf', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
  })

  if (!response.ok) {
    const info = await readErrorInfo(response, false)
    throw new HttpError(
      info.message,
      response.status,
      info.retryAfterSeconds,
    )
  }

  const data = (await response.json()) as { token?: unknown }
  if (typeof data.token !== 'string' || !data.token) {
    throw new Error('A API não devolveu o token antiforgery.')
  }

  setCsrfToken(data.token)
}

// Callback de sessão expirada, registrado pela camada de sessão.
// Dispara somente em 401 de operação protegida: as rotas de
// autenticação ficam de fora (login com credencial incorreta,
// /me anônimo na abertura e logout já sem sessão não são
// expiração no meio do uso), exceto a troca da própria senha
// (A2), que é operação da área autenticada — 401 nela é sessão
// expirada, e a senha atual incorreta responde 400, não 401.
// Notificações repetidas de requisições simultâneas são
// suprimidas até uma resposta protegida bem-sucedida ou um
// novo token rearmar o aviso.
type UnauthorizedHandler = () => void

let unauthorizedHandler: UnauthorizedHandler | null = null
let unauthorizedNotified = false

export function setUnauthorizedHandler(
  handler: UnauthorizedHandler | null,
): void {
  unauthorizedHandler = handler
  unauthorizedNotified = false
}

function isProtectedPath(path: string): boolean {
  return (
    path === '/api/auth/trocar-senha' ||
    !path.startsWith('/api/auth/')
  )
}

// O login é a única escrita sem token antiforgery no servidor;
// o logout, ao contrário, exige o header como qualquer escrita.
function requiresCsrf(path: string): boolean {
  return path !== '/api/auth/login'
}

function notifyUnauthorized(path: string): void {
  if (!isProtectedPath(path) || unauthorizedNotified) return
  unauthorizedNotified = true
  unauthorizedHandler?.()
}

interface RequestOptions {
  method: string
  body?: string
  signal?: AbortSignal
  includeValidationErrors: boolean
}

async function executeRequest(
  path: string,
  options: RequestOptions,
): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const isWrite = options.method !== 'GET'
  if (isWrite && csrfToken !== null && requiresCsrf(path)) {
    headers['X-CSRF-TOKEN'] = csrfToken
  }

  return fetch(path, {
    method: options.method,
    headers,
    ...(options.body !== undefined ? { body: options.body } : {}),
    credentials: 'same-origin',
    signal: options.signal,
  })
}

async function request(
  path: string,
  options: RequestOptions,
): Promise<Response> {
  let response = await executeRequest(path, options)

  if (response.ok) {
    if (isProtectedPath(path)) unauthorizedNotified = false
    return response
  }

  let info = await readErrorInfo(
    response,
    options.includeValidationErrors,
  )

  // Renovação controlada de CSRF (D-E4-2): somente com a
  // evidência exata do 400 do antiforgery, em escrita protegida,
  // renovar o token e repetir uma única vez com o mesmo método
  // e corpo. Nesse 400 o controller não executou, então a
  // repetição não duplica a operação.
  const isWrite = options.method !== 'GET'
  if (isWrite && requiresCsrf(path) && info.isAntiforgeryFailure) {
    let renewed = true
    try {
      await fetchCsrfToken()
    } catch (error: unknown) {
      renewed = false
      if (isHttpError(error) && error.status === 401) {
        // A sessão caiu entre a escrita e a renovação.
        notifyUnauthorized(path)
        throw error
      }
      // Sem renovação, propaga o 400 original: a escrita não
      // foi executada e o resultado não é incerto.
    }

    if (renewed) {
      response = await executeRequest(path, options)
      if (response.ok) {
        unauthorizedNotified = false
        return response
      }
      info = await readErrorInfo(
        response,
        options.includeValidationErrors,
      )
    }
  }

  if (response.status === 401) {
    notifyUnauthorized(path)
  }

  throw new HttpError(info.message, response.status, info.retryAfterSeconds)
}


// Respostas sem corpo (por exemplo, o 204 do logout) não têm
// JSON para ler.
async function readJsonResponse<TResponse>(
  response: Response,
): Promise<TResponse> {
  if (response.status === 204) return undefined as TResponse
  return response.json() as Promise<TResponse>
}

export async function apiGet<TResponse>(
  path: string,
  signal?: AbortSignal,
): Promise<TResponse> {
  const response = await request(path, {
    method: 'GET',
    signal,
    includeValidationErrors: false,
  })

  return readJsonResponse<TResponse>(response)
}

export async function apiPost<
  TResponse,
  TBody extends object,
>(
  path: string,
  body: TBody,
): Promise<TResponse> {
  const response = await request(path, {
    method: 'POST',
    body: JSON.stringify(body),
    includeValidationErrors: true,
  })

  return readJsonResponse<TResponse>(response)
}

export async function apiPut<
  TResponse,
  TBody extends object,
>(
  path: string,
  body: TBody,
): Promise<TResponse> {
  const response = await request(path, {
    method: 'PUT',
    body: JSON.stringify(body),
    includeValidationErrors: true,
  })

  return readJsonResponse<TResponse>(response)
}

export async function apiDelete(path: string): Promise<void> {
  await request(path, {
    method: 'DELETE',
    includeValidationErrors: false,
  })
}
