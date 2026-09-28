// ─────────────────────────────────────────────────────────────────────────────
// Fill Utilities - shared helpers for all fillers
// ─────────────────────────────────────────────────────────────────────────────

// Human-like pacing
export async function pace(minMs = 10, maxMs = 60): Promise<void> {
  const delay = Math.floor(Math.random() * (maxMs - minMs) + minMs);
  return new Promise((resolve) => setTimeout(resolve, delay));
}

// Native input value setter (works with React/Vue controlled inputs)
export function nativeSetValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const nativeSetter = Object.getOwnPropertyDescriptor(
    el instanceof HTMLInputElement
      ? window.HTMLInputElement.prototype
      : window.HTMLTextAreaElement.prototype,
    'value'
  )?.set;
  nativeSetter?.call(el, value);
}

// Dispatch synthetic events (React/Vue/Angular compatible)
export function dispatchInputEvents(el: Element, value?: string): void {
  el.dispatchEvent(new Event('focus', { bubbles: true }));
  el.dispatchEvent(new Event('focusin', { bubbles: true }));
  if (value !== undefined) {
    el.dispatchEvent(new InputEvent('input', { bubbles: true, data: value }));
  }
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.dispatchEvent(new Event('blur', { bubbles: true }));
  el.dispatchEvent(new Event('focusout', { bubbles: true }));
}

// Simulate typing character by character (for masked inputs)
export async function simulateTyping(el: HTMLInputElement | HTMLTextAreaElement, value: string): Promise<void> {
  el.focus();
  el.value = '';
  for (const char of value) {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: char, bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keypress', { key: char, bubbles: true }));
    const newVal = el.value + char;
    nativeSetValue(el, newVal);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, data: char, inputType: 'insertText' }));
    el.dispatchEvent(new KeyboardEvent('keyup', { key: char, bubbles: true }));
    await pace(5, 15);
  }
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.blur();
}

// Fuzzy match: find the closest string in a list
export function fuzzyMatch(target: string, options: string[]): { match: string; score: number } | null {
  if (!options.length) return null;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const normTarget = norm(target);

  let bestMatch = '';
  let bestScore = -1;

  for (const opt of options) {
    const normOpt = norm(opt);
    // Exact match
    if (normOpt === normTarget) return { match: opt, score: 1.0 };

    // Abbreviation match (US -> United States)
    const ABBR: Record<string, string> = {
      'us': 'united states', 'usa': 'united states', 'uk': 'united kingdom',
      'y': 'yes', 'n': 'no',
    };
    const expanded = ABBR[normTarget] ?? normTarget;
    if (normOpt === norm(expanded) || norm(expanded).includes(normOpt)) {
      if (0.9 > bestScore) { bestScore = 0.9; bestMatch = opt; }
    }

    // Contains match
    if (normOpt.includes(normTarget) || normTarget.includes(normOpt)) {
      const score = Math.min(normTarget.length, normOpt.length) / Math.max(normTarget.length, normOpt.length);
      if (score > bestScore) { bestScore = score; bestMatch = opt; }
    }

    // Levenshtein-like: count common chars
    const common = [...normTarget].filter((c) => normOpt.includes(c)).length;
    const score = common / Math.max(normTarget.length, normOpt.length, 1);
    if (score > bestScore) { bestScore = score; bestMatch = opt; }
  }

  return bestScore > 0.3 ? { match: bestMatch, score: bestScore } : null;
}

// Wait for element via MutationObserver
export function waitForElement(
  parent: Element | Document,
  selector: string,
  timeout = 3000
): Promise<Element | null> {
  return new Promise((resolve) => {
    const existing = (parent as Document).querySelector(selector);
    if (existing) { resolve(existing); return; }

    const obs = new MutationObserver(() => {
      const found = (parent as Document).querySelector(selector);
      if (found) {
        obs.disconnect();
        resolve(found);
      }
    });
    obs.observe(parent as Node, { childList: true, subtree: true });
    setTimeout(() => { obs.disconnect(); resolve(null); }, timeout);
  });
}

// Wait for any of multiple selectors
export function waitForAnyElement(
  parent: Element | Document,
  selectors: string[],
  timeout = 3000
): Promise<Element | null> {
  return new Promise((resolve) => {
    for (const sel of selectors) {
      const existing = (parent as Document).querySelector(sel);
      if (existing) { resolve(existing); return; }
    }

    const obs = new MutationObserver(() => {
      for (const sel of selectors) {
        const found = (parent as Document).querySelector(sel);
        if (found) {
          obs.disconnect();
          resolve(found);
          return;
        }
      }
    });
    obs.observe(parent as Node, { childList: true, subtree: true });
    setTimeout(() => { obs.disconnect(); resolve(null); }, timeout);
  });
}

// Get element by CSS selector, searching shadow roots too
export function queryDeep(root: Document | Element | ShadowRoot, selector: string): Element | null {
  const direct = (root as Document).querySelector(selector);
  if (direct) return direct;

  // Search shadow roots
  const all = (root as Document).querySelectorAll('*');
  for (const el of all) {
    if (el.shadowRoot) {
      const found = queryDeep(el.shadowRoot, selector);
      if (found) return found;
    }
  }
  return null;
}
