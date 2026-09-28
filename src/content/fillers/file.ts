// ─────────────────────────────────────────────────────────────────────────────
// File Upload Filler
// Rebuilds File from base64 and assigns via DataTransfer
// ─────────────────────────────────────────────────────────────────────────────

import { pace } from './utils';
import type { FillResult } from './text';

export { fillFileInput as fillFileUploadField };
export async function fillFileInput(
  element: HTMLInputElement,
  base64: string,
  filename: string,
  mimeType: string,
  humanPacing = true
): Promise<FillResult> {
  if (humanPacing) await pace(20, 60);

  try {
    // Decode base64 to Uint8Array
    const binaryStr = atob(base64);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mimeType });
    const file = new File([blob], filename, { type: mimeType });

    // Assign via DataTransfer
    const dt = new DataTransfer();
    dt.items.add(file);
    element.files = dt.files;
    element.dispatchEvent(new Event('change', { bubbles: true }));
    element.dispatchEvent(new Event('input', { bubbles: true }));

    return { success: true, actualValue: filename, strategy: 'data-transfer' };
  } catch (err) {
    // Try drag-drop zone
    try {
      const binaryStr = atob(base64);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: mimeType });
      const file = new File([blob], filename, { type: mimeType });
      const dt = new DataTransfer();
      dt.items.add(file);

      const target = element.closest('[class*="drop"], [class*="upload"], [data-testid*="upload"]') ?? element;
      target.dispatchEvent(new DragEvent('dragenter', { bubbles: true, dataTransfer: dt }));
      target.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: dt }));
      target.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt }));

      return { success: true, actualValue: filename, strategy: 'drag-drop' };
    } catch {
      return { success: false, actualValue: '', strategy: 'none' };
    }
  }
}
