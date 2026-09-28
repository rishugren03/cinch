// ─────────────────────────────────────────────────────────────────────────────
// Restores a previously uploaded resume into a native file input.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, type RefObject } from 'react';
import type { Profile } from './schema';

export function base64ToFile(base64: string, filename: string, mimeType?: string): File | null {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new File([bytes], filename, { type: mimeType || 'application/octet-stream' });
  } catch {
    return null;
  }
}

/**
 * A file input's `value` cannot be assigned, but a `File` can be attached
 * through a `DataTransfer`. Doing that makes the native control display the
 * stored resume instead of "No file chosen".
 */
export function useStoredResumeFile(
  inputRef: RefObject<HTMLInputElement>,
  profile: Profile | null
): void {
  const base64 = profile?.resumeBase64;
  const fileName = profile?.resumeFileName;
  const mimeType = profile?.resumeMimeType;

  useEffect(() => {
    const input = inputRef.current;
    if (!input || !base64 || !fileName) return;

    // Never clobber a file the user just chose in this session.
    if (input.files && input.files.length > 0) return;

    if (typeof DataTransfer === 'undefined' || typeof atob !== 'function') return;

    const file = base64ToFile(base64, fileName, mimeType);
    if (!file) return;

    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
  }, [inputRef, base64, fileName, mimeType]);
}
