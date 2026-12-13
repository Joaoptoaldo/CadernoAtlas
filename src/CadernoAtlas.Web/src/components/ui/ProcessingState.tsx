interface ProcessingStateProps {
  message: string
  isActive: boolean
  ariaLabel?: string
}

export default function ProcessingState({
  message,
  isActive,
  ariaLabel,
}: ProcessingStateProps) {
  if (!isActive) return null

  return (
    <div
      className="d-flex align-items-center gap-2"
      role="status"
      aria-live="polite"
      aria-label={ariaLabel}
    >
      <div
        className="spinner-border spinner-border-sm text-primary"
        aria-hidden="true"
      />
      <span className="text-muted small">{message}</span>
    </div>
  )
}