// ─────────────────────────────────────────────────────────────────────────────
// Field Descriptor Types - shared between scanner, resolver, and fillers
// ─────────────────────────────────────────────────────────────────────────────

import type { FieldType } from '../shared/schema';

export interface FieldDescriptor {
  id: string;
  frameId: number;
  element?: Element; // Not serializable - only present in same-frame context
  type: FieldType;
  labelText: string;
  placeholder: string;
  ariaLabel: string;
  autocompleteAttr: string;
  nameAttr: string;
  idAttr: string;
  acceptAttr?: string;
  nearbyText: string;
  required: boolean;
  options: string[];
  groupingContainer?: string;
  signature: string;
  xpathSelector?: string;
  cssSelector?: string;
}
