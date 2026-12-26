/**
 * Persistent visually-hidden ARIA live region.
 * Stays mounted in the DOM so screen readers reliably announce text updates
 * across view transitions (WCAG 2.2 SC 4.1.3 / ARIA22 / ARIA19).
 */
export default function LiveRegion({
  message = '',
  politeness = 'polite',
  atomic = true,
  id,
}) {
  const role = politeness === 'assertive' ? 'alert' : 'status';
  return (
    <div
      id={id}
      role={role}
      aria-live={politeness}
      aria-atomic={atomic ? 'true' : 'false'}
      className="sr-only"
    >
      {message}
    </div>
  );
}
