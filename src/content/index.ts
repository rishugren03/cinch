import { scanDOM } from './scanner';
import { resolveFields } from './resolver';
import { verifyAndRetry } from './verifier';
import { ReviewPanel } from './panel';
import { SPAObserver } from './observer';
import { fillTextField } from './fillers/text';
import { fillSelectField } from './fillers/select';
import { fillRadioCheckboxField } from './fillers/radio';
import { fillComboboxField } from './fillers/combobox';
import { fillDateField } from './fillers/date';
import { fillFileUploadField } from './fillers/file';
import { fillRepeatableSection } from './fillers/repeatable';
import { sendMessage } from '../shared/messages';
import type { ResolvedField, ApplicationRecord } from '../shared/schema';

const reviewPanel = new ReviewPanel();
const spaObserver = new SPAObserver();

// Floating Action Trigger Button
let floatingBtn: HTMLElement | null = null;

function injectFloatingTrigger() {
  if (document.getElementById('cinch-floating-btn')) return;

  floatingBtn = document.createElement('button');
  floatingBtn.id = 'cinch-floating-btn';
  floatingBtn.type = 'button';
  floatingBtn.textContent = 'Autofill';
  floatingBtn.style.cssText = `
    position: fixed;
    bottom: 20px;
    right: 20px;
    z-index: 2147483646;
    background: #14161a;
    color: #e7e9ec;
    font-family: system-ui, -apple-system, sans-serif;
    font-size: 13px;
    font-weight: 500;
    padding: 8px 14px;
    border-radius: 6px;
    border: 1px solid #2f343d;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
    transition: background-color 0.12s ease, border-color 0.12s ease;
  `;

  floatingBtn.addEventListener('mouseover', () => {
    floatingBtn!.style.backgroundColor = '#1c1f25';
    floatingBtn!.style.borderColor = '#3a4049';
  });
  floatingBtn.addEventListener('mouseout', () => {
    floatingBtn!.style.backgroundColor = '#14161a';
    floatingBtn!.style.borderColor = '#2f343d';
  });
  floatingBtn.addEventListener('click', () => {
    executeAutofill();
  });

  document.body.appendChild(floatingBtn);
}

// ─── Main Autofill Execution ──────────────────────────────────────────────────

async function executeAutofill() {
  try {
    const profile = await sendMessage('GET_PROFILE', {});
    if (!profile) {
      alert('Cinch: No candidate profile found. Please upload your resume in the extension popup first.');
      return;
    }

    const descriptors = scanDOM(document.body);
    if (descriptors.length === 0) {
      console.log('[Cinch] No form fields detected on this page.');
      return;
    }

    console.log(`[Cinch] Discovered ${descriptors.length} form fields.`);

    // Compact descriptors for background / cache / LLM
    const compactDescriptors = descriptors.map((d) => ({
      id: d.id,
      type: d.type,
      labelText: d.labelText,
      placeholder: d.placeholder,
      ariaLabel: d.ariaLabel,
      autocompleteAttr: d.autocompleteAttr,
      name: d.name,
      nearbyText: d.nearbyText,
      options: d.options,
      required: d.required,
      signature: d.signature,
    }));

    // Resolve fields through Tier 1-3 rules & LLM fallback
    const resolvedFields = await resolveFields(descriptors, profile, location.hostname);

    // Apply fillers to DOM elements
    for (const descriptor of descriptors) {
      const resolved = resolvedFields.find((r) => r.fieldId === descriptor.id);
      if (!resolved) continue;

      // File fields resolve to a stored filename rather than a form value, so
      // the empty-value guard does not apply to them.
      const isFileField = descriptor.type === 'file';
      if (!isFileField && (resolved.value === undefined || resolved.value === '')) continue;

      try {
        switch (descriptor.type) {
          case 'text':
          case 'textarea':
          case 'number':
          case 'tel':
          case 'email':
          case 'url':
            await fillTextField(descriptor.element as HTMLInputElement, String(resolved.value));
            break;

          case 'select':
            await fillSelectField(descriptor.element as HTMLSelectElement, String(resolved.value));
            break;

          case 'radio':
          case 'checkbox':
            await fillRadioCheckboxField(descriptor.element as HTMLInputElement, Boolean(resolved.value));
            break;

          case 'combobox':
            await fillComboboxField(descriptor.element, String(resolved.value));
            break;

          case 'date':
            await fillDateField(descriptor.element as HTMLInputElement, String(resolved.value));
            break;

          case 'file': {
            if (!profile.resumeBase64 || !profile.resumeFileName) {
              console.warn(
                '[Cinch] Skipping file input: no resume is stored on the profile. Upload one from the extension popup.'
              );
              resolved.fillStatus = 'skipped';
              break;
            }
            const fileResult = await fillFileUploadField(
              descriptor.element as HTMLInputElement,
              profile.resumeBase64,
              profile.resumeFileName,
              profile.resumeMimeType || 'application/pdf'
            );
            if (!fileResult.success) {
              console.warn(`[Cinch] Resume upload failed for ${descriptor.id}: ${fileResult.strategy}`);
            }
            resolved.fillStatus = fileResult.success ? 'filled' : 'failed';
            break;
          }
        }

        if (descriptor.type !== 'file') {
          resolved.fillStatus = 'filled';
        }
      } catch (fillErr) {
        console.warn(`[Cinch] Failed to fill field ${descriptor.id}:`, fillErr);
        resolved.fillStatus = 'failed';
      }
    }

    // Run verify and retry loop
    const verificationResults = await verifyAndRetry(descriptors, resolvedFields);

    // Show Shadow DOM Review Panel with results
    reviewPanel.init(verificationResults, {
      onApplyChanges: (updatedFields) => {
        console.log('[Cinch] Manual inline edits applied:', updatedFields);
      },
    });

    // Log application in tracker
    const companyName = extractCompanyName();
    const appRecord: ApplicationRecord = {
      id: `${location.hostname}-${Date.now()}`,
      company: companyName,
      role: extractRoleName(),
      url: location.href,
      date: Date.now(),
      status: 'filled',
    };
    await sendMessage('UPSERT_APPLICATION', { record: appRecord });
  } catch (err) {
    console.error('[Cinch] Autofill execution error:', err);
  }
}

function extractCompanyName(): string {
  const metaOgSite = document.querySelector('meta[property="og:site_name"]')?.getAttribute('content');
  if (metaOgSite) return metaOgSite;
  const hostParts = location.hostname.replace('www.', '').split('.');
  return hostParts[0].charAt(0).toUpperCase() + hostParts[0].slice(1);
}

function extractRoleName(): string {
  const h1Text = document.querySelector('h1')?.textContent?.trim();
  if (h1Text && h1Text.length < 80) return h1Text;
  return document.title.slice(0, 50);
}

// Listen for background messages
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'START_AUTOFILL') {
    executeAutofill().then(() => sendResponse({ started: true }));
    return true;
  }
});

// Auto-detect forms on page load
if (document.readyState === 'complete' || document.readyState === 'interactive') {
  initPage();
} else {
  window.addEventListener('DOMContentLoaded', initPage);
}

function initPage() {
  const inputs = document.querySelectorAll('input:not([type="hidden"]), select, textarea');
  if (inputs.length > 0) {
    injectFloatingTrigger();
  }

  // Observe SPA step navigation
  spaObserver.start((event) => {
    console.log('[Cinch] SPA step transition detected:', event);
    if (event.newFieldsCount > 0) {
      injectFloatingTrigger();
    }
  });
}
