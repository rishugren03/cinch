# Cinch

<p align="center">
  <a href="https://www.youtube.com/watch?v=VWPFGgtttOc">
    <img src="https://img.youtube.com/vi/VWPFGgtttOc/maxresdefault.jpg" alt="Watch the 60-second Cinch demo on YouTube" width="900">
  </a>
</p>

<p align="center">
  <a href="https://www.youtube.com/watch?v=VWPFGgtttOc"><strong>Watch the 60-second demo on YouTube</strong></a>
</p>

A Chrome extension that fills job application forms for you. Upload a resume once, and Cinch extracts a structured candidate profile, keeps the file on hand, and autofills any ATS form (Greenhouse, Lever, Workday, Taleo, BambooHR, Ashby, iCIMS, SmartRecruiters, and similar) in one click.

---

## Features

- **Resume ingestion** — Parses PDF, DOCX, and TXT resumes into a structured profile. OpenAI GPT-4o is the default provider; Anthropic Claude, Ollama (local), and any OpenAI-compatible endpoint are also supported.
- **Resume kept for autofill** — The uploaded file is stored in the profile and attached to resume file inputs on application forms (files are the one field type a script cannot set by `value`).
- **Multi-frame & Shadow DOM scanner** — Detects native inputs, open shadow roots, and same-origin iframes.
- **Resolution engine** (first match wins):
  1. **Tier 0** — Resume/CV file upload slots (by label and `accept`).
  2. **Tier 1** — Standard `autocomplete` attributes (`given-name`, `email`, `tel`, …).
  3. **Tier 2** — Label/placeholder regex and synonym rules.
  4. **Tier 2b** — Your own additional fields: add a question → answer pair and Cinch answers matching form fields.
  5. **Tier 3** — Previously cached field signatures.
  6. **Tier 4** — Batch LLM mapping for ambiguous fields.
- **Custom data** — Links (LinkedIn, GitHub, portfolio, other), extra Q&A fields, work authorization, sponsorship/relocation, and EEO preferences.
- **Review panel** — After filling, a viewport-responsive panel shows each resolved field with confidence, lets you edit or discard changes inline, and applies on your confirm. Reverts to the form's original values when an ambiguous answer needs a human.
- **Verify & retry** — Reads values back from the DOM and re-dispatching events when a fill failed validation.
- **Applications tracker** — Logs submissions with company, role, status, date, and URL; exportable to CSV or JSON.
- **Local-first privacy** — Everything is stored in your browser (`chrome.storage`); the resume file bytes are never sent to the LLM. Configurable providers, no telemetry.

## Architecture

```
                    ┌───────────────────────────────┐
                    │  Popup & Options UI (React)   │
                    └───────────────┬───────────────┘
                                    │ chrome.runtime.sendMessage
                                    ▼
   ┌────────────────────────────────────────────────────────────┐
   │                 Background Service Worker                  │
   │  - storage (chrome.storage)                                │
   │  - LLM provider client (OpenAI / Anthropic / Ollama)       │
   │  - token usage & cost estimation                           │
   └───────────────┬────────────────────────────────────────────┘
                   │ chrome.tabs.sendMessage
                   ▼
   ┌─────────────────────────────────────────────────────────────┐
   │                     Content Script                         │
   │  ┌──────────────┐   ┌──────────────┐   ┌────────────────┐  │
   │  │ DOM Scanner  │──▶│  Resolver    │──▶│  Fillers       │  │
   │  │(shadow,      │   │ (Tiers 0-4)  │   │ (text, select, │  │
   │  │ iframes)     │   │              │   │  file, date…)  │  │
   │  └──────────────┘   └──────────────┘   └───────┬────────┘  │
   │                                                 │           │
   │  ┌───────────────────────┐  ┌───────────────────▼─────────┐ │
   │  │ Review panel (Shadow  │  │ Verify-and-retry loop       │ │
   │  │ DOM overlay)          │  │                             │ │
   │  └───────────────────────┘  └─────────────────────────────┘ │
   └─────────────────────────────────────────────────────────────┘
```

The UI is a flat, single-accent theme (Tailwind CSS + shared tokens in `src/ui/theme.css`). The logo lives in `icons/`.

## Getting Started

### Prerequisites
- Node.js 18+ and npm
- Google Chrome or a Chromium browser (Brave, Edge)

### Install and build
```bash
npm install
npm run build        # outputs the extension to dist/
```

For watch mode during development:
```bash
npm run dev
```

### Load the extension
1. Open `chrome://extensions/`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked** and select the `dist/` directory
4. Re-load the extension (or press the refresh button) after each rebuild

### Use
- Click the Cinch icon in the toolbar to open the popup, upload a resume, and fill the current tab's form.
- Keyboard shortcut: **Alt+Shift+F** (Mac: **Ctrl+Shift+F**) autofills the active form.

## Testing

```bash
npm run test         # Vitest unit suites
npm run eval         # fixture-based evaluation harness (scripts/eval.mjs)
npm run type-check   # tsc --noEmit
```

Note: a couple of `scanner.test.ts` cases (native input scanning / signature stability) are currently failing pending a jsdom/DOM-shape fix; the rest of the suite passes (25 passing, 2 known failures).

## Notes

- **5 MB resume cap** — `chrome.storage.local` has a 10 MB quota and base64 inflates by ~33%, so uploads are capped at 5 MB.
- **Bundled pdf.js worker** — the manifest CSP (`script-src 'self'`) blocks remote workers, so the PDF worker is packaged with the extension.
- **ATS custom widgets** — some portals build their own upload control instead of a native file input; `DataTransfer`-based attachment is verified against standard file inputs but not every custom widget.