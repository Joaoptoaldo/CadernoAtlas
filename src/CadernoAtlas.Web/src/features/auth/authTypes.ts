// Contrato de GET /api/auth/me (e do login, na E4.3).
export interface Usuario {
  id: string
  email: string
  nome: string | null
}

// Estados da guarda de sessão (E4.2). As páginas protegidas só
// montam em "autenticado", depois de /me e /csrf confirmados.
// "erro" é recuperável: não significa logout, significa que a
// abertura não pôde ser concluída (rede, 5xx ou /csrf falhando
// com a sessão já confirmada).
export type AuthSessionState =
  | { status: 'carregando' }
  | { status: 'anonimo'; avisoSessaoExpirada: boolean }
  | { status: 'autenticado'; usuario: Usuario }
  | { status: 'erro'; mensagem: string }

// Resultado de uma tentativa de login (E4.3), já mapeado por
// status para a tela apresentar sem exibir o corpo do servidor:
// 401 é genérico (não revela se a conta existe ou está
// bloqueada) e 429 carrega a espera do Retry-After quando a API
// a informa de forma válida.
export type LoginResultado =
  | { ok: true }
  | { ok: false; tipo: 'credenciais' }
  | { ok: false; tipo: 'limite'; retryAfterSeconds?: number }
  | { ok: false; tipo: 'formato' }
  | { ok: false; tipo: 'rede' }
  | { ok: false; tipo: 'indisponivel' }
