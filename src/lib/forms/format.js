/** Custom forms: showing values as text. Pure. */

/** A calculated value as text: prefix, thousands separators, decimals, suffix. */
export function formatCalculated(field, value) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const c = field.config || {};
  const whole = ['table_rows', 'count_answered'].includes(c.operation);
  const d = whole ? 0 : Math.min(Math.max(c.decimals ?? 2, 0), 6);
  const n = Number(value).toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
  return [c.prefix, n, c.suffix].filter(Boolean).join(c.suffix === '%' ? '' : ' ').replace(/ %$/, '%');
}
