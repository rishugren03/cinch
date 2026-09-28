// ─────────────────────────────────────────────────────────────────────────────
// Signature generator for field descriptors
// signature = stable hash of normalized label + type + sorted options
// ─────────────────────────────────────────────────────────────────────────────

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function simpleHash(str: string): string {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash) ^ str.charCodeAt(i);
    hash = hash >>> 0; // Convert to unsigned 32-bit
  }
  return hash.toString(36);
}

export function generateSignature(
  labelText: string,
  type: string,
  options: string[] = []
): string {
  const normalizedLabel = normalizeText(labelText);
  const normalizedOptions = options.map(normalizeText).sort().join('|');
  const key = `${normalizedLabel}::${type}::${normalizedOptions}`;
  return simpleHash(key);
}

export function generateFieldId(element: Element): string {
  const id = element.id || element.getAttribute('name') || '';
  const tag = element.tagName.toLowerCase();
  const type = element.getAttribute('type') || '';
  const hash = simpleHash(`${tag}:${id}:${type}:${element.getAttribute('data-automation-id') || ''}`);
  return `field_${hash}`;
}
