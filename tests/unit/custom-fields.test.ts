import { describe, it, expect } from 'vitest';
import { resolveByCustomField, resolveField } from '../../src/content/resolver';
import type { FieldDescriptor } from '../../src/content/types';
import type { Profile } from '../../src/shared/schema';

function fd(overrides: Partial<FieldDescriptor>): FieldDescriptor {
  return {
    id: 'f1',
    frameId: 0,
    type: 'text',
    labelText: '',
    placeholder: '',
    ariaLabel: '',
    autocompleteAttr: '',
    nameAttr: '',
    idAttr: '',
    nearbyText: '',
    required: false,
    options: [],
    signature: 'sig',
    ...overrides,
  } as FieldDescriptor;
}

const profile: Profile = {
  firstName: 'Jane',
  customFields: {
    'Preferred shift': 'Night shift (8pm - 4am)',
    'Do you have a valid work permit': 'Yes',
    'Years of experience with Python': '6',
  },
};

describe('Custom field resolution (Tier 2b)', () => {
  it('matches on the form field label', () => {
    const r = resolveByCustomField(fd({ labelText: 'Preferred shift' }), profile);
    expect(r!.value).toBe('Night shift (8pm - 4am)');
    expect(r!.source).toBe('custom');
    expect(r!.profileKey).toBe('customFields.Preferred shift');
  });

  it('matches against placeholder, aria-label and name attributes', () => {
    expect(resolveByCustomField(fd({ placeholder: 'Preferred shift' }), profile)!.value).toContain('Night shift');
    expect(resolveByCustomField(fd({ ariaLabel: 'Preferred shift' }), profile)!.value).toContain('Night shift');
    expect(resolveByCustomField(fd({ nameAttr: 'preferred_shift' }), profile)!.value).toContain('Night shift');
  });

  it('is case and punctuation insensitive', () => {
    const r = resolveByCustomField(fd({ labelText: 'PREFERRED-SHIFT (select one)' }), profile);
    expect(r!.value).toBe('Night shift (8pm - 4am)');
  });

  it('respects word boundaries instead of matching substrings', () => {
    // "visa"-style short keys must not match inside longer words
    const p: Profile = { customFields: { visa: 'Yes' } };
    expect(resolveByCustomField(fd({ labelText: 'Provide your advisor email' }), p)).toBeNull();
    expect(resolveByCustomField(fd({ labelText: 'Do you need a visa?' }), p)!.value).toBe('Yes');
  });

  it('prefers the longest matching label', () => {
    const p: Profile = { customFields: { shift: 'Any', 'Preferred shift': 'Night' } };
    const r = resolveByCustomField(fd({ labelText: 'Preferred shift' }), p);
    expect(r!.value).toBe('Night');
  });

  it('skips blank labels and blank values', () => {
    const p: Profile = { customFields: { 'Preferred shift': '', '': 'orphan' } };
    expect(resolveByCustomField(fd({ labelText: 'Preferred shift' }), p)).toBeNull();
  });

  it('returns null when there are no custom fields', () => {
    expect(resolveByCustomField(fd({ labelText: 'Preferred shift' }), { firstName: 'Jane' })).toBeNull();
  });

  it('does not override the resume upload path', async () => {
    const p: Profile = { customFields: { Resume: 'anything' }, resumeBase64: 'x', resumeFileName: 'r.pdf' };
    expect(resolveByCustomField(fd({ type: 'file', labelText: 'Resume' }), p)!.source).toBe('custom');
    // but Tier 0 wins in the full pipeline
    const full = await resolveField(fd({ type: 'file', labelText: 'Resume' }), p);
    expect(full!.source).toBe('keyword');
    expect(full!.value).toBe('r.pdf');
  });
});
