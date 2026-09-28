// ─────────────────────────────────────────────────────────────────────────────
// Text / Textarea / Number / Email / URL / Tel Filler
// ─────────────────────────────────────────────────────────────────────────────

import { nativeSetValue, dispatchInputEvents, simulateTyping, pace } from './utils';

export interface FillResult {
  success: boolean;
  actualValue: string;
  strategy: string;
}

export { fillText as fillTextField };
export async function fillText(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string,
  humanPacing = true
): Promise<FillResult> {
  if (humanPacing) await pace(10, 40);

  // Strategy 1: native setter + events
  try {
    element.focus();
    nativeSetValue(element, value);
    dispatchInputEvents(element, value);
    if (element.value === value) {
      return { success: true, actualValue: element.value, strategy: 'native' };
    }
  } catch {
    // Fall through
  }

  if (humanPacing) await pace(10, 30);

  // Strategy 2: direct assignment + events
  try {
    element.focus();
    element.value = value;
    dispatchInputEvents(element, value);
    if (element.value === value) {
      return { success: true, actualValue: element.value, strategy: 'direct' };
    }
  } catch {
    // Fall through
  }

  // Strategy 3: simulate typing (for masked inputs)
  try {
    await simulateTyping(element, value);
    if (element.value.replace(/[^0-9a-z]/gi, '') === value.replace(/[^0-9a-z]/gi, '')) {
      return { success: true, actualValue: element.value, strategy: 'typing' };
    }
  } catch {
    // Fall through
  }

  return { success: false, actualValue: element.value, strategy: 'none' };
}

export async function fillPhone(
  element: HTMLInputElement,
  value: string,
  humanPacing = true
): Promise<FillResult> {
  // Clean phone: strip non-digits for masked inputs, keep full for others
  const cleaned = value.replace(/\D/g, '');
  if (humanPacing) await pace(10, 40);

  // Try with full value first
  const result1 = await fillText(element, value, false);
  if (result1.success) return result1;

  // Try with cleaned digits
  const result2 = await fillText(element, cleaned, false);
  if (result2.success) return result2;

  // Try formatted variations
  const formatted = cleaned.replace(/(\d{3})(\d{3})(\d{4})/, '($1) $2-$3');
  return fillText(element, formatted, false);
}
