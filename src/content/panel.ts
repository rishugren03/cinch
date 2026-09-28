import type { ResolvedField } from '../shared/schema';

export class ReviewPanel {
  private host: HTMLElement | null = null;
  private shadow: ShadowRoot | null = null;
  private fields: ResolvedField[] = [];
  private snapshot: ResolvedField[] = [];
  private onApplyChanges?: (updatedFields: ResolvedField[]) => void;
  private keyHandler?: (e: KeyboardEvent) => void;

  public init(
    fields: ResolvedField[],
    callbacks: {
      onApplyChanges: (updatedFields: ResolvedField[]) => void;
      onSaveAnswerBank?: (signature: string, answer: string) => void;
    }
  ) {
    this.fields = [...fields];
    this.snapshot = fields.map((f) => ({ ...f }));
    this.onApplyChanges = callbacks.onApplyChanges;

    // Remove existing host if present
    this.destroy();

    this.host = document.createElement('div');
    this.host.id = 'cinch-review-panel-host';
    this.shadow = this.host.attachShadow({ mode: 'open' });
    this.render();
    document.body.appendChild(this.host);

    this.keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') this.destroy();
    };
    document.addEventListener('keydown', this.keyHandler, true);
  }

  public destroy() {
    if (this.keyHandler) {
      document.removeEventListener('keydown', this.keyHandler, true);
      this.keyHandler = undefined;
    }
    if (this.host && this.host.parentNode) {
      this.host.parentNode.removeChild(this.host);
    }
    this.host = null;
    this.shadow = null;
  }

  private render() {
    if (!this.shadow) return;

    const captchaPresent = Boolean(
      document.querySelector('.g-recaptcha, .h-captcha, iframe[src*="captcha"], [class*="recaptcha"], [class*="turnstile"]')
    );

    // Flat, single-accent styling. Width/height are viewport-clamped so the
    // panel never overflows a narrow window or a short viewport.
    const style = `
      :host {
        color-scheme: dark;
        position: fixed;
        top: 16px;
        right: 16px;
        z-index: 2147483647;
        width: 340px;
        max-width: calc(100vw - 32px);
        max-height: calc(100vh - 32px);
        font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
        font-size: 13px;
        line-height: 1.45;
        color: #e7e9ec;
        -webkit-font-smoothing: antialiased;
      }
      * { box-sizing: border-box; }

      .panel-card {
        width: 100%;
        max-height: calc(100vh - 32px);
        display: flex;
        flex-direction: column;
        background: #14161a;
        border: 1px solid #2a2e36;
        border-radius: 8px;
        overflow: hidden;
      }

      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 10px 12px;
        border-bottom: 1px solid #22262d;
        flex: none;
      }
      .header-title {
        margin: 0;
        font-size: 13px;
        font-weight: 600;
        color: #e7e9ec;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .header-count {
        font-weight: 400;
        color: #7b838f;
        font-variant-numeric: tabular-nums;
      }

      .icon-btn {
        flex: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 26px;
        height: 26px;
        padding: 0;
        background: transparent;
        border: 1px solid transparent;
        border-radius: 6px;
        color: #7b838f;
        cursor: pointer;
        touch-action: manipulation;
        -webkit-tap-highlight-color: transparent;
        transition: background-color 0.12s ease, color 0.12s ease, border-color 0.12s ease;
      }
      .icon-btn:hover { background: #1c1f25; color: #e7e9ec; border-color: #2a2e36; }
      .icon-btn:focus-visible { outline: 2px solid #5b8def; outline-offset: 1px; }

      .body {
        flex: 1 1 auto;
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .field-row {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 8px;
        border: 1px solid #22262d;
        border-radius: 6px;
        background: #17191e;
        /* Skip layout/paint for off-screen rows in long forms. */
        content-visibility: auto;
        contain-intrinsic-size: auto 58px;
      }
      .field-row:focus-within { border-color: #3a4050; }

      .field-header {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px;
      }
      .field-label {
        min-width: 0;
        flex: 1 1 auto;
        font-size: 12px;
        font-weight: 500;
        color: #b9c0cb;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .field-meta {
        flex: none;
        font-size: 11px;
        color: #6d747f;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .field-meta.low { color: #c99a4a; }

      .field-input {
        width: 100%;
        min-width: 0;
        padding: 5px 8px;
        font: inherit;
        font-size: 12px;
        color: #e7e9ec;
        background: #101216;
        border: 1px solid #2a2e36;
        border-radius: 5px;
        touch-action: manipulation;
        transition: border-color 0.12s ease;
      }
      .field-input:hover { border-color: #363c47; }
      .field-input:focus { outline: none; border-color: #5b8def; }
      .field-input:focus-visible { outline: 2px solid #5b8def; outline-offset: -1px; }

      .empty {
        padding: 24px 8px;
        text-align: center;
        font-size: 12px;
        color: #6d747f;
      }

      .notice {
        padding: 8px 10px;
        border: 1px solid #3a3524;
        border-left: 2px solid #a9813a;
        border-radius: 5px;
        background: #1a1811;
        color: #d4b678;
        font-size: 11.5px;
      }

      .footer {
        flex: none;
        display: flex;
        gap: 8px;
        padding: 10px 12px;
        border-top: 1px solid #22262d;
        background: #16181c;
      }
      .btn {
        flex: 1 1 0;
        min-width: 0;
        padding: 7px 10px;
        font: inherit;
        font-size: 12px;
        font-weight: 500;
        border-radius: 5px;
        border: 1px solid #2f343d;
        cursor: pointer;
        touch-action: manipulation;
        -webkit-tap-highlight-color: transparent;
        transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
      }
      .btn:focus-visible { outline: 2px solid #5b8def; outline-offset: 1px; }
      .btn-secondary { background: #1b1e23; color: #b9c0cb; }
      .btn-secondary:hover { background: #22262d; color: #e7e9ec; }
      .btn-primary { background: #2f5fd0; border-color: #2f5fd0; color: #fff; }
      .btn-primary:hover { background: #3a6ce0; border-color: #3a6ce0; }

      /* Stack the footer once the panel is squeezed narrow. */
      @media (max-width: 300px) {
        .footer { flex-direction: column-reverse; }
        .btn { width: 100%; }
      }

      @media (prefers-reduced-motion: reduce) {
        * { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; }
      }
    `;

    const rows = this.fields
      .map((f, idx) => {
        const valStr = f?.value == null ? '' : typeof f.value === 'string' ? f.value : String(f.value);
        const idStr = String(f?.fieldId ?? `Field ${idx + 1}`);
        const srcStr = String(f?.source ?? '');
        const pct = Math.round((f?.confidence ?? 0) * 100);
        const low = pct < 50;
        return `
          <div class="field-row">
            <div class="field-header">
              <span class="field-label" title="${escapeAttr(idStr)}">${escapeHtml(idStr)}</span>
              <span class="field-meta${low ? ' low' : ''}" title="confidence ${pct}%, resolved by ${escapeAttr(srcStr)}">${pct}% ${escapeHtml(srcStr)}</span>
            </div>
            <input class="field-input" data-index="${idx}" value="${escapeAttr(valStr)}"
              aria-label="${escapeAttr(idStr)}" spellcheck="false" autocomplete="off" />
          </div>
        `;
      })
      .join('');

    const html = `
      <style>${style}</style>
      <div class="panel-card" role="dialog" aria-labelledby="panel-title">
        <div class="header">
          <h1 class="header-title" id="panel-title">
            Review Autofill <span class="header-count">${this.fields.length}</span>
          </h1>
          <button class="icon-btn" id="close-btn" aria-label="Close review panel">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
              <path d="M1 1l12 12M13 1L1 13" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round"/>
            </svg>
          </button>
        </div>
        <div class="body">
          ${captchaPresent ? `<div class="notice" role="status">CAPTCHA detected. Complete it manually after applying.</div>` : ''}
          ${this.fields.length === 0 ? `<div class="empty">No fields detected on this page.</div>` : rows}
        </div>
        <div class="footer">
          <button class="btn btn-secondary" id="revert-btn">Discard Edits</button>
          <button class="btn btn-primary" id="apply-btn">Apply Changes</button>
        </div>
      </div>
    `;

    this.shadow.innerHTML = html;

    this.shadow.getElementById('close-btn')?.addEventListener('click', () => this.destroy());
    this.shadow.getElementById('revert-btn')?.addEventListener('click', () => {
      this.fields = this.snapshot.map((f) => ({ ...f }));
      this.render();
    });

    this.shadow.getElementById('apply-btn')?.addEventListener('click', () => {
      this.shadow?.querySelectorAll<HTMLInputElement>('.field-input').forEach((input) => {
        const idx = parseInt(input.getAttribute('data-index') || '0', 10);
        if (this.fields[idx]) {
          this.fields[idx].value = input.value;
        }
      });
      this.onApplyChanges?.(this.fields);
      this.destroy();
    });
  }
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(str: string): string {
  return escapeHtml(str).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
