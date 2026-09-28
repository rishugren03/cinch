import { describe, it, expect, beforeEach, vi } from 'vitest';
import { isResumeFileField, resolveResumeFile, resolveField } from '../../src/content/resolver';
import { verifyFill } from '../../src/content/verifier';
import type { FieldDescriptor } from '../../src/content/types';
import type { Profile } from '../../src/shared/schema';

const RESUME_B64 = btoa('%PDF-1.4 fake resume bytes');

const profile: Profile = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  resumeFileName: 'Ada_Lovelace_Resume.pdf',
  resumeMimeType: 'application/pdf',
  resumeBase64: RESUME_B64,
};

function fileDescriptor(overrides: Partial<FieldDescriptor> = {}): FieldDescriptor {
  const input = document.createElement('input');
  input.type = 'file';
  document.body.appendChild(input);
  return {
    id: 'field_resume',
    frameId: 0,
    element: input,
    type: 'file',
    labelText: 'Resume',
    placeholder: '',
    ariaLabel: '',
    autocompleteAttr: '',
    nameAttr: 'resume',
    idAttr: '',
    acceptAttr: '.pdf,.docx',
    nearbyText: 'Upload your resume',
    required: true,
    options: [],
    signature: 'sig',
    ...overrides,
  } as FieldDescriptor;
}

describe('Resume upload resolution', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.clearAllMocks();
  });

  it('recognises a resume file input', () => {
    expect(isResumeFileField(fileDescriptor(), profile)).toBe(true);
  });

  it('recognises a CV-labelled input', () => {
    const fd = fileDescriptor({ labelText: 'Upload your CV' });
    expect(isResumeFileField(fd, profile)).toBe(true);
  });

  it('ignores a cover letter input so a resume is never dropped in the wrong slot', () => {
    const fd = fileDescriptor({
      labelText: 'Cover Letter',
      nearbyText: 'Upload your cover letter',
      nameAttr: 'cover_letter',
    });
    expect(isResumeFileField(fd, profile)).toBe(false);
  });

  it('vetoes the match when a non-resume signal outranks the name attribute', () => {
    // nameAttr says "resume", but the visible label is a cover letter.
    const fd = fileDescriptor({ labelText: 'Cover Letter', nearbyText: '' });
    expect(isResumeFileField(fd, profile)).toBe(false);
  });

  it('ignores a profile photo input', () => {
    const fd = fileDescriptor({
      labelText: 'Profile Photo',
      nearbyText: '',
      acceptAttr: 'image/*',
    });
    expect(isResumeFileField(fd, profile)).toBe(false);
  });

  it('ignores file inputs when no resume is stored on the profile', () => {
    const bare: Profile = { firstName: 'Ada' };
    expect(isResumeFileField(fileDescriptor(), bare)).toBe(false);
  });

  it('resolves to the stored resume filename at full confidence', () => {
    const resolved = resolveResumeFile(fileDescriptor(), profile);
    expect(resolved).not.toBeNull();
    expect(resolved!.value).toBe('Ada_Lovelace_Resume.pdf');
    expect(resolved!.profileKey).toBe('resumeFileName');
    expect(resolved!.confidence).toBe(1.0);
  });

  it('wins over the LLM tier - resolveField never sends a resume to the model', async () => {
    const sendSpy = vi.spyOn(chrome.runtime, 'sendMessage');
    const resolved = await resolveField(fileDescriptor(), profile);
    expect(resolved!.value).toBe('Ada_Lovelace_Resume.pdf');
    expect(sendSpy).not.toHaveBeenCalled();
  });
});

describe('File filler + verifier', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  // jsdom does not implement DataTransfer, so the filler itself cannot run here.
  // The read-back half is exercised directly against an input that already has
  // a file attached, which is the state the filler leaves behind.
  function inputWithFile(name: string): HTMLInputElement {
    const input = document.createElement('input');
    input.type = 'file';
    const file = new File(['bytes'], name, { type: 'application/pdf' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    document.body.appendChild(input);
    return input;
  }

  it('verifyFill reads the attached filename from .files, not the fake .value path', () => {
    const input = inputWithFile('Ada_Lovelace_Resume.pdf');
    const fd = fileDescriptor({ element: input });

    // .value on a file input is a fake path, which is exactly why the old
    // read-back logic was unreliable.
    expect(input.value).toBe('');

    const verified = verifyFill(fd);
    expect(verified.success).toBe(true);
    expect(verified.actualValue).toBe('Ada_Lovelace_Resume.pdf');
  });

  it('reports failure for an empty file input', () => {
    const verified = verifyFill(fileDescriptor());
    expect(verified.success).toBe(false);
  });
});
