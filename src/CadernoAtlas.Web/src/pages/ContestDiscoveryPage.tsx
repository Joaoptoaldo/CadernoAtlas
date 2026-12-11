import { useState } from 'react'
import ContestDiscoveryPanel from '../features/contest-discovery/ContestDiscoveryPanel'
import type { ConcursoDescoberto } from '../features/contest-discovery/contestDiscoveryTypes'
import type { ImportarConcursoDescobertoRequest } from '../features/contest-discovery/contestImportTypes'
import { useContestDiscoveries } from '../features/contest-discovery/useContestDiscoveries'
import { useContestImport } from '../features/contest-discovery/useContestImport'
import { useImportedContestOrigins } from '../features/contest-discovery/useImportedContestOrigins'

interface ContestDiscoveryPageProps {
  active: boolean
}

export default function ContestDiscoveryPage({ active }: ContestDiscoveryPageProps) {
  const discovery = useContestDiscoveries({ active })
  const contestImport = useContestImport()
  const [selectedContest, setSelectedContest] = useState<ConcursoDescoberto | null>(null)
  const importedOrigins = useImportedContestOrigins({ active })

  const selectionBlockReason =
    importedOrigins.state.status === 'error'
      ? 'Não foi possível verificar os concursos cadastrados. Tente novamente antes de importar.'
      : importedOrigins.state.status !== 'success'
        ? 'Verificando os concursos já cadastrados. Aguarde antes de iniciar uma importação.'
        : contestImport.isSubmitting
          ? 'A importação está em andamento. Aguarde antes de selecionar outro concurso.'
          : contestImport.isReconciling
            ? 'A consulta de reconciliação está em andamento. Aguarde antes de selecionar outro concurso.'
            : contestImport.state.status === 'uncertain' ||
                contestImport.state.status === 'conflict'
              ? 'A importação ainda precisa ser esclarecida. Consulte novamente antes de selecionar outro concurso.'
              : null

  function selectContest(concurso: ConcursoDescoberto): void {
    if (selectionBlockReason) return
    setSelectedContest(concurso)
  }

  function cancelImportReview(): void {
    if (selectionBlockReason) return

    if (selectedContest) {
      contestImport.dismissRecoverableState(
        selectedContest.identificadorExterno,
      )
    }

    setSelectedContest(null)
  }

  async function importContest(
    identificadorExterno: string,
    request: ImportarConcursoDescobertoRequest,
  ) {
    const concurso = await contestImport.importContest(
      identificadorExterno,
      request,
    )

    importedOrigins.registerImported(concurso)
    return concurso
  }

  async function reconcileImport() {
    const concurso = await contestImport.reconcile()

    if (concurso) {
      importedOrigins.registerImported(concurso)
    }

    return concurso
  }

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

      <ContestDiscoveryPanel
        {...discovery}
        selectedContest={selectedContest}
        importState={contestImport.state}
        isImportSubmitting={contestImport.isSubmitting}
        isReconciling={contestImport.isReconciling}
        selectionBlockReason={selectionBlockReason}
        importedIdentifiers={importedOrigins.importedIdentifiers}
        importedOriginsState={importedOrigins.state}
        onRetryImportedOrigins={importedOrigins.retry}
        onSelectContest={selectContest}
        onImport={importContest}
        onReconcile={reconcileImport}
        onCancelImport={cancelImportReview}
      />

      <footer className="page-footer">
        <span>Confira as informações nos canais oficiais antes de tomar decisões.</span>
        <span>CadernoAtlas <span className="footer-separator">·</span> Descoberta de concursos</span>
      </footer>
    </div>
  )
}
