import { describe, it, expect, beforeEach } from 'vitest';
import { fillTextField } from '../../src/content/fillers/text';
import { fillSelectField } from '../../src/content/fillers/select';
import { fillRadioCheckboxField } from '../../src/content/fillers/radio';

describe('Filler Modules Unit Tests', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('fills text input and dispatches input/change events', async () => {
    const input = document.createElement('input');
    input.type = 'text';
    document.body.appendChild(input);

    let changeEventFired = false;
    input.addEventListener('change', () => {
      changeEventFired = true;
    });

    await fillTextField(input, 'Hello World');
    expect(input.value).toBe('Hello World');
    expect(changeEventFired).toBe(true);
  });

  it('fills native select element with exact match', async () => {
    const select = document.createElement('select');
    select.innerHTML = `
      <option value="">Select degree</option>
      <option value="bs">Bachelor's Degree</option>
      <option value="ms">Master's Degree</option>
    `;
    document.body.appendChild(select);

    const result = await fillSelectField(select, "Bachelor's Degree");
    expect(result.success).toBe(true);
    expect(select.value).toBe('bs');
  });

  it('fills checkbox input by checking element', async () => {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    document.body.appendChild(checkbox);

    await fillRadioCheckboxField(checkbox, true);
    expect(checkbox.checked).toBe(true);
  });
});
