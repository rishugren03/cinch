// ─────────────────────────────────────────────────────────────────────────────
// Storage layer: typed wrapper around chrome.storage.local / .session
// ─────────────────────────────────────────────────────────────────────────────

import { ProfileSchema, AppSettingsSchema, ApplicationRecordSchema } from './schema';
import type { Profile, AppSettings, ApplicationRecord, ResolvedField } from './schema';
import { z } from 'zod';

const STORAGE_KEYS = {
  PROFILE: 'profile',
  SETTINGS: 'settings',
  APPLICATIONS: 'applications',
  FIELD_CACHE: 'fieldCache',
} as const;

const SESSION_KEYS = {
  CURRENT_APPLICATION: 'currentApplication',
  STEP_STATE: 'stepState',
} as const;

// ─── Profile ─────────────────────────────────────────────────────────────────

export async function getProfile(): Promise<Profile | null> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.PROFILE);
  if (!result[STORAGE_KEYS.PROFILE]) return null;
  const parsed = ProfileSchema.safeParse(result[STORAGE_KEYS.PROFILE]);
  return parsed.success ? parsed.data : null;
}

export async function setProfile(profile: Profile): Promise<void> {
  const validated = ProfileSchema.parse(profile);
  await chrome.storage.local.set({ [STORAGE_KEYS.PROFILE]: validated });
}

export async function deleteProfile(): Promise<void> {
  await chrome.storage.local.remove(STORAGE_KEYS.PROFILE);
}

// ─── Settings ────────────────────────────────────────────────────────────────

const DEFAULT_SETTINGS: AppSettings = AppSettingsSchema.parse({});

export async function getSettings(): Promise<AppSettings> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  if (!result[STORAGE_KEYS.SETTINGS]) return DEFAULT_SETTINGS;
  const parsed = AppSettingsSchema.safeParse(result[STORAGE_KEYS.SETTINGS]);
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

export async function setSettings(settings: Partial<AppSettings>): Promise<void> {
  const current = await getSettings();
  const merged = { ...current, ...settings };
  const validated = AppSettingsSchema.parse(merged);
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: validated });
}

// ─── Applications ─────────────────────────────────────────────────────────────

export async function getApplications(): Promise<ApplicationRecord[]> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.APPLICATIONS);
  if (!result[STORAGE_KEYS.APPLICATIONS]) return [];
  const arr = z.array(ApplicationRecordSchema).safeParse(result[STORAGE_KEYS.APPLICATIONS]);
  return arr.success ? arr.data : [];
}

export async function upsertApplication(record: ApplicationRecord): Promise<void> {
  const apps = await getApplications();
  const idx = apps.findIndex((a) => a.id === record.id);
  if (idx >= 0) {
    apps[idx] = record;
  } else {
    apps.push(record);
  }
  await chrome.storage.local.set({ [STORAGE_KEYS.APPLICATIONS]: apps });
}

export async function deleteApplication(id: string): Promise<void> {
  const apps = await getApplications();
  const filtered = apps.filter((a) => a.id !== id);
  await chrome.storage.local.set({ [STORAGE_KEYS.APPLICATIONS]: filtered });
}

// ─── Field Cache ─────────────────────────────────────────────────────────────

type FieldCache = Record<string, ResolvedField>;

export async function getFieldCache(): Promise<FieldCache> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.FIELD_CACHE);
  return (result[STORAGE_KEYS.FIELD_CACHE] as FieldCache) ?? {};
}

export async function getCachedField(signature: string): Promise<ResolvedField | null> {
  const cache = await getFieldCache();
  return cache[signature] ?? null;
}

export async function setCachedField(signature: string, resolved: ResolvedField): Promise<void> {
  const cache = await getFieldCache();
  cache[signature] = resolved;
  await chrome.storage.local.set({ [STORAGE_KEYS.FIELD_CACHE]: cache });
}

// ─── Answer Bank ─────────────────────────────────────────────────────────────

export async function saveToAnswerBank(
  signature: string,
  answer: string,
  company?: string
): Promise<void> {
  const profile = await getProfile();
  if (!profile) return;
  const answerBank = profile.answerBank ?? {};
  const existing = answerBank[signature];
  if (company) {
    answerBank[signature] = {
      answer: existing?.answer ?? answer,
      perCompanyOverrides: {
        ...(existing?.perCompanyOverrides ?? {}),
        [company]: answer,
      },
      updatedAt: Date.now(),
    };
  } else {
    answerBank[signature] = {
      answer,
      perCompanyOverrides: existing?.perCompanyOverrides ?? {},
      updatedAt: Date.now(),
    };
  }
  await setProfile({ ...profile, answerBank });
}

// ─── Session State ────────────────────────────────────────────────────────────

export interface StepState {
  applicationId: string;
  filledFields: Record<string, string>;
  currentStep: number;
}

export async function getStepState(): Promise<StepState | null> {
  try {
    const result = await chrome.storage.session.get(SESSION_KEYS.STEP_STATE);
    return (result[SESSION_KEYS.STEP_STATE] as StepState) ?? null;
  } catch {
    return null;
  }
}

export async function setStepState(state: StepState): Promise<void> {
  try {
    await chrome.storage.session.set({ [SESSION_KEYS.STEP_STATE]: state });
  } catch {
    // session storage not available in older browsers - ignore
  }
}

export async function clearStepState(): Promise<void> {
  try {
    await chrome.storage.session.remove(SESSION_KEYS.STEP_STATE);
  } catch {
    // ignore
  }
}

// ─── Delete All Data ──────────────────────────────────────────────────────────

export async function deleteAllData(): Promise<void> {
  await chrome.storage.local.clear();
  try {
    await chrome.storage.session.clear();
  } catch {
    // ignore
  }
}
