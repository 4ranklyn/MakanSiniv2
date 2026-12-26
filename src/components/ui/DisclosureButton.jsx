/**
 * Accessible disclosure trigger button (WCAG 2.2 SC 4.1.2 / G108).
 * Exposes aria-expanded and binds aria-controls to the controlled panel ID.
 */
export default function DisclosureButton({
  id,
  expanded,
  controlsId,
  onClick,
  style,
  className,
  children,
}) {
  return (
    <button
      id={id}
      type="button"
      aria-expanded={Boolean(expanded)}
      aria-controls={controlsId}
      onClick={onClick}
      style={style}
      className={className}
    >
      {children}
    </button>
  );
}
