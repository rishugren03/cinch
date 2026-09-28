import { describe, it, expect } from 'vitest';
import { resolveFields } from '../../src/content/resolver';
import type { FieldDescriptor } from '../../src/content/types';
import type { Profile } from '../../src/shared/schema';

describe('Field Resolver Unit Tests', () => {
  const sampleProfile: Profile = {
    firstName: 'Jane',
    lastName: 'Doe',
    fullName: 'Jane Doe',
    email: 'jane.doe@example.com',
    phone: '+15550000000',
    currentCompany: 'Acme Inc',
    currentTitle: 'Senior Engineer',
  };

  it('resolves Tier 1 autocomplete attribute given-name', async () => {
    const inputEl = document.createElement('input');
    const descriptors: FieldDescriptor[] = [
      {
        id: 'fname-input',
        type: 'text',
        element: inputEl,
        labelText: 'First Name',
        autocompleteAttr: 'given-name',
        signature: 'sig_fname_12345678',
      },
    ];

    const resolved = await resolveFields(descriptors, sampleProfile, 'example.com');
    expect(resolved).toHaveLength(1);
    expect(resolved[0].value).toBe('Jane');
    expect(resolved[0].source).toBe('autocomplete');
    expect(resolved[0].confidence).toBe(1.0);
  });

  it('resolves Tier 2 keyword rules for email field', async () => {
    const inputEl = document.createElement('input');
    const descriptors: FieldDescriptor[] = [
      {
        id: 'email-input',
        type: 'email',
        element: inputEl,
        labelText: 'Email Address',
        name: 'user_email',
        signature: 'sig_email_12345678',
      },
    ];

    const resolved = await resolveFields(descriptors, sampleProfile, 'example.com');
    expect(resolved).toHaveLength(1);
    expect(resolved[0].value).toBe('jane.doe@example.com');
    expect(resolved[0].source).toBe('keyword');
    expect(resolved[0].confidence).toBeGreaterThanOrEqual(0.85);
  });
});
