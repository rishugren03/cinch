// ─────────────────────────────────────────────────────────────────────────────
// Date Filler - handles type=date, split selects, masked inputs
// ─────────────────────────────────────────────────────────────────────────────

import { fillText } from './text';
import { fillSelect } from './select';
import { pace } from './utils';
import type { FillResult } from './text';

interface ParsedDate {
  year: string;
  month: string;
  day: string;
}

function parseDate(value: string): ParsedDate | null {
  // Support formats: YYYY-MM-DD, YYYY-MM, YYYY, MM/DD/YYYY, MM-DD-YYYY
  const patterns = [
    /^(\d{4})-(\d{2})-(\d{2})$/,    // YYYY-MM-DD
    /^(\d{4})-(\d{2})$/,             // YYYY-MM
    /^(\d{4})$/,                      // YYYY
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, // MM/DD/YYYY
    /^(\d{1,2})-(\d{1,2})-(\d{4})$/, // MM-DD-YYYY
  ];

  for (const p of patterns) {
    const m = value.match(p);
    if (m) {
      if (p.source.startsWith('^(\\d{4})-(\\d{2})$')) {
        return { year: m[1], month: m[2], day: '01' };
      }
      if (p.source.startsWith('^(\\d{4})$')) {
        return { year: m[1], month: '01', day: '01' };
      }
      if (p.source.includes('d{4})$')) {
        // MM/DD/YYYY or MM-DD-YYYY
        return { year: m[3], month: m[1].padStart(2, '0'), day: m[2].padStart(2, '0') };
      }
      return { year: m[1], month: m[2], day: m[3] };
    }
  }
  return null;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export { fillDate as fillDateField };
export async function fillDate(
  element: HTMLInputElement | Element,
  value: string,
  humanPacing = true
): Promise<FillResult> {
  if (humanPacing) await pace(10, 40);

  const parsed = parseDate(value);
  if (!parsed) return { success: false, actualValue: '', strategy: 'none' };

  const el = element as HTMLInputElement;
  const type = el.getAttribute('type')?.toLowerCase();

  // type=date (expects YYYY-MM-DD)
  if (type === 'date') {
    const formatted = `${parsed.year}-${parsed.month}-${parsed.day}`;
    return fillText(el, formatted, false);
  }

  // Check for split selects (month, day, year in separate elements)
  const container = el.closest('[class*="date"], [class*="Date"], [data-testid*="date"]');
  if (container) {
    const selects = container.querySelectorAll<HTMLSelectElement>('select');
    if (selects.length >= 2) {
      let filled = 0;
      for (const sel of selects) {
        const opts = Array.from(sel.options).map((o) => o.text.toLowerCase());
        const firstOpt = opts[0] || '';

        // Detect which part this select represents
        if (firstOpt.includes('month') || opts.some((o) => MONTH_NAMES.map(m => m.toLowerCase()).includes(o))) {
          const monthName = MONTH_NAMES[parseInt(parsed.month) - 1];
          const result = await fillSelect(sel, monthName, false);
          if (!result.success) await fillSelect(sel, parsed.month, false);
          filled++;
        } else if (firstOpt.includes('day') || (opts.length > 0 && !isNaN(parseInt(opts[1])))) {
          await fillSelect(sel, String(parseInt(parsed.day)), false);
          filled++;
        } else if (firstOpt.includes('year') || (opts.length > 0 && opts[1]?.length === 4)) {
          await fillSelect(sel, parsed.year, false);
          filled++;
        }
      }
      if (filled > 0) return { success: true, actualValue: value, strategy: 'split-selects' };
    }
  }

  // Masked input - detect mask from placeholder/pattern
  const placeholder = el.getAttribute('placeholder') ?? '';
  const pattern = el.getAttribute('pattern') ?? '';
  const mask = placeholder || pattern;

  let formatted = value;
  if (mask.includes('MM') || mask.includes('mm')) {
    // MM/DD/YYYY or MM-DD-YYYY format
    const sep = mask.includes('/') ? '/' : '-';
    formatted = `${parsed.month}${sep}${parsed.day}${sep}${parsed.year}`;
  } else if (mask.includes('YYYY') || mask.includes('yyyy')) {
    formatted = `${parsed.year}-${parsed.month}-${parsed.day}`;
  }

  return fillText(el, formatted, false);
}
