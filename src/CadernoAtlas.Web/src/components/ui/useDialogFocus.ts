import { useLayoutEffect, useRef, type RefObject } from 'react'

const focusableSelector = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

function isRestorable(element: HTMLElement | null): element is HTMLElement {
  return Boolean(
    element &&
    element.isConnected &&
    !element.hasAttribute('disabled') &&
    !element.closest('[aria-hidden="true"]')
  )
}

interface UseDialogFocusOptions {
  /** Diálogo presente/ativo; quando false, nada é gerenciado. */
  active: boolean
  /** Elemento raiz do diálogo (recebe foco se não houver focável). */
  containerRef: RefObject<HTMLElement | null>
  /**
   * Alvo do foco inicial. Sem ele, o primeiro elemento focável do diálogo;
   * sem focáveis, o próprio container (que deve ter tabIndex={-1}).
   */
  initialFocusRef?: RefObject<HTMLElement | null>
  /** Chamado no Escape quando `escapeDisabled` é false. */
  onEscape?: () => void
  /** Escape ignorado (operação em andamento, confirmação aninhada aberta). */
  escapeDisabled?: boolean
  /**
   * Chave de estado do conteúdo (ex.: carregando/erro/edição). Quando muda e
   * o foco ficou fora do diálogo (elemento removido), o foco volta para dentro.
   */
  contentKey?: string
  /**
   * Diálogo aninhado aberto por cima: suspende contenção e Escape sem
   * restaurar o foco (o diálogo de cima gerencia o próprio ciclo).
   */
  suspended?: boolean
}

/**
 * Gerenciamento de foco de diálogo modal: foco inicial ao abrir, contenção de
 * Tab/Shift+Tab, Escape opcional e restauração do foco ao elemento que abriu
 * o diálogo, quando ele ainda existe e pode receber foco.
 */
export function useDialogFocus({
  active,
  containerRef,
  initialFocusRef,
  onEscape,
  escapeDisabled = false,
  contentKey,
  suspended = false,
}: UseDialogFocusOptions) {
  const previousActiveElement = useRef<HTMLElement | null>(null)
  const escapeRef = useRef({ onEscape, escapeDisabled })
  escapeRef.current = { onEscape, escapeDisabled: escapeDisabled || suspended }

  const focusInitial = () => {
    const container = containerRef.current
    if (!container) return
    const preferred = initialFocusRef?.current
    if (preferred && !preferred.hasAttribute('disabled')) {
      preferred.focus()
      return
    }
    const first = container.querySelector<HTMLElement>(focusableSelector)
    ;(first ?? container).focus()
  }

  // Foco inicial e restauração: uma vez por abertura do diálogo.
  useLayoutEffect(() => {
    if (!active) return

    if (!previousActiveElement.current && document.activeElement instanceof HTMLElement) {
      previousActiveElement.current = document.activeElement
    }
    focusInitial()

    return () => {
      const elementToRestore = previousActiveElement.current
      previousActiveElement.current = null
      if (isRestorable(elementToRestore)) {
        elementToRestore.focus()
      } else if (elementToRestore) {
        // Acionador removido (ex.: item excluído): foco determinístico no
        // conteúdo principal em vez de cair no body.
        document.querySelector<HTMLElement>('main[tabindex="-1"]')?.focus()
      }
    }
    // focusInitial lê refs estáveis; só a abertura deve disparar o efeito.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  // Troca de conteúdo (carregando → erro/visualização/edição): se o elemento
  // focado foi removido e o foco escapou do diálogo, traz de volta.
  useLayoutEffect(() => {
    if (!active || suspended || contentKey === undefined) return
    const container = containerRef.current
    if (!container) return
    if (!container.contains(document.activeElement) || document.activeElement === container) {
      focusInitial()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, contentKey, suspended])

  // Contenção de Tab e Escape.
  useLayoutEffect(() => {
    if (!active || suspended) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        const { onEscape: handleEscape, escapeDisabled: disabled } = escapeRef.current
        if (!handleEscape || disabled) return
        event.preventDefault()
        handleEscape()
        return
      }

      if (event.key !== 'Tab') return

      const container = containerRef.current
      if (!container) return

      const focusableElements = Array.from(
        container.querySelectorAll<HTMLElement>(focusableSelector)
      ).filter((element) => !element.closest('[aria-hidden="true"]'))

      if (focusableElements.length === 0) {
        event.preventDefault()
        container.focus()
        return
      }

      const firstElement = focusableElements[0]
      const lastElement = focusableElements[focusableElements.length - 1]
      const activeElement = document.activeElement

      if (event.shiftKey && (activeElement === firstElement || activeElement === container || !container.contains(activeElement))) {
        event.preventDefault()
        lastElement.focus()
      } else if (!event.shiftKey && (activeElement === lastElement || !container.contains(activeElement))) {
        event.preventDefault()
        firstElement.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [active, containerRef, suspended])
}
