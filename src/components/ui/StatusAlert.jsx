/**
 * Persistent inline status/alert container.
 * Always keeps its outer live-region element mounted in the DOM so assistive
 * technologies register the region before content is injected (WCAG 2.2 SC 4.1.3).
 */
export default function StatusAlert({
  role = 'alert',
  message = null,
  children = null,
  style,
  className,
  id,
}) {
  const ariaLive = role === 'alert' ? 'assertive' : 'polite';
  const hasContent = Boolean(message) || Boolean(children);

  return (
    <div
      id={id}
      role={role}
      aria-live={ariaLive}
      aria-atomic="true"
      className={className}
      style={hasContent ? style : { display: 'contents' }}
    >
      {hasContent ? (children || message) : null}
    </div>
  );
}
