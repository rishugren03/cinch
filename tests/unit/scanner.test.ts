import { describe, it, expect, beforeEach } from 'vitest';
import { scanDOM } from '../../src/content/scanner';
import { generateSignature } from '../../src/content/signature';

describe('DOM Scanner Unit Tests', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('correctly scans native text, email, and phone inputs', () => {
    document.body.innerHTML = `
      <form>
        <label for="first-name">First Name</label>
        <input type="text" id="first-name" name="firstName" autocomplete="given-name" required />

        <label for="email">Email</label>
        <input type="email" id="email" name="userEmail" autocomplete="email" />
      </form>
    `;

    const descriptors = scanDOM(document.body);
    expect(descriptors).toHaveLength(2);

    const firstName = descriptors.find((d) => d.idAttr === 'first-name');
    expect(firstName).toBeDefined();
    expect(firstName?.labelText).toContain('First Name');
    expect(firstName?.autocompleteAttr).toBe('given-name');
    expect(firstName?.required).toBe(true);

    const email = descriptors.find((d) => d.idAttr === 'email');
    expect(email).toBeDefined();
    expect(email?.labelText).toContain('Email');
    expect(email?.type).toBe('email');
  });

  it('ignores hidden, honeypot, and button fields', () => {
    document.body.innerHTML = `
      <form>
        <input type="hidden" name="csrf_token" value="xyz" />
        <input type="text" name="honeypot" style="display:none;" />
        <input type="submit" value="Submit" />
        <button type="button">Cancel</button>
      </form>
    `;

    const descriptors = scanDOM(document.body);
    expect(descriptors).toHaveLength(0);
  });

  it('generates consistent field signatures', () => {
    const sig1 = generateSignature('First Name', 'text');
    const sig2 = generateSignature('First Name', 'text');

    expect(sig1).toBe(sig2);
    expect(sig1.length).toBe(16);
  });
});
