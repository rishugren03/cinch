// ─────────────────────────────────────────────────────────────────────────────
// Tiered Field Resolver
// Tier 1: autocomplete attribute mapping
// Tier 2: keyword/synonym rules  
// Tier 3: signature cache
// Tier 4: LLM fallback (called from orchestrator)
// ─────────────────────────────────────────────────────────────────────────────

import type { FieldDescriptor } from './types';
import type { Profile, ResolvedField, ResolutionSource } from '../shared/schema';
import { normalizeText } from './signature';

// ─── Tier 1: Autocomplete Attribute Mapping ───────────────────────────────────

const AUTOCOMPLETE_MAP: Record<string, keyof Profile> = {
  'given-name': 'firstName',
  'additional-name': 'middleName',
  'family-name': 'lastName',
  'name': 'fullName',
  'email': 'email',
  'tel': 'phone',
  'tel-national': 'phone',
  'street-address': 'address',
  'address-line1': 'address',
  'address-level2': 'address', // city
  'address-level1': 'address', // state
  'postal-code': 'address',
  'country': 'address',
  'country-name': 'address',
  'organization': 'currentCompany',
  'organization-title': 'currentTitle',
  'url': 'links',
};

// ─── Tier 2: Keyword/Synonym Rules ────────────────────────────────────────────

interface KeywordRule {
  patterns: RegExp[];
  profileKey: keyof Profile;
  transform?: (profile: Profile) => string | boolean | undefined;
}

const KEYWORD_RULES: KeywordRule[] = [
  // Name fields
  {
    patterns: [/\bfirst\s*name\b|\bfname\b|\bgiven\s*name\b|\blegal\s*first\b/i],
    profileKey: 'firstName',
  },
  {
    patterns: [/\blast\s*name\b|\blname\b|\bfamily\s*name\b|\bsurname\b|\blegal\s*last\b/i],
    profileKey: 'lastName',
  },
  {
    patterns: [/\bmiddle\s*name\b|\bmiddle\s*initial\b/i],
    profileKey: 'middleName',
  },
  {
    patterns: [/\bfull\s*name\b|\bname\b(?!.*company)(?!.*school)/i],
    profileKey: 'fullName',
    transform: (p) => p.fullName || [p.firstName, p.lastName].filter(Boolean).join(' '),
  },
  {
    patterns: [/\bpreferred\s*name\b|\bprefer(red)?\s+to\s+be\s+called\b/i],
    profileKey: 'preferredName',
    transform: (p) => p.preferredName || p.firstName,
  },
  // Contact
  {
    patterns: [/\bemail\b|\be[\s-]?mail\s*address\b/i],
    profileKey: 'email',
  },
  {
    patterns: [/\bphone\b|\bmobile\b|\bcell\b|\btelephone\b|\btel\b/i],
    profileKey: 'phone',
  },
  // Address components - handled specially
  {
    patterns: [/\bstreet\s*address\b|\baddress\s*line\s*1\b/i],
    profileKey: 'address',
    transform: (p) => p.address?.street,
  },
  {
    patterns: [/\bcity\b|\btown\b/i],
    profileKey: 'address',
    transform: (p) => p.address?.city,
  },
  {
    patterns: [/\bstate\b|\bprovince\b|\bregion\b/i],
    profileKey: 'address',
    transform: (p) => p.address?.state,
  },
  {
    patterns: [/\bzip\b|\bpostal\s*code\b|\bpost\s*code\b/i],
    profileKey: 'address',
    transform: (p) => p.address?.zip,
  },
  {
    patterns: [/\bcountry\b/i],
    profileKey: 'address',
    transform: (p) => p.address?.country,
  },
  // Links
  {
    patterns: [/\blinkedin\b/i],
    profileKey: 'links',
    transform: (p) => p.links?.find((l) => l.type === 'linkedin')?.url,
  },
  {
    patterns: [/\bgithub\b/i],
    profileKey: 'links',
    transform: (p) => p.links?.find((l) => l.type === 'github')?.url,
  },
  {
    patterns: [/\bportfolio\b|\bwebsite\b|\bpersonal\s*site\b/i],
    profileKey: 'links',
    transform: (p) => p.links?.find((l) => l.type === 'portfolio')?.url || p.links?.find((l) => l.type === 'other')?.url,
  },
  // Professional
  {
    patterns: [/\bcurrent\s*(job\s*)?title\b|\bjob\s*title\b|\bposition\b|\brole\b/i],
    profileKey: 'currentTitle',
  },
  {
    patterns: [/\bcurrent\s*(employer|company)\b|\bemployer\b|\bcompany\b/i],
    profileKey: 'currentCompany',
  },
  {
    patterns: [/\bsummary\b|\babout\s*(me|yourself)\b|\bprofessional\s*summary\b|\bpersonal\s*statement\b/i],
    profileKey: 'summary',
  },
  // Work eligibility
  {
    patterns: [/\bwork\s*(authorization|authorisation|eligibility|permit)\b|\bvisa\s*status\b|\bwork\s*status\b|\bright\s*to\s*work\b/i],
    profileKey: 'workAuthorization',
  },
  {
    patterns: [/\b(require|need|need.+)?sponsor(ship)?\b/i],
    profileKey: 'requiresSponsorship',
  },
  {
    patterns: [/\bnotice\s*period\b|\bnotice\s*required\b|\bavailable\s*(to\s*start|date)\b/i],
    profileKey: 'noticePeriod',
  },
  {
    patterns: [/\bexpected\s*salary\b|\bdesired\s*(salary|compensation|pay)\b|\bsalary\s*expectations?\b/i],
    profileKey: 'expectedSalary',
  },
  {
    patterns: [/\brelocat(e|ion)\b/i],
    profileKey: 'willingToRelocate',
  },
  // EEO
  {
    patterns: [/\bgender\b|\bsex\b/i],
    profileKey: 'gender',
    transform: (p) => p.gender ?? 'Prefer not to say',
  },
  {
    patterns: [/\brace\b|\bethnicity\b|\bethnic\b/i],
    profileKey: 'ethnicity',
    transform: (p) => p.ethnicity ?? 'Prefer not to say',
  },
  {
    patterns: [/\bveter(an)?\s*(status)?\b/i],
    profileKey: 'veteranStatus',
    transform: (p) => p.veteranStatus ?? 'I am not a protected veteran',
  },
  {
    patterns: [/\bdisabilit(y|ies)\b/i],
    profileKey: 'disabilityStatus',
    transform: (p) => p.disabilityStatus ?? 'I do not have a disability',
  },
];

// ─── Value Getters ────────────────────────────────────────────────────────────

export function getProfileValue(profile: Profile, key: keyof Profile): string | boolean | undefined {
  const val = profile[key];
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') return val;
  if (typeof val === 'number') return String(val);
  return undefined;
}

// ─── Tier 1: Autocomplete ─────────────────────────────────────────────────────

export function resolveByAutocomplete(
  fd: FieldDescriptor,
  profile: Profile
): ResolvedField | null {
  const ac = (fd.autocompleteAttr ?? '').toLowerCase().trim();
  if (!ac) return null;

  const profileKey = AUTOCOMPLETE_MAP[ac];
  if (!profileKey) return null;

  const rule = KEYWORD_RULES.find((r) => r.profileKey === profileKey);
  const value = rule?.transform ? rule.transform(profile) : getProfileValue(profile, profileKey);

  if (value === undefined || value === '') return null;

  return {
    fieldId: fd.id,
    profileKey,
    value,
    confidence: 1.0,
    source: 'autocomplete' as ResolutionSource,
    requiresApproval: false,
    fillStatus: 'pending',
  };
}

// ─── Tier 2: Keyword Rules ────────────────────────────────────────────────────

export function resolveByKeyword(
  fd: FieldDescriptor,
  profile: Profile
): ResolvedField | null {
  const searchText = normalizeText(
    [fd.labelText, fd.placeholder, fd.ariaLabel, fd.nameAttr, fd.nearbyText]
      .filter(Boolean)
      .join(' ')
  );

  for (const rule of KEYWORD_RULES) {
    for (const pattern of rule.patterns) {
      if (pattern.test(searchText)) {
        const value = rule.transform
          ? rule.transform(profile)
          : getProfileValue(profile, rule.profileKey);

        if (value === undefined || value === '') continue;

        return {
          fieldId: fd.id,
          profileKey: rule.profileKey,
          value,
          confidence: 0.85,
          source: 'keyword' as ResolutionSource,
          requiresApproval: false,
          fillStatus: 'pending',
        };
      }
    }
  }

  return null;
}

// ─── Tier 3: Cache Lookup ─────────────────────────────────────────────────────

export async function resolveByCache(
  fd: FieldDescriptor
): Promise<ResolvedField | null> {
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'GET_FIELD_CACHE',
      payload: { signature: fd.signature },
    }) as ResolvedField | null;
    return response;
  } catch {
    return null;
  }
}

// ─── Tier 0: Resume File Upload ────────────────────────────────────────────────

// A resume upload is not an ambiguous mapping - the stored resume is the only
// possible value, so it is resolved deterministically instead of via the LLM
// (which has no value to put in a file input). Only resume/CV style inputs
// qualify; "Cover Letter", "Photo" and similar inputs are left untouched so we
// never drop a resume PDF into the wrong slot.
const RESUME_FILE_PATTERN = /\b(resume|cv|curriculum\s+vitae)\b/i;
const RESUME_MIME_PATTERN =
  /\.(pdf|docx?|rtf|txt)\b|\bapplication\/(pdf|msword|vnd\.openxmlformats-officedocument|rtf|text)\b/i;

// Signals for a different kind of upload. These veto the match outright: a label
// reading "Cover Letter" wins even if some other attribute happens to say
// "resume", because mis-filling that slot is worse than skipping it.
const NON_RESUME_FILE_PATTERN =
  /\b(cover\s*letter|transcript|diploma|portfolio|photo|avatar|headshot|signature|identification|id\s*card|passport)\b/i;

export function isResumeFileField(fd: FieldDescriptor, profile: Profile): boolean {
  if (fd.type !== 'file') return false;
  if (!profile.resumeBase64 || !profile.resumeFileName) return false;

  const searchText = normalizeText(
    [fd.labelText, fd.ariaLabel, fd.nameAttr, fd.placeholder, fd.nearbyText]
      .filter(Boolean)
      .join(' ')
  );
  if (NON_RESUME_FILE_PATTERN.test(searchText)) return false;
  if (!RESUME_FILE_PATTERN.test(searchText)) return false;

  // An accept list that excludes documents means this is not a resume slot.
  if (fd.acceptAttr && !RESUME_MIME_PATTERN.test(fd.acceptAttr)) return false;

  return true;
}

export function resolveResumeFile(
  fd: FieldDescriptor,
  profile: Profile
): ResolvedField | null {
  if (!isResumeFileField(fd, profile)) return null;

  return {
    fieldId: fd.id,
    profileKey: 'resumeFileName',
    value: profile.resumeFileName!,
    confidence: 1.0,
    source: 'keyword' as ResolutionSource,
    requiresApproval: false,
    fillStatus: 'pending',
  };
}

// ─── Tier 2b: User-Defined Custom Fields ───────────────────────────────────────

// Lets a user supply answers for anything the built-in rules do not cover.
// A custom field matches when its label appears in the form field's text.
export function resolveByCustomField(
  fd: FieldDescriptor,
  profile: Profile
): ResolvedField | null {
  const custom = profile.customFields;
  if (!custom) return null;

  const searchText = normalizeText(
    [fd.labelText, fd.placeholder, fd.ariaLabel, fd.nameAttr, fd.nearbyText]
      .filter(Boolean)
      .join(' ')
  );
  if (!searchText) return null;

  // Longest label first so "preferred shift" wins over a bare "shift".
  const candidates = Object.entries(custom)
    .filter(([key, value]) => key.trim() && value.trim())
    .sort((a, b) => b[0].length - a[0].length);

  for (const [key, value] of candidates) {
    const needle = normalizeText(key);
    if (!needle) continue;
    // normalizeText strips regex metacharacters, so this is already safe to
    // inline; the word boundary stops "visa" from matching "advisor".
    if (!new RegExp(`\\b${needle}\\b`).test(searchText)) continue;

    return {
      fieldId: fd.id,
      profileKey: `customFields.${key}`,
      value: value.trim(),
      confidence: 0.9,
      source: 'custom' as ResolutionSource,
      requiresApproval: false,
      fillStatus: 'pending',
    };
  }

  return null;
}

// ─── Main Resolve Function ────────────────────────────────────────────────────

export async function resolveField(
  fd: FieldDescriptor,
  profile: Profile
): Promise<ResolvedField | null> {
  // Tier 0
  const t0 = resolveResumeFile(fd, profile);
  if (t0) return t0;

  // Tier 1
  const t1 = resolveByAutocomplete(fd, profile);
  if (t1) return t1;

  // Tier 2
  const t2 = resolveByKeyword(fd, profile);
  if (t2) return t2;

  // Tier 2b
  const t2b = resolveByCustomField(fd, profile);
  if (t2b) return t2b;

  // Tier 3
  const t3 = await resolveByCache(fd);
  if (t3) return t3;

  return null;
}

export async function resolveFields(
  descriptors: FieldDescriptor[],
  profile: Profile,
  domain: string
): Promise<ResolvedField[]> {
  const results: ResolvedField[] = [];
  const unresolvedDescriptors: FieldDescriptor[] = [];

  for (const fd of descriptors) {
    const resolved = await resolveField(fd, profile);
    if (resolved) {
      results.push(resolved);
    } else {
      unresolvedDescriptors.push(fd);
    }
  }

  // Tier 4: LLM fallback for remaining unresolved fields.
  // File inputs are dropped: any resume slot was already handled by Tier 0, and
  // the model has no meaningful value to put in the rest.
  const llmDescriptors = unresolvedDescriptors.filter((d) => d.type !== 'file');
  if (llmDescriptors.length > 0) {
    try {
      const compact = llmDescriptors.map((d) => ({
        id: d.id,
        type: d.type,
        labelText: d.labelText,
        placeholder: d.placeholder,
        ariaLabel: d.ariaLabel,
        autocompleteAttr: d.autocompleteAttr,
        name: d.nameAttr,
        nearbyText: d.nearbyText,
        options: d.options,
        required: d.required,
        signature: d.signature,
      }));

      // resumeBase64 is megabytes of base64 - keep it out of the prompt.
      const { resumeBase64: _resumeData, ...llmProfile } = profile;

      const llmResp = await chrome.runtime.sendMessage({
        type: 'LLM_RESOLVE_FIELDS',
        payload: { fields: compact, profile: llmProfile, domain },
      }) as { resolved?: ResolvedField[]; error?: string };

      if (llmResp?.resolved && Array.isArray(llmResp.resolved)) {
        for (const llmRes of llmResp.resolved) {
          if (llmRes && llmRes.value !== undefined && llmRes.value !== '') {
            results.push({
              ...llmRes,
              source: 'llm',
              fillStatus: 'pending',
            });
          }
        }
      }
    } catch {
      // Fall through if background LLM fails
    }
  }

  return results;
}

// ─── Check if textarea is open-ended ─────────────────────────────────────────

const OPEN_ENDED_PATTERNS = [
  /\bwhy\s+(do\s+you\s+want|are\s+you\s+interested)\b/i,
  /\btell\s+us\s+about\b/i,
  /\bcover\s*letter\b/i,
  /\badditional\s*(information|comments?)\b/i,
  /\bdescribe\b.*\bexperience\b/i,
  /\bwhat\s+make[s]?\s+you\b/i,
  /\bhow\s+did\s+you\s+hear\b/i,
  /\bintroduce\s+yourself\b/i,
];

export function isOpenEndedField(fd: FieldDescriptor): boolean {
  if (fd.type !== 'textarea') return false;
  const text = [fd.labelText, fd.placeholder, fd.ariaLabel].join(' ');
  return OPEN_ENDED_PATTERNS.some((p) => p.test(text));
}
