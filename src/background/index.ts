// ─────────────────────────────────────────────────────────────────────────────
// Background Service Worker - Main Entry Point
// Owns all LLM calls, storage mutations, and message routing
// ─────────────────────────────────────────────────────────────────────────────

import { createLLMClient } from './llm-client';
import {
  RESUME_PARSE_SYSTEM_PROMPT,
  FIELD_RESOLUTION_SYSTEM_PROMPT,
  OPEN_ENDED_ANSWER_SYSTEM_PROMPT,
} from './prompts';
import {
  getProfile,
  setProfile,
  deleteProfile,
  getSettings,
  setSettings,
  getApplications,
  upsertApplication,
  deleteApplication,
  getCachedField,
  setCachedField,
  saveToAnswerBank,
} from '../shared/storage';
import {
  ProfileSchema,
  AppSettingsSchema,
  LLMFieldResolutionSchema,
} from '../shared/schema';
import type { TypedMessage } from '../shared/messages';

// Rate limiting
let requestQueue: Array<() => Promise<void>> = [];
let isProcessingQueue = false;
const MIN_REQUEST_INTERVAL_MS = 500;

async function processQueue() {
  if (isProcessingQueue) return;
  isProcessingQueue = true;
  while (requestQueue.length > 0) {
    const req = requestQueue.shift();
    if (req) {
      await req();
      await new Promise((r) => setTimeout(r, MIN_REQUEST_INTERVAL_MS));
    }
  }
  isProcessingQueue = false;
}

function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    requestQueue.push(async () => {
      try {
        resolve(await fn());
      } catch (e) {
        reject(e);
      }
    });
    processQueue();
  });
}

// Token usage tracking
let sessionTokenCount = 0;
let sessionCostUsd = 0;

function trackUsage(inputTokens: number, outputTokens: number, provider: string) {
  sessionTokenCount += inputTokens + outputTokens;
  // Approximate cost per token (rough estimates)
  const inputRate = provider === 'anthropic' ? 0.0000008 : 0.0000015;
  const outputRate = provider === 'anthropic' ? 0.0000024 : 0.0000020;
  sessionCostUsd += inputTokens * inputRate + outputTokens * outputRate;
}

// ─── Message Router ───────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener(
  (message: TypedMessage, _sender, sendResponse) => {
    handleMessage(message)
      .then(sendResponse)
      .catch((err: unknown) => {
        const errorMsg = err instanceof Error ? err.message : String(err);
        sendResponse({ error: errorMsg });
      });
    return true; // Keep message channel open for async response
  }
);

async function handleMessage(message: TypedMessage): Promise<unknown> {
  const { type, payload } = message;

  switch (type) {
    case 'GET_PROFILE':
      return getProfile();

    case 'SET_PROFILE': {
      const p = payload as { profile: unknown };
      const validated = ProfileSchema.parse(p.profile);
      await setProfile(validated);
      return { success: true };
    }

    case 'DELETE_PROFILE':
      await deleteProfile();
      return { success: true };

    case 'GET_SETTINGS':
      return getSettings();

    case 'SET_SETTINGS': {
      const s = payload as { settings: unknown };
      const partial = AppSettingsSchema.partial().parse(s.settings);
      await setSettings(partial);
      return { success: true };
    }

    case 'LLM_PARSE_RESUME': {
      const { text } = payload as { text: string };
      return enqueue(() => handleParseResume(text));
    }

    case 'LLM_RESOLVE_FIELDS': {
      const req = payload as Parameters<typeof handleResolveFields>[0];
      return enqueue(() => handleResolveFields(req));
    }

    case 'LLM_DRAFT_ANSWER': {
      const req = payload as Parameters<typeof handleDraftAnswer>[0];
      return enqueue(() => handleDraftAnswer(req));
    }

    case 'GET_TOKEN_USAGE':
      return { tokenCount: sessionTokenCount, estimatedCostUsd: sessionCostUsd };

    case 'GET_APPLICATIONS':
      return getApplications();

    case 'UPSERT_APPLICATION': {
      const { record } = payload as { record: Parameters<typeof upsertApplication>[0] };
      await upsertApplication(record);
      return { success: true };
    }

    case 'DELETE_APPLICATION': {
      const { id } = payload as { id: string };
      await deleteApplication(id);
      return { success: true };
    }

    case 'GET_FIELD_CACHE': {
      const { signature } = payload as { signature: string };
      return getCachedField(signature);
    }

    case 'SET_FIELD_CACHE': {
      const { signature, resolved } = payload as { signature: string; resolved: Parameters<typeof setCachedField>[1] };
      await setCachedField(signature, resolved);
      return { success: true };
    }

    case 'SAVE_TO_ANSWER_BANK': {
      const { signature, answer, company } = payload as { signature: string; answer: string; company?: string };
      await saveToAnswerBank(signature, answer, company);
      return { success: true };
    }

    case 'START_AUTOFILL': {
      const { tabId } = payload as { tabId: number };
      return triggerAutofill(tabId);
    }

    default:
      return { error: `Unknown message type: ${String(type)}` };
  }
}

// ─── LLM Handlers ────────────────────────────────────────────────────────────

async function handleParseResume(text: string) {
  const settings = await getSettings();
  if (!settings.llmProvider?.apiKey && settings.llmProvider?.provider !== 'ollama') {
    // Regex fallback for contact fields
    return { profile: extractContactRegex(text) };
  }

  const client = createLLMClient(settings.llmProvider!);

  try {
    const resp = await client.complete(
      RESUME_PARSE_SYSTEM_PROMPT,
      [{ role: 'user', content: `Parse this resume:\n\n${text}` }],
      4096
    );
    trackUsage(resp.inputTokens, resp.outputTokens, settings.llmProvider!.provider);

    const jsonText = extractJSON(resp.content);
    let parsed = ProfileSchema.safeParse(JSON.parse(jsonText));

    if (!parsed.success) {
      // Retry with validation error
      const retry = await client.complete(
        RESUME_PARSE_SYSTEM_PROMPT,
        [
          { role: 'user', content: `Parse this resume:\n\n${text}` },
          { role: 'assistant', content: resp.content },
          { role: 'user', content: `The JSON was invalid. Validation errors: ${JSON.stringify(parsed.error.issues)}. Fix and return valid JSON only.` },
        ],
        4096
      );
      trackUsage(retry.inputTokens, retry.outputTokens, settings.llmProvider!.provider);
      const retryJson = extractJSON(retry.content);
      parsed = ProfileSchema.safeParse(JSON.parse(retryJson));
    }

    if (parsed.success) {
      return { profile: parsed.data };
    }
    // Fall back to regex
    return { profile: extractContactRegex(text), error: 'JSON validation failed, using regex fallback' };
  } catch (err) {
    return { profile: extractContactRegex(text), error: String(err) };
  }
}

async function handleResolveFields(req: {
  fields: unknown[];
  profile: unknown;
  domain: string;
}) {
  const settings = await getSettings();
  if (!settings.llmProvider?.apiKey && settings.llmProvider?.provider !== 'ollama') {
    return { resolved: [], error: 'No LLM API key configured' };
  }

  const client = createLLMClient(settings.llmProvider!);
  const profileStr = JSON.stringify(req.profile, null, 2);
  const fieldsStr = JSON.stringify(req.fields, null, 2);

  const systemPrompt = FIELD_RESOLUTION_SYSTEM_PROMPT
    .replace('{{PROFILE}}', profileStr)
    .replace('{{FIELDS}}', fieldsStr);

  try {
    const resp = await client.complete(
      systemPrompt,
      [{ role: 'user', content: `Resolve these ${req.fields.length} fields for domain: ${req.domain}` }],
      2048
    );
    trackUsage(resp.inputTokens, resp.outputTokens, settings.llmProvider!.provider);

    const jsonText = extractJSON(resp.content);
    const parsed = LLMFieldResolutionSchema.safeParse(JSON.parse(jsonText));

    if (parsed.success) {
      const resolved = parsed.data.fields.map((f) => ({
        fieldId: f.fieldId,
        profileKey: f.profileKey,
        value: f.value,
        confidence: f.confidence,
        source: f.source,
        requiresApproval: false,
        fillStatus: 'pending' as const,
      }));
      return { resolved };
    }

    // Retry with error
    const retry = await client.complete(
      systemPrompt,
      [
        { role: 'user', content: `Resolve these ${req.fields.length} fields for domain: ${req.domain}` },
        { role: 'assistant', content: resp.content },
        { role: 'user', content: `Invalid JSON. Errors: ${JSON.stringify(LLMFieldResolutionSchema.safeParse(JSON.parse(jsonText)).error?.issues)}. Fix and return valid JSON only.` },
      ],
      2048
    );
    trackUsage(retry.inputTokens, retry.outputTokens, settings.llmProvider!.provider);
    const retryJson = extractJSON(retry.content);
    const retryParsed = LLMFieldResolutionSchema.safeParse(JSON.parse(retryJson));
    if (retryParsed.success) {
      return {
        resolved: retryParsed.data.fields.map((f) => ({
          fieldId: f.fieldId,
          profileKey: f.profileKey,
          value: f.value,
          confidence: f.confidence,
          source: f.source,
          requiresApproval: false,
          fillStatus: 'pending' as const,
        })),
      };
    }
    return { resolved: [], error: 'LLM resolution failed' };
  } catch (err) {
    return { resolved: [], error: String(err) };
  }
}

async function handleDraftAnswer(req: {
  fieldDescriptor: unknown;
  profile: unknown;
  jobDescription: string;
  company: string;
}) {
  const settings = await getSettings();
  if (!settings.llmProvider?.apiKey && settings.llmProvider?.provider !== 'ollama') {
    return { draft: '', error: 'No LLM API key configured' };
  }

  const client = createLLMClient(settings.llmProvider!);
  const fd = req.fieldDescriptor as { labelText?: string };
  const systemPrompt = OPEN_ENDED_ANSWER_SYSTEM_PROMPT
    .replace('{{PROFILE}}', JSON.stringify(req.profile, null, 2))
    .replace('{{JOB_DESCRIPTION}}', req.jobDescription)
    .replace('{{FIELD_LABEL}}', fd.labelText ?? 'Unknown field');

  try {
    const resp = await client.complete(
      systemPrompt,
      [{ role: 'user', content: `Generate an answer for: ${fd.labelText}` }],
      512
    );
    trackUsage(resp.inputTokens, resp.outputTokens, settings.llmProvider!.provider);
    return { draft: resp.content.trim() };
  } catch (err) {
    return { draft: '', error: String(err) };
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function extractJSON(text: string): string {
  // Try to find JSON object in text
  const match = text.match(/\{[\s\S]*\}/);
  if (match) return match[0];
  return text.trim();
}

function extractContactRegex(text: string) {
  const emailMatch = text.match(/[\w.+-]+@[\w-]+\.[\w.]+/);
  const phoneMatch = text.match(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);
  const linkedinMatch = text.match(/linkedin\.com\/in\/[\w-]+/i);
  const githubMatch = text.match(/github\.com\/[\w-]+/i);

  const nameLines = text.split('\n').slice(0, 3);
  const nameLine = nameLines.find((l) => l.trim().length > 2 && l.trim().length < 50);
  const nameParts = nameLine?.trim().split(/\s+/) ?? [];

  const links = [];
  if (linkedinMatch) links.push({ type: 'linkedin' as const, url: `https://${linkedinMatch[0]}` });
  if (githubMatch) links.push({ type: 'github' as const, url: `https://${githubMatch[0]}` });

  return {
    firstName: nameParts[0],
    lastName: nameParts[nameParts.length - 1],
    email: emailMatch?.[0],
    phone: phoneMatch?.[0],
    links: links.length > 0 ? links : undefined,
  };
}

// ─── Autofill Trigger ──────────────────────────────────────────────────────────

// Relays START_AUTOFILL from the popup/shortcut to the tab's content script.
async function triggerAutofill(tabId: number): Promise<{ started: boolean; error?: string }> {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'START_AUTOFILL', payload: { tabId } });
    return { started: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/Receiving end does not exist/i.test(msg)) {
      return { started: false, error: 'No Cinch content script on this page. Reload the page, or try a different tab (chrome:// pages are unsupported).' };
    }
    return { started: false, error: msg };
  }
}

// ─── Keyboard Shortcut ────────────────────────────────────────────────────────

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'autofill') {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      await triggerAutofill(tab.id);
    }
  }
});

// ─── Extension Install / Update ───────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/options/index.html') });
  }
});
