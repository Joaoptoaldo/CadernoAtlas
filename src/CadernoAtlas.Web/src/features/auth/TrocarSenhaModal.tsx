import './trocar-senha.css'
import { useId, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import FieldError from '../../components/ui/FieldError'
import StatusMessage from '../../components/ui/StatusMessage'
import { useDialogFocus } from '../../components/ui/useDialogFocus'
import type { TrocarSenhaResultado } from './authTypes'

interface TrocarSenhaModalProps {
  open: boolean
  onFechar: () => void
  onTrocarSenha: (
    senhaAtual: string,
    senhaNova: string,
  ) => Promise<TrocarSenhaResultado>
}

interface ErroGeral {
  titulo: string
  descricao: string
}

function mensagemDoResultado(
  resultado: Extract<TrocarSenhaResultado, { ok: false }>,
): ErroGeral {
  switch (resultado.tipo) {
    case 'validacao':
      return {
        titulo: 'Não foi possível trocar a senha.',
        descricao: resultado.mensagem,
      }
    case 'limite': {
      const segundos = resultado.retryAfterSeconds
      if (segundos !== undefined && segundos > 0) {
        const minutos = Math.max(1, Math.ceil(segundos / 60))
        return {
          titulo: 'Muitas tentativas de troca de senha.',
          descricao:
            `Aguarde aproximadamente ${minutos} ` +
            `${minutos === 1 ? 'minuto' : 'minutos'} e tente novamente.`,
        }
      }
      return {
        titulo: 'Muitas tentativas de troca de senha.',
        descricao: 'Aguarde alguns minutos e tente novamente.',
      }
    }
    case 'rede':
      return {
        titulo: 'Não foi possível conectar à API.',
        descricao:
          'Confira se a API está em execução e tente novamente.',
      }
    case 'sessao':
    case 'indisponivel':
      return {
        titulo: 'Não foi possível trocar a senha agora.',
        descricao: 'Tente novamente em instantes.',
      }
  }
}

// Troca da própria senha (A2): diálogo modal acessível nos
// padrões da Fase 4 — foco inicial na senha atual, contenção
// de Tab, Escape para fechar e foco restaurado ao botão que
// abriu. Senha atual, nova e confirmação; a confirmação só
// existe na interface e nunca é enviada. Todas as senhas são
// limpas após falha e após sucesso. Não há recuperação aqui:
// quem não conhece a senha atual não troca por esta tela.
export default function TrocarSenhaModal({
  open,
  onFechar,
  onTrocarSenha,
}: TrocarSenhaModalProps) {
  const [senhaAtual, setSenhaAtual] = useState('')
  const [senhaNova, setSenhaNova] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [erroAtual, setErroAtual] = useState<string | null>(null)
  const [erroNova, setErroNova] = useState<string | null>(null)
  const [erroConfirmacao, setErroConfirmacao] =
    useState<string | null>(null)
  const [erroGeral, setErroGeral] = useState<ErroGeral | null>(null)
  const [sucesso, setSucesso] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const envioEmAndamentoRef = useRef(false)
  const modalRef = useRef<HTMLDivElement>(null)
  const senhaAtualRef = useRef<HTMLInputElement>(null)
  const fecharRef = useRef<HTMLButtonElement>(null)
  const tituloId = useId()
  const descricaoId = useId()

  useDialogFocus({
    active: open,
    containerRef: modalRef,
    initialFocusRef: sucesso ? fecharRef : senhaAtualRef,
    onEscape: onFechar,
    escapeDisabled: enviando,
    contentKey: sucesso ? 'sucesso' : 'formulario',
  })

  if (!open) return null

  function limparSenhas() {
    setSenhaAtual('')
    setSenhaNova('')
    setConfirmacao('')
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault()
    if (envioEmAndamentoRef.current) return

    const novoErroAtual =
      senhaAtual === '' ? 'Informe a senha atual.' : null
    const novoErroNova =
      senhaNova === ''
        ? 'Informe a nova senha.'
        : senhaNova === senhaAtual
          ? 'A nova senha deve ser diferente da atual.'
          : null
    const novoErroConfirmacao =
      confirmacao === ''
        ? 'Confirme a nova senha.'
        : confirmacao !== senhaNova
          ? 'A confirmação não confere com a nova senha.'
          : null
    setErroAtual(novoErroAtual)
    setErroNova(novoErroNova)
    setErroConfirmacao(novoErroConfirmacao)
    if (novoErroAtual || novoErroNova || novoErroConfirmacao) return

    envioEmAndamentoRef.current = true
    setEnviando(true)
    setErroGeral(null)
    try {
      const resultado = await onTrocarSenha(senhaAtual, senhaNova)
      limparSenhas()
      if (resultado.ok) {
        setSucesso(true)
      } else {
        setErroGeral(mensagemDoResultado(resultado))
      }
    } finally {
      envioEmAndamentoRef.current = false
      setEnviando(false)
    }
  }

  const modal = (
    <>
      <div className="modal-backdrop fade show" aria-hidden="true" />
      <div
        ref={modalRef}
        className="modal fade show d-block"
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        aria-describedby={descricaoId}
        aria-busy={enviando || undefined}
        tabIndex={-1}
      >
        <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable">
          <div className="modal-content">
            <div className="modal-header">
              <h2 id={tituloId} className="modal-title h5">
                Trocar senha
              </h2>
              <button
                type="button"
                className="btn-close"
                aria-label="Fechar"
                onClick={onFechar}
                disabled={enviando}
              />
            </div>

            {sucesso ? (
              <>
                <div className="modal-body">
                  <div className="alert alert-success" role="status">
                    <strong>Senha alterada.</strong>
                    <p id={descricaoId} className="trocar-senha-sucesso">
                      A sua sessão continua ativa. Use a nova senha
                      no próximo login.
                    </p>
                  </div>
                </div>
                <div className="modal-footer">
                  <button
                    ref={fecharRef}
                    type="button"
                    className="button button-primary"
                    onClick={onFechar}
                  >
                    Concluir
                  </button>
                </div>
              </>
            ) : (
              <form noValidate onSubmit={handleSubmit}>
                <div className="modal-body">
                  <p id={descricaoId} className="trocar-senha-intro">
                    Informe a senha atual e escolha uma nova senha.
                    A sua sessão continua ativa após a troca.
                  </p>

                  {erroGeral && (
                    <StatusMessage
                      title={erroGeral.titulo}
                      description={erroGeral.descricao}
                    />
                  )}

                  <div className="trocar-senha-form">
                    <div className="form-field">
                      <label htmlFor="trocar-senha-atual">
                        Senha atual
                      </label>
                      <input
                        ref={senhaAtualRef}
                        id="trocar-senha-atual"
                        type="password"
                        autoComplete="current-password"
                        required
                        disabled={enviando}
                        value={senhaAtual}
                        onChange={(event) => {
                          setSenhaAtual(event.target.value)
                          setErroAtual(null)
                        }}
                        className={`form-control ${erroAtual ? 'is-invalid' : ''}`}
                        aria-invalid={erroAtual ? 'true' : 'false'}
                        aria-describedby={
                          erroAtual
                            ? 'trocar-senha-atual-erro'
                            : undefined
                        }
                      />
                      {erroAtual && (
                        <FieldError
                          id="trocar-senha-atual-erro"
                          message={erroAtual}
                        />
                      )}
                    </div>

                    <div className="form-field">
                      <label htmlFor="trocar-senha-nova">
                        Nova senha
                      </label>
                      <input
                        id="trocar-senha-nova"
                        type="password"
                        autoComplete="new-password"
                        required
                        disabled={enviando}
                        value={senhaNova}
                        onChange={(event) => {
                          setSenhaNova(event.target.value)
                          setErroNova(null)
                        }}
                        className={`form-control ${erroNova ? 'is-invalid' : ''}`}
                        aria-invalid={erroNova ? 'true' : 'false'}
                        aria-describedby={
                          erroNova ? 'trocar-senha-nova-erro' : undefined
                        }
                      />
                      {erroNova && (
                        <FieldError
                          id="trocar-senha-nova-erro"
                          message={erroNova}
                        />
                      )}
                    </div>

                    <div className="form-field">
                      <label htmlFor="trocar-senha-confirmacao">
                        Confirmar nova senha
                      </label>
                      <input
                        id="trocar-senha-confirmacao"
                        type="password"
                        autoComplete="new-password"
                        required
                        disabled={enviando}
                        value={confirmacao}
                        onChange={(event) => {
                          setConfirmacao(event.target.value)
                          setErroConfirmacao(null)
                        }}
                        className={`form-control ${erroConfirmacao ? 'is-invalid' : ''}`}
                        aria-invalid={
                          erroConfirmacao ? 'true' : 'false'
                        }
                        aria-describedby={
                          erroConfirmacao
                            ? 'trocar-senha-confirmacao-erro'
                            : undefined
                        }
                      />
                      {erroConfirmacao && (
                        <FieldError
                          id="trocar-senha-confirmacao-erro"
                          message={erroConfirmacao}
                        />
                      )}
                    </div>
                  </div>
                </div>
                <div className="modal-footer">
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={onFechar}
                    disabled={enviando}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="button button-primary"
                    disabled={enviando}
                  >
                    {enviando ? 'Alterando...' : 'Alterar senha'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </>
  )

  return createPortal(modal, document.body)
}
