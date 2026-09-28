// ─────────────────────────────────────────────────────────────────────────────
// Typed message passing between background, content scripts, and popup/options
// ─────────────────────────────────────────────────────────────────────────────

import type { Profile, AppSettings, ResolvedField, ApplicationRecord } from './schema';

// ─── Message Types ────────────────────────────────────────────────────────────

export type MessageMap = {
  // Profile management
  GET_PROFILE: { req: Record<string, never>; res: Profile | null };
  SET_PROFILE: { req: { profile: Profile }; res: { success: boolean } };
  DELETE_PROFILE: { req: Record<string, never>; res: { success: boolean } };

  // Settings
  GET_SETTINGS: { req: Record<string, never>; res: AppSettings };
  SET_SETTINGS: { req: { settings: Partial<AppSettings> }; res: { success: boolean } };

  // LLM
  LLM_PARSE_RESUME: { req: { text: string }; res: { profile: Profile; error?: string } };
  LLM_RESOLVE_FIELDS: {
    req: {
      fields: CompactFieldDescriptor[];
      profile: Omit<Profile, 'resumeBase64'>;
      domain: string;
    };
    res: { resolved: ResolvedField[]; error?: string };
  };
  LLM_DRAFT_ANSWER: {
    req: {
      fieldDescriptor: CompactFieldDescriptor;
      profile: Omit<Profile, 'resumeBase64'>;
      jobDescription: string;
      company: string;
    };
    res: { draft: string; error?: string };
  };
  GET_TOKEN_USAGE: { req: Record<string, never>; res: { tokenCount: number; estimatedCostUsd: number } };

  // Autofill orchestration
  START_AUTOFILL: { req: { tabId: number }; res: { started: boolean; error?: string } };
  AUTOFILL_COMPLETE: { req: { tabId: number; results: ResolvedField[]; frameId: number }; res: Record<string, never> };
  AUTOFILL_FIELD_STATUS: { req: { fieldId: string; status: ResolvedField['fillStatus']; frameId: number }; res: Record<string, never> };

  // Frame communication (content script <-> content script)
  SCAN_FRAME: { req: { requestId: string }; res: { descriptors: CompactFieldDescriptor[] } };
  FILL_FRAME_FIELDS: { req: { resolvedFields: ResolvedField[] }; res: { results: ResolvedField[] } };

  // Application tracker
  GET_APPLICATIONS: { req: Record<string, never>; res: ApplicationRecord[] };
  UPSERT_APPLICATION: { req: { record: ApplicationRecord }; res: { success: boolean } };
  DELETE_APPLICATION: { req: { id: string }; res: { success: boolean } };

  // Answer bank
  SAVE_TO_ANSWER_BANK: {
    req: { signature: string; answer: string; company?: string };
    res: { success: boolean };
  };

  // Cache operations
  GET_FIELD_CACHE: { req: { signature: string }; res: ResolvedField | null };
  SET_FIELD_CACHE: { req: { signature: string; resolved: ResolvedField }; res: { success: boolean } };
};

export type MessageType = keyof MessageMap;

// Compact field descriptor for sending to LLM (minimal data)
export interface CompactFieldDescriptor {
  id: string;
  type: string;
  labelText: string;
  placeholder?: string;
  ariaLabel?: string;
  autocompleteAttr?: string;
  name?: string;
  nearbyText?: string;
  options?: string[];
  required?: boolean;
  signature: string;
}

// ─── Typed sendMessage ────────────────────────────────────────────────────────

export function sendMessage<T extends MessageType>(
  type: T,
  payload: MessageMap[T]['req']
): Promise<MessageMap[T]['res']> {
  return chrome.runtime.sendMessage({ type, payload });
}

export function sendTabMessage<T extends MessageType>(
  tabId: number,
  type: T,
  payload: MessageMap[T]['req'],
  frameId?: number
): Promise<MessageMap[T]['res']> {
  const options: chrome.tabs.MessageSendOptions = frameId !== undefined ? { frameId } : {};
  return chrome.tabs.sendMessage(tabId, { type, payload }, options);
}

// ─── Message Handler ──────────────────────────────────────────────────────────

export type MessageHandler<T extends MessageType> = (
  payload: MessageMap[T]['req'],
  sender: chrome.runtime.MessageSender
) => Promise<MessageMap[T]['res']> | MessageMap[T]['res'];

export interface TypedMessage<T extends MessageType = MessageType> {
  type: T;
  payload: MessageMap[T]['req'];
}

export function isMessage<T extends MessageType>(
  msg: unknown,
  type: T
): msg is TypedMessage<T> {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    'type' in msg &&
    (msg as { type: string }).type === type
  );
}
