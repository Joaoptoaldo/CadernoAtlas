import './login.css'
import { useRef, useState, type FormEvent } from 'react'
import FieldError from '../../components/ui/FieldError'
import StatusMessage from '../../components/ui/StatusMessage'
import type { LoginResultado } from './authTypes'

interface LoginPageProps {
  avisoSessaoExpirada: boolean
  onEntrar: (email: string, senha: string) => Promise<LoginResultado>
}

interface ErroGeral {
  titulo: string
  descricao: string
}

// Mensagens mapeadas por resultado, nunca pelo corpo do
// servidor: o 401 é genérico para não revelar se a conta
// existe ou está bloqueada, e o 429 exibe os minutos
// aproximados do Retry-After quando a API o informa
// (D-E4-3); sem espera válida, a mensagem é genérica e não
// há contagem regressiva.
function mensagemDoResultado(
  resultado: Extract<LoginResultado, { ok: false }>,
): ErroGeral {
  switch (resultado.tipo) {
    case 'credenciais':
      return {
        titulo: 'E-mail ou senha inválidos.',
        descricao: 'Confira os dados e tente novamente.',
      }
    case 'limite': {
      const segundos = resultado.retryAfterSeconds
      if (segundos !== undefined && segundos > 0) {
        const minutos = Math.max(1, Math.ceil(segundos / 60))
        return {
          titulo: 'Muitas tentativas de login.',
          descricao:
            `Aguarde aproximadamente ${minutos} ` +
            `${minutos === 1 ? 'minuto' : 'minutos'} e tente novamente.`,
        }
      }
      return {
        titulo: 'Muitas tentativas de login.',
        descricao: 'Aguarde alguns minutos e tente novamente.',
      }
    }
    case 'formato':
      return {
        titulo: 'Confira o e-mail informado.',
        descricao: 'O formato dos dados enviados não foi aceito.',
      }
    case 'rede':
      return {
        titulo: 'Não foi possível conectar à API.',
        descricao:
          'Confira se a API está em execução e tente novamente.',
      }
    case 'indisponivel':
      return {
        titulo: 'Não foi possível entrar agora.',
        descricao: 'Tente novamente em instantes.',
      }
  }
}

// Tela de login (E4.3): formulário acessível nos padrões da
// Fase 4 — labels associados, foco inicial no e-mail, erros de
// campo com FieldError e erro geral em role="alert". Sem link
// de cadastro nem de recuperação: não existem no servidor. A
// senha é limpa após qualquer falha; o e-mail é preservado.
export default function LoginPage({
  avisoSessaoExpirada,
  onEntrar,
}: LoginPageProps) {
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erroEmail, setErroEmail] = useState<string | null>(null)
  const [erroSenha, setErroSenha] = useState<string | null>(null)
  const [erroGeral, setErroGeral] = useState<ErroGeral | null>(null)
  const [enviando, setEnviando] = useState(false)
  const envioEmAndamentoRef = useRef(false)

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault()
    if (envioEmAndamentoRef.current) return

    const emailLimpo = email.trim()
    const novoErroEmail =
      emailLimpo === ''
        ? 'Informe o seu e-mail.'
        : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLimpo)
          ? null
          : 'Informe um e-mail válido.'
    const novoErroSenha = senha === '' ? 'Informe a sua senha.' : null
    setErroEmail(novoErroEmail)
    setErroSenha(novoErroSenha)
    if (novoErroEmail || novoErroSenha) return

    envioEmAndamentoRef.current = true
    setEnviando(true)
    setErroGeral(null)
    try {
      const resultado = await onEntrar(emailLimpo, senha)
      if (!resultado.ok) {
        setErroGeral(mensagemDoResultado(resultado))
        setSenha('')
      }
    } finally {
      envioEmAndamentoRef.current = false
      setEnviando(false)
    }
  }

  return (
    <section className="login-card" aria-labelledby="login-titulo">
      <h2 id="login-titulo">Entrar</h2>
      <p className="login-intro">
        Acesse com a sua conta para continuar.
      </p>

      {avisoSessaoExpirada && (
        <StatusMessage
          title="Sua sessão expirou. Entre novamente."
          description="A sessão anterior não é mais válida."
          variant="warning"
        />
      )}

      {erroGeral && (
        <StatusMessage
          title={erroGeral.titulo}
          description={erroGeral.descricao}
        />
      )}

      <form className="login-form" noValidate onSubmit={handleSubmit}>
        <div className="form-field">
          <label htmlFor="login-email">E-mail</label>
          <input
            id="login-email"
            type="email"
            autoComplete="username"
            autoFocus
            required
            disabled={enviando}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value)
              setErroEmail(null)
            }}
            className={`form-control ${erroEmail ? 'is-invalid' : ''}`}
            aria-invalid={erroEmail ? 'true' : 'false'}
            aria-describedby={erroEmail ? 'login-email-erro' : undefined}
          />
          {erroEmail && (
            <FieldError id="login-email-erro" message={erroEmail} />
          )}
        </div>

        <div className="form-field">
          <label htmlFor="login-senha">Senha</label>
          <input
            id="login-senha"
            type="password"
            autoComplete="current-password"
            required
            disabled={enviando}
            value={senha}
            onChange={(event) => {
              setSenha(event.target.value)
              setErroSenha(null)
            }}
            className={`form-control ${erroSenha ? 'is-invalid' : ''}`}
            aria-invalid={erroSenha ? 'true' : 'false'}
            aria-describedby={erroSenha ? 'login-senha-erro' : undefined}
          />
          {erroSenha && (
            <FieldError id="login-senha-erro" message={erroSenha} />
          )}
        </div>

        <button
          type="submit"
          className="button button-primary login-submit"
          disabled={enviando}
        >
          {enviando ? 'Entrando...' : 'Entrar'}
        </button>
      </form>
    </section>
  )
}
