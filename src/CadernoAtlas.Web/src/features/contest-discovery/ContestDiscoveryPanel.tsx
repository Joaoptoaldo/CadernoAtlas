import EmptyState from '../../components/ui/EmptyState'
import StatusMessage from '../../components/ui/StatusMessage'
import type {
  ConcursoDescoberto,
  ContestDiscoveryFilters,
  ContestDiscoveryLoadState,
} from './contestDiscoveryTypes'

interface ContestDiscoveryPanelProps {
  filters: ContestDiscoveryFilters
  state: ContestDiscoveryLoadState
  updateFilter: (field: keyof ContestDiscoveryFilters, value: string) => void
  search: () => void
  clearFilters: () => void
  goToPage: (page: number) => void
  retry: () => void
}

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  maximumFractionDigits: 2,
})

const numberFormatter = new Intl.NumberFormat('pt-BR')

function formatDate(value: string | null): string {
  if (!value) return 'Não informada'

  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return 'Não informada'

  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' }).format(date)
}

function formatDateTime(value: string | null): string {
  if (!value) return 'Não informado'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Não informado'

  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date)
}

function formatCurrencyRange(minimum: number | null, maximum: number | null): string {
  if (minimum === null && maximum === null) return 'Não informado'
  if (minimum !== null && maximum !== null) {
    if (minimum === maximum) return currencyFormatter.format(minimum)
    return `${currencyFormatter.format(minimum)} a ${currencyFormatter.format(maximum)}`
  }
  if (minimum !== null) return `A partir de ${currencyFormatter.format(minimum)}`
  return `Até ${currencyFormatter.format(maximum as number)}`
}

function formatVacancies(concurso: ConcursoDescoberto): string {
  const vacancies = concurso.vagas === null
    ? 'Não informado'
    : `${numberFormatter.format(concurso.vagas)} ${concurso.vagas === 1 ? 'vaga' : 'vagas'}`

  return concurso.cadastroReserva ? `${vacancies} · Cadastro reserva` : vacancies
}

function formatLevels(levels: string[]): string {
  if (levels.length === 0) return 'Não informado'

  const labels: Record<string, string> = {
    fundamental: 'Fundamental',
    medio: 'Médio',
    tecnico: 'Técnico',
    superior: 'Superior',
  }

  return levels.map((level) => labels[level.toLowerCase()] ?? level).join(', ')
}

function formatRegistrationPeriod(start: string | null, end: string | null): string {
  if (!start && !end) return 'Não informada'
  if (start && end) return `${formatDate(start)} a ${formatDate(end)}`
  if (start) return `A partir de ${formatDate(start)}`
  return `Até ${formatDate(end)}`
}

function formatLocation(concurso: ConcursoDescoberto): string {
  if (concurso.cidade && concurso.uf) return `${concurso.cidade}, ${concurso.uf}`
  return concurso.cidade ?? concurso.uf ?? 'Localidade não informada'
}

function ConcursoCard({ concurso }: { concurso: ConcursoDescoberto }) {
  return (
    <article className="contest-discovery-card">
      <div className="contest-discovery-card-heading">
        <div>
          <h3>{concurso.orgao}</h3>
          <p className="contest-discovery-location">
            {[concurso.esfera, formatLocation(concurso)].filter(Boolean).join(' · ')}
          </p>
        </div>
        {concurso.banca && <span className="contest-discovery-bank">{concurso.banca}</span>}
      </div>

      <dl className="contest-discovery-details">
        <div>
          <dt>Vagas</dt>
          <dd>{formatVacancies(concurso)}</dd>
        </div>
        <div>
          <dt>Remuneração</dt>
          <dd>{formatCurrencyRange(concurso.salarioMinimo, concurso.salarioMaximo)}</dd>
        </div>
        <div>
          <dt>Taxa de inscrição</dt>
          <dd>{formatCurrencyRange(concurso.taxaMinima, concurso.taxaMaxima)}</dd>
        </div>
        <div>
          <dt>Escolaridade</dt>
          <dd>{formatLevels(concurso.niveis)}</dd>
        </div>
        <div>
          <dt>Inscrições</dt>
          <dd>{formatRegistrationPeriod(concurso.dataInicioInscricoes, concurso.dataFimInscricoes)}</dd>
        </div>
        <div>
          <dt>Data da prova</dt>
          <dd>{formatDate(concurso.dataProva)}</dd>
        </div>
        <div>
          <dt>Conferido em</dt>
          <dd>{formatDate(concurso.conferidoEm)}</dd>
        </div>
      </dl>

      {(concurso.urlOrigem || concurso.urlEditalOuPaginaOficial) && (
        <div className="contest-discovery-links">
          {concurso.urlOrigem && (
            <a href={concurso.urlOrigem} target="_blank" rel="noreferrer">
              Abrir página de origem
            </a>
          )}
          {concurso.urlEditalOuPaginaOficial && (
            <a href={concurso.urlEditalOuPaginaOficial} target="_blank" rel="noreferrer">
              Consultar edital ou página oficial
            </a>
          )}
        </div>
      )}
    </article>
  )
}

export default function ContestDiscoveryPanel({
  filters,
  state,
  updateFilter,
  search,
  clearFilters,
  goToPage,
  retry,
}: ContestDiscoveryPanelProps) {
  const hasFilters = Object.values(filters).some((value) => value.trim().length > 0)

  return (
    <section className="panel contest-discovery-panel" aria-labelledby="contest-discovery-panel-title">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">CATÁLOGO EXTERNO</p>
          <h2 id="contest-discovery-panel-title">Concursos encontrados</h2>
          <p className="panel-description">
            Consulte oportunidades publicadas na fonte externa. A busca não cadastra concursos no CadernoAtlas.
          </p>
        </div>
      </div>

      <form
        className="contest-discovery-filters"
        aria-label="Filtros de concursos"
        onSubmit={(event) => {
          event.preventDefault()
          search()
        }}
      >
        <label className="form-field" htmlFor="contest-filter-term">
          Termo
          <input
            className="form-control"
            id="contest-filter-term"
            type="search"
            maxLength={100}
            placeholder="Órgão, cidade ou palavra-chave"
            value={filters.termo}
            onChange={(event) => updateFilter('termo', event.target.value)}
          />
        </label>
        <label className="form-field" htmlFor="contest-filter-uf">
          UF
          <input
            className="form-control"
            id="contest-filter-uf"
            type="text"
            maxLength={2}
            placeholder="Ex.: RS"
            value={filters.uf}
            onChange={(event) => updateFilter('uf', event.target.value.toUpperCase())}
          />
        </label>
        <label className="form-field" htmlFor="contest-filter-bank">
          Banca
          <input
            className="form-control"
            id="contest-filter-bank"
            type="text"
            maxLength={100}
            placeholder="Nome da banca"
            value={filters.banca}
            onChange={(event) => updateFilter('banca', event.target.value)}
          />
        </label>
        <label className="form-field" htmlFor="contest-filter-level">
          Escolaridade
          <select
            className="form-select"
            id="contest-filter-level"
            value={filters.escolaridade}
            onChange={(event) => updateFilter('escolaridade', event.target.value)}
          >
            <option value="">Todas</option>
            <option value="fundamental">Fundamental</option>
            <option value="medio">Médio</option>
            <option value="tecnico">Técnico</option>
            <option value="superior">Superior</option>
          </select>
        </label>
        <div className="contest-discovery-filter-actions">
          <button className="button button-primary" type="submit">Buscar concursos</button>
          {hasFilters && (
            <button className="button button-secondary" type="button" onClick={clearFilters}>
              Limpar filtros
            </button>
          )}
        </div>
      </form>

      {state.status === 'loading' && (
        <div className="contest-discovery-loading" role="status">
          <span className="planning-spinner" aria-hidden="true" />
          <span>Consultando o catálogo de concursos…</span>
        </div>
      )}

      {(state.status === 'error' || state.status === 'unavailable') && (
        <StatusMessage
          title={state.status === 'unavailable'
            ? 'Catálogo externo indisponível'
            : 'Não foi possível consultar os concursos'}
          description={state.error}
          onRetry={retry}
          variant={state.status === 'unavailable' ? 'warning' : 'danger'}
        />
      )}

      {state.status === 'success' && (
        <>
          <section className="contest-discovery-source" aria-label="Metadados da fonte externa">
            <div className="contest-discovery-source-heading">
              <strong>Fonte dos dados: {state.data.metadados.fonte}</strong>
              <span>{numberFormatter.format(state.data.totalFiltrado)} resultados</span>
            </div>
            <p>{state.data.metadados.atribuicao}</p>
            <div className="contest-discovery-source-meta">
              <span>Licença: {state.data.metadados.licenca}</span>
              <span>Total informado pela fonte: {numberFormatter.format(state.data.metadados.totalInformado)}</span>
              <span>Referência: {formatDate(state.data.metadados.dataReferencia)}</span>
              <span>Atualizado em: {formatDateTime(state.data.metadados.atualizadoEm)}</span>
              {state.data.metadados.urlFonte && (
                <a href={state.data.metadados.urlFonte} target="_blank" rel="noreferrer">Site da fonte</a>
              )}
              {state.data.metadados.urlLicenca && (
                <a href={state.data.metadados.urlLicenca} target="_blank" rel="noreferrer">Consultar licença</a>
              )}
            </div>
          </section>

          {state.data.concursos.length === 0 ? (
            <EmptyState
              title="Nenhum concurso encontrado"
              description="Não há resultados para os filtros informados. Ajuste os critérios e faça uma nova busca."
              icon="empty"
            />
          ) : (
            <section className="contest-discovery-list" aria-label="Resultados da descoberta de concursos">
              {state.data.concursos.map((concurso) => (
                <ConcursoCard key={concurso.identificadorExterno} concurso={concurso} />
              ))}
            </section>
          )}

          {state.data.totalPaginas > 1 && (
            <nav className="contest-discovery-pagination" aria-label="Paginação dos concursos">
              <button
                className="button button-secondary"
                type="button"
                disabled={state.data.pagina <= 1}
                onClick={() => goToPage(state.data.pagina - 1)}
              >
                Anterior
              </button>
              <span>Página {state.data.pagina} de {state.data.totalPaginas}</span>
              <button
                className="button button-secondary"
                type="button"
                disabled={state.data.pagina >= state.data.totalPaginas}
                onClick={() => goToPage(state.data.pagina + 1)}
              >
                Próxima
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  )
}
