import { useCallback, useEffect, useRef, useState } from 'react'
import {
  apiGet,
  clearCsrfToken,
  fetchCsrfToken,
  isHttpError,
  setUnauthorizedHandler,
} from '../../apiClient'
import type { AuthSessionState, Usuario } from './authTypes'

export interface AuthSession {
  estado: AuthSessionState
  tentarNovamente: () => void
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

  return { estado, tentarNovamente }
}
