// ─────────────────────────────────────────────────────────────────────────────
// Repeatable Section Filler (Education / Experience)
// Detects "Add" buttons, clicks them, waits for new blocks, fills them
// ─────────────────────────────────────────────────────────────────────────────

import { waitForElement, pace } from './utils';

const ADD_BUTTON_PATTERNS = [
  /add\s*(another|more|experience|education|employment|position|entry)/i,
  /\+\s*(add|experience|education)/i,
];

export function findAddButton(container: Element | Document = document): HTMLElement | null {
  const buttons = Array.from(
    (container as Document).querySelectorAll('button, a, [role="button"]')
  );

  for (const btn of buttons) {
    const text = btn.textContent?.trim() ?? '';
    if (ADD_BUTTON_PATTERNS.some((p) => p.test(text))) {
      return btn as HTMLElement;
    }
  }
  return null;
}

export async function clickAndWaitForNewSection(
  addButton: HTMLElement,
  sectionSelector: string,
  timeout = 3000
): Promise<Element | null> {
  const before = Array.from(document.querySelectorAll(sectionSelector));
  addButton.click();
  await pace(100, 200);

  return new Promise((resolve) => {
    const obs = new MutationObserver(() => {
      const after = Array.from(document.querySelectorAll(sectionSelector));
      if (after.length > before.length) {
        obs.disconnect();
        resolve(after[after.length - 1]);
      }
    });
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => { obs.disconnect(); resolve(null); }, timeout);
  });
}

// Common patterns for repeatable section wrappers
const SECTION_SELECTORS = [
  '[data-qa*="education"]',
  '[data-qa*="experience"]',
  '[data-testid*="education"]',
  '[data-testid*="experience"]',
  '[class*="education-entry"]',
  '[class*="experience-entry"]',
  '[class*="employment-entry"]',
  '.education-block',
  '.experience-block',
  '.job-entry',
  'fieldset',
];

export { ensureRepeatableSections as fillRepeatableSection };
export async function ensureRepeatableSections(
  targetCount: number,
  sectionType: 'education' | 'experience'
): Promise<Element[]> {
  const selectorKey = sectionType;
  const relevantSelectors = SECTION_SELECTORS.filter((s) => s.includes(selectorKey) || s === 'fieldset');
  
  let sections: Element[] = [];
  for (const sel of relevantSelectors) {
    const found = Array.from(document.querySelectorAll(sel));
    if (found.length > 0) {
      sections = found;
      break;
    }
  }

  // If we don't have enough sections, click "Add" buttons
  while (sections.length < targetCount) {
    const addBtn = findAddButton();
    if (!addBtn) break;

    const selectorToUse = relevantSelectors[0] ?? 'fieldset';
    const newSection = await clickAndWaitForNewSection(addBtn, selectorToUse);
    if (!newSection) break;

    // Refresh sections list
    for (const sel of relevantSelectors) {
      const found = Array.from(document.querySelectorAll(sel));
      if (found.length > 0) {
        sections = found;
        break;
      }
    }
    await pace(100, 300);
  }

  return sections;
}
