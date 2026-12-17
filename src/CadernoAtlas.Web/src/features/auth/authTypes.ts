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
