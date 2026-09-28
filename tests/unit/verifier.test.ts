import { describe, it, expect, beforeEach } from 'vitest';
import { verifyAndRetry } from '../../src/content/verifier';
import type { FieldDescriptor } from '../../src/content/types';
import type { ResolvedField } from '../../src/shared/schema';

describe('Verifier Unit Tests', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('verifies filled value matches DOM element value', async () => {
    const input = document.createElement('input');
    input.type = 'text';
    input.value = 'Jane Doe';
    document.body.appendChild(input);

    const descriptors: FieldDescriptor[] = [
      {
        id: 'input-1',
        type: 'text',
        element: input,
        labelText: 'Name',
        signature: 'sig1',
      },
    ];

    const resolved: ResolvedField[] = [
      {
        fieldId: 'input-1',
        value: 'Jane Doe',
        confidence: 1.0,
        source: 'autocomplete',
        requiresApproval: false,
        fillStatus: 'filled',
      },
    ];

    const results = await verifyAndRetry(descriptors, resolved);
    expect(results).toHaveLength(1);
    expect(results[0].fillStatus).toBe('filled');
  });
});
