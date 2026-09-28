// ─────────────────────────────────────────────────────────────────────────────
// DOM Scanner - universal field discovery
// Traverses DOM including open shadow roots and produces FieldDescriptors
// ─────────────────────────────────────────────────────────────────────────────

import type { FieldDescriptor } from './types';
import type { FieldType } from '../shared/schema';
import { generateSignature, generateFieldId, normalizeText } from './signature';

const IGNORED_INPUT_TYPES = new Set([
  'hidden', 'password', 'submit', 'reset', 'button', 'image', 'search',
]);

const HONEYPOT_PATTERNS = /honey|bot|trap|spam|_hp|autocomplete_off_|fax/i;

// ─── Label Resolution ────────────────────────────────────────────────────────

export function resolveLabel(element: Element, root: Document | ShadowRoot): string {
  // 1. aria-labelledby
  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy) {
    const texts = labelledBy.split(/\s+/).map((id) => {
      const el = root.getElementById ? root.getElementById(id) : (root as Document).getElementById(id);
      return el?.textContent?.trim() ?? '';
    });
    const text = texts.filter(Boolean).join(' ');
    if (text) return text;
  }

  // 2. <label for="id">
  const elId = element.id;
  if (elId) {
    const query = `label[for="${CSS.escape(elId)}"]`;
    const label = root.querySelector ? root.querySelector(query) : (root as Document).querySelector(query);
    if (label?.textContent?.trim()) return label.textContent.trim();
  }

  // 3. Wrapping <label>
  let parent = element.parentElement;
  while (parent) {
    if (parent.tagName === 'LABEL') {
      const text = getLabelTextExcluding(parent, element);
      if (text) return text;
    }
    parent = parent.parentElement;
  }

  // 4. aria-label
  const ariaLabel = element.getAttribute('aria-label');
  if (ariaLabel?.trim()) return ariaLabel.trim();

  // 5. Preceding text nodes / adjacent elements
  const preceding = getPrecedingText(element);
  if (preceding) return preceding;

  // 6. Legend in fieldset (for radio/checkbox groups)
  const legend = element.closest('fieldset')?.querySelector('legend');
  if (legend?.textContent?.trim()) return legend.textContent.trim();

  // 7. Placeholder as fallback
  return element.getAttribute('placeholder') ?? element.getAttribute('data-automation-id') ?? '';
}

function getLabelTextExcluding(label: Element, exclude: Element): string {
  const clone = label.cloneNode(true) as Element;
  const inputs = clone.querySelectorAll('input, select, textarea, button');
  inputs.forEach((el) => el.remove());
  return clone.textContent?.trim() ?? '';
}

function getPrecedingText(element: Element): string {
  // Check previous sibling text nodes and elements
  let sibling: Node | null = element.previousSibling;
  while (sibling) {
    if (sibling.nodeType === Node.TEXT_NODE) {
      const text = sibling.textContent?.trim();
      if (text) return text;
    } else if (sibling.nodeType === Node.ELEMENT_NODE) {
      const el = sibling as Element;
      const tag = el.tagName.toLowerCase();
      if (['label', 'span', 'div', 'p', 'legend', 'dt', 'th'].includes(tag)) {
        const text = el.textContent?.trim();
        if (text && text.length < 200) return text;
      }
      break;
    }
    sibling = sibling.previousSibling;
  }

  // Check parent's preceding text content
  const parent = element.parentElement;
  if (parent) {
    const parentPrev = parent.previousElementSibling;
    if (parentPrev) {
      const text = parentPrev.textContent?.trim();
      if (text && text.length < 200) return text;
    }
  }

  return '';
}

// ─── Field Type Detection ─────────────────────────────────────────────────────

function detectFieldType(element: Element): FieldType | null {
  const tag = element.tagName.toLowerCase();
  const inputType = element.getAttribute('type')?.toLowerCase() ?? '';
  const role = element.getAttribute('role')?.toLowerCase() ?? '';

  if (tag === 'input') {
    if (IGNORED_INPUT_TYPES.has(inputType)) return null;
    if (inputType === 'checkbox') return 'checkbox';
    if (inputType === 'radio') return 'radio';
    if (inputType === 'file') return 'file';
    if (inputType === 'number') return 'number';
    if (inputType === 'date') return 'date';
    if (inputType === 'email') return 'email';
    if (inputType === 'tel') return 'tel';
    if (inputType === 'url') return 'url';
    return 'text';
  }

  if (tag === 'textarea') return 'textarea';
  if (tag === 'select') return 'select';

  // Custom widget detection via ARIA roles
  if (role === 'combobox' || role === 'listbox') return 'combobox';
  if (role === 'radio') return 'radio';
  if (role === 'checkbox') return 'checkbox';

  // Div/span acting as combobox
  if (
    element.getAttribute('aria-haspopup') === 'listbox' ||
    element.getAttribute('aria-haspopup') === 'true'
  ) {
    return 'combobox';
  }

  return null;
}

// ─── Options Extraction ───────────────────────────────────────────────────────

function extractOptions(element: Element): string[] {
  const tag = element.tagName.toLowerCase();

  if (tag === 'select') {
    return Array.from(element.querySelectorAll('option'))
      .filter((o) => (o as HTMLOptionElement).value !== '' && !(o as HTMLOptionElement).disabled)
      .map((o) => o.textContent?.trim() ?? '');
  }

  // Radio group options
  const type = element.getAttribute('type');
  if (type === 'radio') {
    const name = element.getAttribute('name');
    if (name) {
      const root = element.getRootNode() as Document | ShadowRoot;
      const siblings = root.querySelectorAll(`input[type="radio"][name="${CSS.escape(name)}"]`);
      return Array.from(siblings).map((s) => resolveLabel(s, root)).filter(Boolean);
    }
  }

  // Combobox with listbox
  const owned = element.getAttribute('aria-owns') || element.getAttribute('aria-controls');
  if (owned) {
    const root = element.getRootNode() as Document | ShadowRoot;
    const listbox = root.querySelector(`#${CSS.escape(owned)}`);
    if (listbox) {
      const options = listbox.querySelectorAll('[role="option"]');
      return Array.from(options).map((o) => o.textContent?.trim() ?? '').filter(Boolean);
    }
  }

  return [];
}

// ─── Honeypot / Hidden Detection ─────────────────────────────────────────────

function isHiddenOrHoneypot(element: Element): boolean {
  const el = element as HTMLElement;

  // Check display/visibility
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return true;
  }

  // Check aria-hidden on element or ancestor
  if (el.getAttribute('aria-hidden') === 'true') return true;
  let parent = el.parentElement;
  while (parent) {
    if (parent.getAttribute('aria-hidden') === 'true') return true;
    parent = parent.parentElement;
  }

  // Off-screen (bypassed in jsdom where layout geometry is zeroed out)
  const isJsdom = typeof navigator !== 'undefined' && navigator.userAgent.includes('jsdom');
  if (!isJsdom) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return true;
    if (rect.left < -500 || rect.top < -500) return true;
  }

  // tabindex -1 trap
  if (el.getAttribute('tabindex') === '-1' && !isInteractive(el)) return true;

  // Honeypot patterns
  const name = el.getAttribute('name') ?? '';
  const id = el.id ?? '';
  if (HONEYPOT_PATTERNS.test(name) || HONEYPOT_PATTERNS.test(id)) return true;

  return false;
}

function isInteractive(el: HTMLElement): boolean {
  return ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName);
}

// ─── CSS Selector Generation ──────────────────────────────────────────────────

function getCSSSelector(element: Element): string {
  if (element.id) return `#${CSS.escape(element.id)}`;

  const parts: string[] = [];
  let el: Element | null = element;
  while (el && el !== document.body) {
    let selector = el.tagName.toLowerCase();
    if (el.id) {
      selector += `#${CSS.escape(el.id)}`;
      parts.unshift(selector);
      break;
    }
    const siblings = Array.from(el.parentElement?.children ?? []).filter(
      (s) => s.tagName === el!.tagName
    );
    if (siblings.length > 1) {
      const idx = siblings.indexOf(el) + 1;
      selector += `:nth-of-type(${idx})`;
    }
    parts.unshift(selector);
    el = el.parentElement;
  }
  return parts.join(' > ');
}

// ─── Main Scanner ─────────────────────────────────────────────────────────────

export { scanFields as scanDOM };
export function scanFields(
  root: Document | ShadowRoot | Element,
  frameId: number = 0
): FieldDescriptor[] {
  const descriptors: FieldDescriptor[] = [];
  const seen = new Set<Element>();

  function traverse(node: Document | ShadowRoot | Element) {
    const queryRoot = node as Document | ShadowRoot;
    const elements = queryRoot.querySelectorAll
      ? queryRoot.querySelectorAll('input, select, textarea, [role="combobox"], [role="listbox"], [aria-haspopup="listbox"]')
      : [];

    for (const el of elements) {
      if (seen.has(el)) continue;
      seen.add(el);

      if (isHiddenOrHoneypot(el)) continue;

      const fieldType = detectFieldType(el);
      if (!fieldType) continue;

      // Skip radio inputs - we'll handle them as groups via radio filler
      // Actually we scan them but deduplicate by name
      if (fieldType === 'radio') {
        const name = el.getAttribute('name');
        if (name) {
          const existing = descriptors.find(
            (d) => d.type === 'radio' && d.nameAttr === name
          );
          if (existing) continue; // Already have this radio group
        }
      }

      const docRoot = el.getRootNode() as Document | ShadowRoot;
      const labelText = resolveLabel(el, docRoot);
      const placeholder = el.getAttribute('placeholder') ?? '';
      const ariaLabel = el.getAttribute('aria-label') ?? '';
      const autocompleteAttr = el.getAttribute('autocomplete') ?? '';
      const nameAttr = el.getAttribute('name') ?? el.getAttribute('data-automation-id') ?? '';
      const idAttr = el.id ?? '';
      const acceptAttr = el.getAttribute('accept') ?? '';
      const options = extractOptions(el);
      const required = el.hasAttribute('required') || el.getAttribute('aria-required') === 'true';

      // Nearby text - look at parent container's text
      const container = el.closest('[class*="field"], [class*="form-group"], [class*="input-wrapper"], [data-testid]');
      const nearbyText = container
        ? (container.textContent?.trim().slice(0, 200) ?? '')
        : '';

      const signature = generateSignature(
        labelText || placeholder || ariaLabel || nameAttr,
        fieldType,
        options
      );

      const id = generateFieldId(el);

      const descriptor: FieldDescriptor = {
        id,
        frameId,
        element: el,
        type: fieldType,
        labelText,
        placeholder,
        ariaLabel,
        autocompleteAttr,
        nameAttr,
        idAttr,
        acceptAttr,
        nearbyText,
        required,
        options,
        signature,
        cssSelector: getCSSSelector(el),
      };

      descriptors.push(descriptor);
    }

    // Recurse into open shadow roots
    const allElements = queryRoot.querySelectorAll ? queryRoot.querySelectorAll('*') : [];
    for (const el of allElements) {
      if (el.shadowRoot) {
        traverse(el.shadowRoot);
      }
    }
  }

  traverse(root);
  return descriptors;
}

// ─── Compact Descriptor (for sending to background/LLM) ──────────────────────

export function toCompactDescriptor(fd: FieldDescriptor): import('../shared/messages').CompactFieldDescriptor {
  return {
    id: fd.id,
    type: fd.type,
    labelText: fd.labelText,
    placeholder: fd.placeholder || undefined,
    ariaLabel: fd.ariaLabel || undefined,
    autocompleteAttr: fd.autocompleteAttr || undefined,
    name: fd.nameAttr || undefined,
    nearbyText: fd.nearbyText || undefined,
    options: fd.options.length > 0 ? fd.options : undefined,
    required: fd.required || undefined,
    signature: fd.signature,
  };
}

// ─── Job Description Extraction ───────────────────────────────────────────────

export function extractJobDescription(): string {
  // Heuristic: find the largest text block that looks like a job description
  const candidates = [
    document.querySelector('[data-testid*="job-description"]'),
    document.querySelector('[class*="job-description"]'),
    document.querySelector('[class*="jobDescription"]'),
    document.querySelector('[id*="job-description"]'),
    document.querySelector('article'),
    document.querySelector('main'),
  ];

  for (const el of candidates) {
    if (el) {
      const text = el.textContent?.trim() ?? '';
      if (text.length > 200) return text.slice(0, 3000);
    }
  }

  // Find the element with the most text content
  const allElements = document.querySelectorAll('div, section, article');
  let maxText = '';
  for (const el of allElements) {
    const direct = Array.from(el.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent ?? '')
      .join('')
      .trim();
    if (direct.length > maxText.length) {
      maxText = el.textContent?.trim() ?? '';
    }
  }
  return maxText.slice(0, 3000);
}

// ─── CAPTCHA Detection ────────────────────────────────────────────────────────

export function detectCaptcha(): boolean {
  const captchaPatterns = [
    'iframe[src*="recaptcha"]',
    'iframe[src*="hcaptcha"]',
    'iframe[src*="captcha"]',
    '.g-recaptcha',
    '.h-captcha',
    '[data-sitekey]',
    '#cf-challenge-running',
    '.cf-browser-verification',
    'iframe[title*="captcha" i]',
    'iframe[title*="challenge" i]',
  ];

  return captchaPatterns.some((sel) => document.querySelector(sel) !== null);
}
