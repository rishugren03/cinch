// ─────────────────────────────────────────────────────────────────────────────
// Radio Group & Checkbox Filler
// ─────────────────────────────────────────────────────────────────────────────

import { fuzzyMatch, pace } from './utils';
import { resolveLabel } from '../scanner';
import type { FillResult } from './text';

// Yes/No normalization
const YES_VALUES = new Set(['yes', 'true', 'y', '1', 'agree', 'accept']);
const NO_VALUES = new Set(['no', 'false', 'n', '0', 'disagree', 'decline', 'not applicable']);

function normYesNo(value: string): 'yes' | 'no' | null {
  const norm = value.toLowerCase().trim();
  if (YES_VALUES.has(norm)) return 'yes';
  if (NO_VALUES.has(norm)) return 'no';
  return null;
}

export async function fillRadioGroup(
  name: string,
  value: string,
  root: Document | ShadowRoot = document,
  humanPacing = true
): Promise<FillResult> {
  if (humanPacing) await pace(10, 40);

  const radios = Array.from(
    root.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${CSS.escape(name)}"]`)
  ).filter((r) => !r.disabled);

  if (!radios.length) return { success: false, actualValue: '', strategy: 'none' };

  // Get labels for each radio
  const labels = radios.map((r) => resolveLabel(r, root));

  // Try yes/no normalization
  const yesNo = normYesNo(value);
  if (yesNo) {
    const targetLabels = yesNo === 'yes' ? labels.filter((l) => normYesNo(l) === 'yes') : labels.filter((l) => normYesNo(l) === 'no');
    if (targetLabels.length > 0) {
      const idx = labels.indexOf(targetLabels[0]);
      if (idx >= 0) {
        radios[idx].click();
        radios[idx].dispatchEvent(new Event('change', { bubbles: true }));
        return { success: true, actualValue: radios[idx].value, strategy: 'yes-no' };
      }
    }
  }

  // Exact label match
  const exactIdx = labels.findIndex((l) => l.toLowerCase() === value.toLowerCase());
  if (exactIdx >= 0) {
    radios[exactIdx].click();
    radios[exactIdx].dispatchEvent(new Event('change', { bubbles: true }));
    return { success: true, actualValue: radios[exactIdx].value, strategy: 'exact-label' };
  }

  // Exact value match
  const exactValIdx = radios.findIndex((r) => r.value.toLowerCase() === value.toLowerCase());
  if (exactValIdx >= 0) {
    radios[exactValIdx].click();
    radios[exactValIdx].dispatchEvent(new Event('change', { bubbles: true }));
    return { success: true, actualValue: radios[exactValIdx].value, strategy: 'exact-value' };
  }

  // Fuzzy match
  const fuzzy = fuzzyMatch(value, labels);
  if (fuzzy && fuzzy.score > 0.6) {
    const idx = labels.indexOf(fuzzy.match);
    radios[idx].click();
    radios[idx].dispatchEvent(new Event('change', { bubbles: true }));
    return { success: true, actualValue: radios[idx].value, strategy: 'fuzzy' };
  }

  return { success: false, actualValue: '', strategy: 'none' };
}

export async function fillCheckbox(
  element: HTMLInputElement,
  value: string | boolean,
  humanPacing = true
): Promise<FillResult> {
  if (humanPacing) await pace(5, 20);

  let shouldCheck: boolean;
  if (typeof value === 'boolean') {
    shouldCheck = value;
  } else {
    const yesNo = normYesNo(value);
    shouldCheck = yesNo === 'yes' || yesNo === null; // Default to checking if unclear
  }

  if (element.checked !== shouldCheck) {
    element.click();
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }

  return { success: element.checked === shouldCheck, actualValue: String(element.checked), strategy: 'click' };
}

export async function fillRadioCheckboxField(
  element: HTMLInputElement,
  value: string | boolean
): Promise<FillResult> {
  if (element.type === 'radio') {
    const name = element.getAttribute('name');
    if (name) return fillRadioGroup(name, String(value));
    return { success: false, actualValue: '', strategy: 'none' };
  }
  return fillCheckbox(element, value);
}
