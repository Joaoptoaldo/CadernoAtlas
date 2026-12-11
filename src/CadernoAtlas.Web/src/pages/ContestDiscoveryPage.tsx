import ContestDiscoveryPanel from '../features/contest-discovery/ContestDiscoveryPanel'
import { useContestDiscoveries } from '../features/contest-discovery/useContestDiscoveries'

interface ContestDiscoveryPageProps {
  active: boolean
}

export default function ContestDiscoveryPage({ active }: ContestDiscoveryPageProps) {
  const discovery = useContestDiscoveries({ active })

  return (
    <div hidden={!active}>
      <section className="page-heading">
        <div>
          <h1>Descobrir concursos</h1>
          <p className="page-subtitle">
            Encontre oportunidades em um catálogo externo e consulte os dados e documentos de origem.
          </p>
        </div>
      </section>

      <ContestDiscoveryPanel {...discovery} />

      <footer className="page-footer">
        <span>Confira as informações nos canais oficiais antes de tomar decisões.</span>
        <span>CadernoAtlas <span className="footer-separator">·</span> Descoberta de concursos</span>
      </footer>
    </div>
  )
}
