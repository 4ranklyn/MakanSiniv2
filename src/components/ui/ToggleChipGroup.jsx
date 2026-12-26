/**
 * Accessible group of toggle chip buttons (WCAG 2.2 SC 1.3.1 / ARIA17 & SC 4.1.2 / G108).
 * Renders a role="group" container linked to its heading via aria-labelledby
 * and native <button type="button" aria-pressed={...}> chips.
 */
export default function ToggleChipGroup({
  labelId,
  options,
  isSelected,
  onSelect,
  containerStyle,
  getChipStyle,
}) {
  return (
    <div role="group" aria-labelledby={labelId} style={containerStyle}>
      {options.map((opt, idx) => {
        const selected = isSelected(opt);
        return (
          <button
            key={opt.key ?? opt.value ?? idx}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(opt)}
            style={getChipStyle(selected, opt)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
