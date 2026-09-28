// ─────────────────────────────────────────────────────────────────────────────
// Native Select Filler with fuzzy matching
// ─────────────────────────────────────────────────────────────────────────────

import { fuzzyMatch, pace } from './utils';
import type { FillResult } from './text';

export { fillSelect as fillSelectField };
export async function fillSelect(
  element: HTMLSelectElement,
  value: string,
  humanPacing = true
): Promise<FillResult> {
  if (humanPacing) await pace(10, 40);

  const options = Array.from(element.options).filter((o) => !o.disabled && o.value !== '');
  const optionTexts = options.map((o) => o.text.trim());
  const optionValues = options.map((o) => o.value);

  // Try exact text match
  const exactTextIdx = optionTexts.findIndex(
    (t) => t.toLowerCase() === value.toLowerCase()
  );
  if (exactTextIdx >= 0) {
    element.value = options[exactTextIdx].value;
    element.dispatchEvent(new Event('change', { bubbles: true }));
    return { success: true, actualValue: element.value, strategy: 'exact-text' };
  }

  // Try exact value match
  const exactValIdx = optionValues.findIndex(
    (v) => v.toLowerCase() === value.toLowerCase()
  );
  if (exactValIdx >= 0) {
    element.value = optionValues[exactValIdx];
    element.dispatchEvent(new Event('change', { bubbles: true }));
    return { success: true, actualValue: element.value, strategy: 'exact-value' };
  }

  // Fuzzy match on text
  const fuzzyText = fuzzyMatch(value, optionTexts);
  if (fuzzyText && fuzzyText.score > 0.5) {
    const idx = optionTexts.indexOf(fuzzyText.match);
    element.value = options[idx].value;
    element.dispatchEvent(new Event('change', { bubbles: true }));
    return { success: true, actualValue: element.value, strategy: 'fuzzy-text' };
  }

  // Fuzzy match on value
  const fuzzyVal = fuzzyMatch(value, optionValues);
  if (fuzzyVal && fuzzyVal.score > 0.5) {
    element.value = fuzzyVal.match;
    element.dispatchEvent(new Event('change', { bubbles: true }));
    return { success: true, actualValue: element.value, strategy: 'fuzzy-value' };
  }

  return { success: false, actualValue: element.value, strategy: 'none' };
}
