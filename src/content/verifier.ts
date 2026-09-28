// ─────────────────────────────────────────────────────────────────────────────
// Verifier - reads back filled values and retries on failure
// ─────────────────────────────────────────────────────────────────────────────

import type { ResolvedField } from '../shared/schema';
import type { FieldDescriptor } from './types';

export interface VerifyResult {
  success: boolean;
  actualValue: string;
  ariaInvalid: boolean;
  validationMessage: string;
}

export function verifyFill(descriptor: FieldDescriptor): VerifyResult {
  const el = descriptor.element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
  if (!el) return { success: false, actualValue: '', ariaInvalid: false, validationMessage: '' };

  const ariaInvalid = el.getAttribute('aria-invalid') === 'true';
  const validationMessage = (el as HTMLInputElement).validationMessage ?? '';

  // Check for nearby validation messages
  const parent = el.closest('[class*="field"], [class*="form-group"], fieldset') ?? el.parentElement;
  let errorMsg = '';
  if (parent) {
    const errorEl = parent.querySelector('[class*="error"], [class*="invalid"], [aria-live="polite"], .field-error');
    if (errorEl && errorEl.textContent?.trim()) {
      errorMsg = errorEl.textContent.trim();
    }
  }

  // File inputs report their content through .files; .value is only a fake path.
  if (el instanceof HTMLInputElement && el.type === 'file') {
    const actualValue = el.files?.[0]?.name ?? '';
    return {
      success: actualValue !== '' && !ariaInvalid && !errorMsg,
      actualValue,
      ariaInvalid,
      validationMessage: validationMessage || errorMsg,
    };
  }

  let actualValue = '';
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    actualValue = el.value;
    if (el.type === 'checkbox' || el.type === 'radio') {
      actualValue = String((el as HTMLInputElement).checked);
    }
  } else if (el instanceof HTMLSelectElement) {
    actualValue = el.options[el.selectedIndex]?.text ?? el.value;
  } else {
    const elem = el as Element;
    actualValue = elem.getAttribute('aria-activedescendant') ?? elem.textContent?.trim() ?? '';
  }

  const success = actualValue !== '' && !ariaInvalid && !errorMsg;
  return {
    success,
    actualValue,
    ariaInvalid,
    validationMessage: validationMessage || errorMsg,
  };
}

export function updateFieldStatus(field: ResolvedField, result: VerifyResult): ResolvedField {
  if (result.success) {
    return { ...field, fillStatus: 'filled' };
  }
  return { ...field, fillStatus: 'needs_attention' };
}

export async function verifyAndRetry(
  descriptors: FieldDescriptor[],
  resolved: ResolvedField[]
): Promise<ResolvedField[]> {
  const updated: ResolvedField[] = [];

  for (const field of resolved) {
    const descriptor = descriptors.find((d) => d.id === field.fieldId);
    if (!descriptor) {
      updated.push(field);
      continue;
    }

    const verifyResult = verifyFill(descriptor);
    let updatedField = updateFieldStatus(field, verifyResult);

    // If readback failed, attempt retry with synthetic focus/blur/change dispatch.
    // File inputs are excluded: assigning .value on one throws InvalidStateError,
    // and a file can only be re-attached through a DataTransfer drop.
    const isFileInput = descriptor.type === 'file';
    if (!verifyResult.success && descriptor.element && !isFileInput) {
      try {
        const el = descriptor.element;
        el.dispatchEvent(new Event('focus', { bubbles: true }));
        if ('value' in el) {
          (el as HTMLInputElement).value = String(field.value);
        }
        el.dispatchEvent(new InputEvent('input', { bubbles: true, data: String(field.value) }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('blur', { bubbles: true }));

        const retryResult = verifyFill(descriptor);
        updatedField = updateFieldStatus(field, retryResult);
      } catch {
        // Keep initial status
      }
    }

    updated.push(updatedField);
  }

  return updated;
}
