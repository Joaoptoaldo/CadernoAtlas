import { useRef, useState, type FormEvent } from 'react'
import type { ConcursoDescoberto } from './contestDiscoveryTypes'
import type {
  ConcursoResponse,
  ContestImportState,
  ImportarConcursoDescobertoRequest,
} from './contestImportTypes'

interface ContestImportFormProps {
  concurso: ConcursoDescoberto
  state: ContestImportState
  isSubmitting: boolean
  isReconciling: boolean
  onImport: (
    identificadorExterno: string,
    request: ImportarConcursoDescobertoRequest,
  ) => Promise<ConcursoResponse>
  onReconcile: () => Promise<ConcursoResponse | null>
  onCancel: () => void
}

type ImportField = keyof ImportarConcursoDescobertoRequest
type FieldErrors = Partial<Record<ImportField, string>>

function stateBelongsToContest(
  state: ContestImportState,
  identificadorExterno: string,
): boolean {
  if (state.status === 'idle') return false

  if (
    state.status === 'success' ||
    state.status === 'already-imported' ||
    state.status === 'reconciled'
  ) {
    return state.concurso.origensExternas.some(
      (origem) =>
        origem.codigoFonte === 'vagalix' &&
        origem.identificadorExterno === identificadorExterno,
    )
  }

  return state.identificadorExterno === identificadorExterno
}

function validate(
  values: ImportarConcursoDescobertoRequest,
): FieldErrors {
  const errors: FieldErrors = {}

  const nome = values.nome.trim()
  const orgao = values.orgao.trim()
  const banca = values.banca?.trim() ?? ''
  const numeroEdital = values.numeroEdital?.trim() ?? ''

  if (nome.length < 2 || nome.length > 150) {
    errors.nome = 'O nome deve possuir entre 2 e 150 caracteres.'
  }

  if (orgao.length < 2 || orgao.length > 150) {
    errors.orgao = 'O órgão deve possuir entre 2 e 150 caracteres.'
  }

  if (banca.length > 100) {
    errors.banca = 'A banca deve possuir no máximo 100 caracteres.'
  }

  if (numeroEdital.length > 50) {
    errors.numeroEdital = 'O número do edital deve possuir no máximo 50 caracteres.'
  }

  return errors
}

export default function ContestImportForm({
  concurso,
  state,
  isSubmitting,
  isReconciling,
  onImport,
  onReconcile,
  onCancel,
}: ContestImportFormProps) {
  const [values, setValues] = useState<ImportarConcursoDescobertoRequest>(() => ({
    nome: concurso.orgao,
    orgao: concurso.orgao,
    banca: concurso.banca ?? '',
    numeroEdital: '',
    dataPublicacao: '',
    dataProva: concurso.dataProva ?? '',
  }))

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [localSubmitting, setLocalSubmitting] = useState(false)
  const [localReconciling, setLocalReconciling] = useState(false)
  const submissionInProgressRef = useRef(false)

  const currentState = stateBelongsToContest(state, concurso.identificadorExterno)
    ? state
    : { status: 'idle' as const }

  const operationBusy =
    isSubmitting ||
    isReconciling ||
    localSubmitting ||
    localReconciling ||
    currentState.status === 'submitting'

  const reconciliationPending =
    currentState.status === 'uncertain' ||
    currentState.status === 'conflict'

  const completed =
    currentState.status === 'success' ||
    currentState.status === 'already-imported' ||
    currentState.status === 'reconciled'

  const fieldsDisabled =
    operationBusy ||
    reconciliationPending ||
    currentState.status === 'not-found' ||
    completed

  function updateField<K extends ImportField>(
    field: K,
    value: ImportarConcursoDescobertoRequest[K],
  ): void {
    setValues((previous) => ({ ...previous, [field]: value }))

    setFieldErrors((previous) => {
      if (!previous[field]) return previous

      const next = { ...previous }
      delete next[field]
      return next
    })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()

    if (submissionInProgressRef.current || fieldsDisabled) return

    const errors = validate(values)
    setFieldErrors(errors)

    if (Object.keys(errors).length > 0) return

    const request: ImportarConcursoDescobertoRequest = {
      nome: values.nome.trim(),
      orgao: values.orgao.trim(),
      banca: values.banca?.trim() || null,
      numeroEdital: values.numeroEdital?.trim() || null,
      dataPublicacao: values.dataPublicacao || null,
      dataProva: values.dataProva || null,
    }

    submissionInProgressRef.current = true
    setLocalSubmitting(true)

    try {
      await onImport(concurso.identificadorExterno, request)
    } catch {
      // O hook responsável pela importação controla o estado e a mensagem do erro.
    } finally {
      submissionInProgressRef.current = false
      setLocalSubmitting(false)
    }
  }

  async function handleReconcile(): Promise<void> {
    if (operationBusy || !reconciliationPending) return

    setLocalReconciling(true)

    try {
      await onReconcile()
    } catch {
      // O hook preserva o resultado incerto e registra a falha de reconciliação.
    } finally {
      setLocalReconciling(false)
    }
  }

  return (
    <section
      className="contest-import-form"
      aria-labelledby="contest-import-title"
    >
      <div className="contest-import-heading">
        <p className="eyebrow">REVISÃO DE DADOS EXTERNOS</p>
        <h2 id="contest-import-title">Revisar concurso</h2>
        <p>
          Confira os dados sugeridos pela fonte e corrija o cadastro
          antes de confirmar a importação.
        </p>
      </div>

      <section
        className="contest-import-source"
        aria-label="Informações fornecidas pela fonte"
      >
        <h3>Dados da fonte externa</h3>

        <dl>
          <div>
            <dt>Órgão</dt>
            <dd>{concurso.orgao}</dd>
          </div>
          <div>
            <dt>Banca</dt>
            <dd>{concurso.banca ?? 'Não informada'}</dd>
          </div>
          <div>
            <dt>Data da prova</dt>
            <dd>{concurso.dataProva ?? 'Não informada'}</dd>
          </div>
          <div>
            <dt>Identificador externo</dt>
            <dd>{concurso.identificadorExterno}</dd>
          </div>
        </dl>

        {concurso.urlEditalOuPaginaOficial && (
          <a
            href={concurso.urlEditalOuPaginaOficial}
            target="_blank"
            rel="noreferrer"
            aria-label={`Consultar edital ou página oficial de ${concurso.orgao} (abre em nova aba)`}
          >
            Consultar edital ou página oficial
          </a>
        )}
      </section>

      {completed && (
        <div className="contest-import-result" role="status">
          <strong>
            {currentState.status === 'already-imported'
              ? 'Este concurso já estava importado.'
              : currentState.status === 'reconciled'
                ? 'Cadastro localizado na base interna. A consulta confirmou o vínculo com a origem externa.'
              : 'Concurso importado com sucesso.'}
          </strong>
          <p>
            Cadastro interno #{currentState.concurso.id}.
          </p>
          <button
            className="button button-secondary"
            type="button"
            onClick={onCancel}
          >
            Fechar
          </button>
        </div>
      )}

      {reconciliationPending && (
        <div className="contest-import-uncertain" role="alert">
          <strong>Importação ainda não confirmada</strong>
          <p>{currentState.message}</p>

          {currentState.reconciliationError && (
            <p>{currentState.reconciliationError}</p>
          )}

          <button
            className="button button-primary"
            type="button"
            disabled={operationBusy}
            onClick={handleReconcile}
          >
            {operationBusy ? 'Consultando cadastro…' : 'Consultar novamente'}
          </button>
        </div>
      )}

      {currentState.status === 'submitting' && (
        <div role="status">
          Enviando importação…
        </div>
      )}

      {currentState.status === 'not-found' && (
        <div>
          <p className="form-error" role="alert">
            {currentState.message}
          </p>
          <button
            className="button button-secondary"
            type="button"
            onClick={onCancel}
          >
            Voltar
          </button>
        </div>
      )}

      {(currentState.status === 'validation-error' ||
        currentState.status === 'error') && (
        <p className="form-error" role="alert">
          {currentState.message}
        </p>
      )}

      {!completed && currentState.status !== 'not-found' && (
        <form
          className="contest-import-fields"
          aria-label="Formulário de revisão do concurso"
          onSubmit={handleSubmit}
          noValidate
        >
          <fieldset disabled={fieldsDisabled}>
            <legend>Dados que serão cadastrados internamente</legend>

            <div className="contest-import-grid">
              <div className="form-field">
                <label htmlFor="contest-import-name">Nome do concurso</label>
                <input
                  id="contest-import-name"
                  className={`form-control ${fieldErrors.nome ? 'is-invalid' : ''}`}
                  value={values.nome}
                  minLength={2}
                  maxLength={150}
                  required
                  aria-invalid={Boolean(fieldErrors.nome)}
                  aria-describedby={fieldErrors.nome ? 'contest-import-name-error contest-import-name-hint' : 'contest-import-name-hint'}
                  onChange={(event) => updateField('nome', event.target.value)}
                />
                {fieldErrors.nome && (
                  <span id="contest-import-name-error" className="form-error" role="alert">
                    {fieldErrors.nome}
                  </span>
                )}
                <small id="contest-import-name-hint">
                  A fonte não fornece um nome separado. O órgão foi utilizado
                  como sugestão inicial.
                </small>
              </div>

              <div className="form-field">
                <label htmlFor="contest-import-organ">Órgão</label>
                <input
                  id="contest-import-organ"
                  className={`form-control ${fieldErrors.orgao ? 'is-invalid' : ''}`}
                  value={values.orgao}
                  minLength={2}
                  maxLength={150}
                  required
                  aria-invalid={Boolean(fieldErrors.orgao)}
                  aria-describedby={fieldErrors.orgao ? 'contest-import-organ-error' : undefined}
                  onChange={(event) => updateField('orgao', event.target.value)}
                />
                {fieldErrors.orgao && (
                  <span id="contest-import-organ-error" className="form-error" role="alert">
                    {fieldErrors.orgao}
                  </span>
                )}
              </div>

              <div className="form-field">
                <label htmlFor="contest-import-bank">Banca (opcional)</label>
                <input
                  id="contest-import-bank"
                  className={`form-control ${fieldErrors.banca ? 'is-invalid' : ''}`}
                  value={values.banca ?? ''}
                  maxLength={100}
                  aria-invalid={Boolean(fieldErrors.banca)}
                  aria-describedby={fieldErrors.banca ? 'contest-import-bank-error' : undefined}
                  onChange={(event) => updateField('banca', event.target.value)}
                />
                {fieldErrors.banca && (
                  <span id="contest-import-bank-error" className="form-error" role="alert">
                    {fieldErrors.banca}
                  </span>
                )}
              </div>

              <div className="form-field">
                <label htmlFor="contest-import-notice">Número do edital (opcional)</label>
                <input
                  id="contest-import-notice"
                  className={`form-control ${fieldErrors.numeroEdital ? 'is-invalid' : ''}`}
                  value={values.numeroEdital ?? ''}
                  maxLength={50}
                  aria-invalid={Boolean(fieldErrors.numeroEdital)}
                  aria-describedby={fieldErrors.numeroEdital ? 'contest-import-notice-error' : undefined}
                  onChange={(event) => updateField('numeroEdital', event.target.value)}
                />
                {fieldErrors.numeroEdital && (
                  <span id="contest-import-notice-error" className="form-error" role="alert">
                    {fieldErrors.numeroEdital}
                  </span>
                )}
              </div>

              <div className="form-field">
                <label htmlFor="contest-import-publication">Data de publicação (opcional)</label>
                <input
                  id="contest-import-publication"
                  className="form-control"
                  type="date"
                  value={values.dataPublicacao ?? ''}
                  onChange={(event) => updateField('dataPublicacao', event.target.value)}
                />
              </div>

              <div className="form-field">
                <label htmlFor="contest-import-exam">Data da prova (opcional)</label>
                <input
                  id="contest-import-exam"
                  className="form-control"
                  type="date"
                  value={values.dataProva ?? ''}
                  onChange={(event) => updateField('dataProva', event.target.value)}
                />
              </div>
            </div>
          </fieldset>

          <p className="contest-import-confirmation-note">
            A importação criará um cadastro interno e vinculará a origem externa.
            Confira os campos antes de confirmar.
          </p>

          <div className="contest-import-actions">
            <button
              className="button button-secondary"
              type="button"
              disabled={operationBusy || reconciliationPending}
              onClick={onCancel}
            >
              Voltar
            </button>

            <button
              className="button button-primary"
              type="submit"
              disabled={operationBusy || reconciliationPending || completed}
            >
              {operationBusy ? 'Importando…' : 'Confirmar importação'}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}