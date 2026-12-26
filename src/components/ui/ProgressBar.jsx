/**
 * Accessible progress bar (WCAG 2.2 SC 4.1.2 / G108).
 * Exposes role="progressbar" with numeric bounds and localized aria-valuetext.
 */
export default function ProgressBar({
  value,
  min = 0,
  max = 100,
  label,
  valueText,
  trackStyle,
  fillStyle,
}) {
  const safeMax = Math.max(max, min + 1);
  const clamped = Math.min(Math.max(value, min), safeMax);
  const pct = ((clamped - min) / (safeMax - min)) * 100;

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={clamped}
      aria-valuetext={valueText}
      style={trackStyle}
    >
      <div
        style={{
          ...fillStyle,
          width: `${pct}%`,
        }}
      />
    </div>
  );
}
