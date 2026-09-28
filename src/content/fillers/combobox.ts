// ─────────────────────────────────────────────────────────────────────────────
// Custom Combobox & Typeahead Filler
// Handles div-based dropdowns, ARIA comboboxes, and typeahead inputs
// ─────────────────────────────────────────────────────────────────────────────

import { fuzzyMatch, waitForAnyElement, pace } from './utils';
import type { FillResult } from './text';

export { fillCombobox as fillComboboxField };
export async function fillCombobox(
  element: HTMLElement,
  value: string,
  humanPacing = true
): Promise<FillResult> {
  if (humanPacing) await pace(20, 60);

  // Strategy 1: Focus, type value, wait for options, click best match
  try {
    element.focus();
    element.click();

    // Find the associated input
    let inputEl: HTMLInputElement | null = null;
    if (element instanceof HTMLInputElement) {
      inputEl = element;
    } else {
      inputEl = element.querySelector('input') ??
        document.querySelector(`input[aria-owns="${element.getAttribute('aria-owns') ?? ''}"]`);
    }

    if (inputEl) {
      // Clear and type
      inputEl.focus();
      inputEl.value = '';
      inputEl.dispatchEvent(new Event('focus', { bubbles: true }));

      // Type characters to trigger filter
      const typeChars = value.slice(0, Math.min(3, value.length));
      for (const char of typeChars) {
        inputEl.value += char;
        inputEl.dispatchEvent(new InputEvent('input', { bubbles: true, data: char }));
        await pace(50, 100);
      }

      // Wait for dropdown options to appear
      const optionSelectors = [
        '[role="option"]',
        '[role="listbox"] li',
        '[class*="option"]',
        '[class*="suggestion"]',
        '[class*="dropdown"] li',
        '[class*="menu"] li',
      ];

      const optionsContainer = await waitForAnyElement(document, optionSelectors, 3000);

      if (optionsContainer) {
        // Get all visible options
        const allOptions = Array.from(document.querySelectorAll(optionSelectors.join(', ')))
          .filter((el) => {
            const style = window.getComputedStyle(el as HTMLElement);
            return style.display !== 'none' && style.visibility !== 'hidden';
          });

        const texts = allOptions.map((o) => o.textContent?.trim() ?? '');
        const best = fuzzyMatch(value, texts);

        if (best && best.score > 0.4) {
          const idx = texts.indexOf(best.match);
          if (allOptions[idx]) {
            (allOptions[idx] as HTMLElement).click();
            await pace(100, 200);
            return {
              success: true,
              actualValue: best.match,
              strategy: 'type-and-select',
            };
          }
        }
      }
    }
  } catch {
    // Fall through
  }

  // Strategy 2: Look for pre-rendered listbox options (closed dropdown)
  try {
    const owned = element.getAttribute('aria-owns') || element.getAttribute('aria-controls');
    if (owned) {
      const listbox = document.getElementById(owned);
      if (listbox) {
        const options = Array.from(listbox.querySelectorAll('[role="option"]'));
        const texts = options.map((o) => o.textContent?.trim() ?? '');
        const best = fuzzyMatch(value, texts);
        if (best && best.score > 0.5) {
          const idx = texts.indexOf(best.match);
          element.click(); // Open dropdown
          await pace(100, 200);
          (options[idx] as HTMLElement).click();
          return {
            success: true,
            actualValue: best.match,
            strategy: 'listbox-select',
          };
        }
      }
    }
  } catch {
    // Fall through
  }

  return { success: false, actualValue: '', strategy: 'none' };
}

// Typeahead for location/school/company fields
export async function fillTypeahead(
  element: HTMLInputElement,
  value: string,
  humanPacing = true
): Promise<FillResult> {
  if (humanPacing) await pace(20, 60);

  try {
    element.focus();
    element.value = '';
    element.dispatchEvent(new Event('focus', { bubbles: true }));

    // Type the value to trigger suggestions
    for (const char of value) {
      element.value += char;
      element.dispatchEvent(new InputEvent('input', { bubbles: true, data: char }));
      await pace(80, 150);
    }

    // Wait for suggestions
    const suggestionSelectors = [
      '[role="option"]',
      '[role="listbox"] li',
      '[class*="suggestion"]',
      '[class*="autocomplete"] li',
      '[class*="typeahead"] li',
      '[class*="dropdown"] li:not(:first-child)',
    ];

    await pace(300, 600); // Extra wait for API suggestions

    const allSuggestions = Array.from(
      document.querySelectorAll(suggestionSelectors.join(', '))
    ).filter((el) => {
      const style = window.getComputedStyle(el as HTMLElement);
      return style.display !== 'none';
    });

    if (allSuggestions.length > 0) {
      const texts = allSuggestions.map((o) => o.textContent?.trim() ?? '');
      const best = fuzzyMatch(value, texts);

      if (best && best.score > 0.3) {
        const idx = texts.indexOf(best.match);
        (allSuggestions[idx] as HTMLElement).click();
        await pace(100, 200);
        return {
          success: true,
          actualValue: element.value || best.match,
          strategy: 'typeahead-select',
        };
      }

      // Click first suggestion as fallback
      (allSuggestions[0] as HTMLElement).click();
      await pace(100, 200);
      return {
        success: true,
        actualValue: element.value || (allSuggestions[0].textContent?.trim() ?? ''),
        strategy: 'typeahead-first',
      };
    }

    // No suggestions appeared - keep typed value
    element.dispatchEvent(new Event('change', { bubbles: true }));
    return {
      success: true,
      actualValue: element.value,
      strategy: 'typed-only',
    };
  } catch (err) {
    return { success: false, actualValue: '', strategy: 'none' };
  }
}
