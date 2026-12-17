import { useCallback, useEffect, useRef, useState } from 'react'
import {
  apiGet,
  apiPost,
  clearCsrfToken,
  fetchCsrfToken,
  isHttpError,
  setUnauthorizedHandler,
} from '../../apiClient'
import type {
  AuthSessionState,
  LoginResultado,
  TrocarSenhaResultado,
  Usuario,
} from './authTypes'

export interface AuthSession {
  estado: AuthSessionState
  tentarNovamente: () => void
  entrar: (email: string, senha: string) => Promise<LoginResultado>
  // Verdadeiro quando a sessão local foi encerrada (204 ou 401
  // do logout); falso em falha de rede/5xx, com a sessão
  // preservada para a interface avisar e permitir repetir.
  sair: () => Promise<boolean>
  trocarSenha: (
    senhaAtual: string,
    senhaNova: string,
  ) => Promise<TrocarSenhaResultado>
}

// Restauração de sessão na abertura (E4.2): GET /api/auth/me
// decide entre anônimo (401) e autenticado; autenticado só é
// liberado depois que GET /api/auth/csrf entrega o token, para
// nenhuma página protegida montar — e nenhuma escrita sair —
// sem sessão e token confirmados. Erro de rede/5xx na abertura
// e falha do /csrf com a sessão confirmada viram estado de erro
// recuperável, nunca retorno silencioso ao anônimo.
//
// O callback de 401 do apiClient (E4.1) é ligado aqui: um 401 em
// operação protegida no meio do uso limpa o token e volta ao
// anônimo com o aviso de sessão expirada preparado para a tela
// de login (E4.3). Login incorreto, /me anônimo e logout 401 não
// disparam o callback (rotas /api/auth/* ficam de fora no
// cliente), e 403 não encerra a sessão.
export function useAuthSession(): AuthSession {
  const [estado, setEstado] = useState<AuthSessionState>({
    status: 'carregando',
  })
  const tentativaRef = useRef(0)

  // Devolve o cancelamento da tentativa, no padrão dos hooks de
  // carga existentes: o efeito retorna esta função como cleanup
  // (também cobre o ciclo duplo do StrictMode em dev).
  const inicializar = useCallback(() => {
    let cancelado = false
    const tentativa = ++tentativaRef.current
    const vigente = () =>
      !cancelado && tentativaRef.current === tentativa

    void (async () => {
      let usuario: Usuario
      try {
        usuario = await apiGet<Usuario>('/api/auth/me')
      } catch (error: unknown) {
        if (!vigente()) return
        if (isHttpError(error) && error.status === 401) {
          clearCsrfToken()
          setEstado({ status: 'anonimo', avisoSessaoExpirada: false })
          return
        }
        setEstado({
          status: 'erro',
          mensagem:
            'Não foi possível verificar a sua sessão. ' +
            'Confira se a API está em execução e tente novamente.',
        })
        return
      }

      try {
        await fetchCsrfToken()
      } catch (error: unknown) {
        if (!vigente()) return
        if (isHttpError(error) && error.status === 401) {
          // A sessão caiu entre o /me e o /csrf.
          clearCsrfToken()
          setEstado({ status: 'anonimo', avisoSessaoExpirada: true })
          return
        }
        // Sessão confirmada, token não: erro recuperável com
        // nova tentativa, sem fingir logout.
        setEstado({
          status: 'erro',
          mensagem:
            'A sua sessão foi confirmada, mas não foi possível ' +
            'preparar o acesso seguro. Tente novamente.',
        })
        return
      }

      if (!vigente()) return
      setEstado({ status: 'autenticado', usuario })
    })()

    return () => {
      cancelado = true
    }
  }, [])

  useEffect(() => inicializar(), [inicializar])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearCsrfToken()
      setEstado({ status: 'anonimo', avisoSessaoExpirada: true })
    })
    return () => setUnauthorizedHandler(null)
  }, [])

  const tentarNovamente = useCallback(() => {
    setEstado({ status: 'carregando' })
    inicializar()
  }, [inicializar])

  // Login (E4.3): POST /api/auth/login e, com a sessão
  // estabelecida no servidor, GET /api/auth/csrf antes de
  // liberar a área — a mesma ordem da restauração. Falha do
  // /csrf depois do login não volta ao formulário: a sessão já
  // existe, então vira o erro recuperável da abertura, cuja
  // nova tentativa refaz /me + /csrf. As falhas do próprio
  // login são mapeadas por status, sem exibir o corpo do
  // servidor (401 genérico, espelhando a falha uniforme).
  const entrar = useCallback(
    async (email: string, senha: string): Promise<LoginResultado> => {
      let usuario: Usuario
      try {
        usuario = await apiPost<Usuario, { email: string; senha: string }>(
          '/api/auth/login',
          { email, senha },
        )
      } catch (error: unknown) {
        if (isHttpError(error)) {
          if (error.status === 401) return { ok: false, tipo: 'credenciais' }
          if (error.status === 429) {
            return {
              ok: false,
              tipo: 'limite',
              retryAfterSeconds: error.retryAfterSeconds,
            }
          }
          if (error.status === 400) return { ok: false, tipo: 'formato' }
          return { ok: false, tipo: 'indisponivel' }
        }
        return { ok: false, tipo: 'rede' }
      }

      try {
        await fetchCsrfToken()
      } catch {
        setEstado({
          status: 'erro',
          mensagem:
            'A sua sessão foi confirmada, mas não foi possível ' +
            'preparar o acesso seguro. Tente novamente.',
        })
        return { ok: true }
      }

      setEstado({ status: 'autenticado', usuario })
      return { ok: true }
    },
    [],
  )

  // Logout (D-E4-5): 204 encerra; 401 significa que a sessão já
  // não existe no servidor, então também limpa o estado local.
  // Falha de rede/5xx preserva sessão e token — não fingir um
  // logout que o servidor não confirmou.
  const sair = useCallback(async (): Promise<boolean> => {
    try {
      await apiPost('/api/auth/logout', {})
    } catch (error: unknown) {
      if (!isHttpError(error) || error.status !== 401) {
        return false
      }
    }
    clearCsrfToken()
    setEstado({ status: 'anonimo', avisoSessaoExpirada: false })
    return true
  }, [])

  // Troca da própria senha (A2): POST autenticado com o token
  // antiforgery que o apiClient já envia nas escritas. No
  // sucesso o servidor renova o cookie da sessão
  // (RefreshSignInAsync), então o estado autenticado continua
  // sem novo login e sem buscar outro token: o antiforgery é
  // vinculado ao nome do usuário, que não muda. O 400 carrega
  // a mensagem da API para corrigir a tentativa; o 429 do
  // rate limiting da rota carrega a espera do Retry-After; o
  // 401 já disparou o callback central de sessão expirada.
  const trocarSenha = useCallback(
    async (
      senhaAtual: string,
      senhaNova: string,
    ): Promise<TrocarSenhaResultado> => {
      try {
        await apiPost<
          void,
          { senhaAtual: string; senhaNova: string }
        >('/api/auth/trocar-senha', { senhaAtual, senhaNova })
        return { ok: true }
      } catch (error: unknown) {
        if (isHttpError(error)) {
          if (error.status === 400) {
            return {
              ok: false,
              tipo: 'validacao',
              mensagem: error.message,
            }
          }
          if (error.status === 429) {
            return {
              ok: false,
              tipo: 'limite',
              retryAfterSeconds: error.retryAfterSeconds,
            }
          }
          if (error.status === 401) return { ok: false, tipo: 'sessao' }
          return { ok: false, tipo: 'indisponivel' }
        }
        return { ok: false, tipo: 'rede' }
      }
    },
    [],
  )

  return { estado, tentarNovamente, entrar, sair, trocarSenha }
}
