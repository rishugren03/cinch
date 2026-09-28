import { z } from 'zod';

// ─────────────────────────────────────────────────────────────────────────────
// Sub-schemas
// ─────────────────────────────────────────────────────────────────────────────

export const LinkSchema = z.object({
  type: z.enum(['linkedin', 'github', 'portfolio', 'other']),
  url: z.string().url(),
  label: z.string().optional(),
});

export const AddressSchema = z.object({
  street: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  zip: z.string().optional(),
  country: z.string().optional(),
});

export const EducationSchema = z.object({
  school: z.string(),
  degree: z.string().optional(),
  field: z.string().optional(),
  gpa: z.string().optional(),
  start: z.string().optional(),
  end: z.string().optional(),
  location: z.string().optional(),
  description: z.string().optional(),
});

export const ExperienceSchema = z.object({
  company: z.string(),
  title: z.string(),
  location: z.string().optional(),
  start: z.string().optional(),
  end: z.string().optional(),
  current: z.boolean().optional(),
  bullets: z.array(z.string()).optional(),
  description: z.string().optional(),
});

export const ProjectSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  url: z.string().optional(),
  technologies: z.array(z.string()).optional(),
  start: z.string().optional(),
  end: z.string().optional(),
});

export const CertificationSchema = z.object({
  name: z.string(),
  issuer: z.string().optional(),
  date: z.string().optional(),
  url: z.string().optional(),
  credentialId: z.string().optional(),
});

export const LanguageSchema = z.object({
  language: z.string(),
  proficiency: z.string().optional(),
});

export const AnswerBankEntrySchema = z.object({
  answer: z.string(),
  perCompanyOverrides: z.record(z.string(), z.string()).optional(),
  updatedAt: z.number(),
});

// ─────────────────────────────────────────────────────────────────────────────
// Main Profile Schema
// ─────────────────────────────────────────────────────────────────────────────

export const ProfileSchema = z.object({
  // Identity
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  middleName: z.string().optional(),
  preferredName: z.string().optional(),
  fullName: z.string().optional(),

  // Contact
  email: z.string().email().optional(),
  phone: z.string().optional(),
  address: AddressSchema.optional(),
  links: z.array(LinkSchema).optional(),

  // Professional summary
  summary: z.string().optional(),

  // Career details
  currentTitle: z.string().optional(),
  currentCompany: z.string().optional(),

  // Education, experience, etc.
  education: z.array(EducationSchema).optional(),
  experience: z.array(ExperienceSchema).optional(),
  skills: z.array(z.string()).optional(),
  projects: z.array(ProjectSchema).optional(),
  certifications: z.array(CertificationSchema).optional(),
  languages: z.array(LanguageSchema).optional(),

  // Work eligibility
  workAuthorization: z.string().optional(),
  requiresSponsorship: z.boolean().optional(),
  noticePeriod: z.string().optional(),
  expectedSalary: z.string().optional(),
  willingToRelocate: z.boolean().optional(),
  willingToWorkRemote: z.boolean().optional(),

  // EEO / Demographic (all optional, defaults to "prefer not to say")
  gender: z.string().optional(),
  ethnicity: z.string().optional(),
  veteranStatus: z.string().optional(),
  disabilityStatus: z.string().optional(),

  // User-defined extra fields: label -> value, e.g. { "Preferred shift": "Night" }
  customFields: z.record(z.string(), z.string()).optional(),

  // Answer bank: hash(questionSignature) -> answer
  answerBank: z.record(z.string(), AnswerBankEntrySchema).optional(),

  // Resume file stored as base64 for upload fields
  resumeFileName: z.string().optional(),
  resumeBase64: z.string().optional(),
  resumeMimeType: z.string().optional(),

  // Metadata
  updatedAt: z.number().optional(),
});

export type Profile = z.infer<typeof ProfileSchema>;
export type Education = z.infer<typeof EducationSchema>;
export type Experience = z.infer<typeof ExperienceSchema>;
export type Project = z.infer<typeof ProjectSchema>;
export type Certification = z.infer<typeof CertificationSchema>;
export type Language = z.infer<typeof LanguageSchema>;
export type Address = z.infer<typeof AddressSchema>;
export type Link = z.infer<typeof LinkSchema>;
export type AnswerBankEntry = z.infer<typeof AnswerBankEntrySchema>;

// ─────────────────────────────────────────────────────────────────────────────
// LLM Provider Settings
// ─────────────────────────────────────────────────────────────────────────────

export const LLMProviderSchema = z.object({
  provider: z.enum(['anthropic', 'openai', 'ollama', 'custom']),
  apiKey: z.string().optional(),
  baseUrl: z.string().optional(), // For ollama/custom
  model: z.string(),
  maxTokens: z.number().default(4096),
});

export type LLMProvider = z.infer<typeof LLMProviderSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// App Settings
// ─────────────────────────────────────────────────────────────────────────────

export const AppSettingsSchema = z.object({
  llmProvider: LLMProviderSchema.optional(),
  enableAutoDetect: z.boolean().default(true),
  enableHumanPacing: z.boolean().default(true),
  pacingMinMs: z.number().default(10),
  pacingMaxMs: z.number().default(60),
  maxRetries: z.number().default(3),
  showConfidenceHighlights: z.boolean().default(true),
  tokenCount: z.number().default(0),
  estimatedCostUsd: z.number().default(0),
});

export type AppSettings = z.infer<typeof AppSettingsSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Application Tracker
// ─────────────────────────────────────────────────────────────────────────────

export const ApplicationStatusSchema = z.enum([
  'filling',
  'filled',
  'submitted',
  'captcha_blocked',
  'abandoned',
]);

export const ApplicationRecordSchema = z.object({
  id: z.string(),
  company: z.string(),
  role: z.string().optional(),
  url: z.string(),
  date: z.number(),
  status: ApplicationStatusSchema,
  notes: z.string().optional(),
});

export type ApplicationRecord = z.infer<typeof ApplicationRecordSchema>;
export type ApplicationStatus = z.infer<typeof ApplicationStatusSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Field Resolution Types
// ─────────────────────────────────────────────────────────────────────────────

export const FieldTypeSchema = z.enum([
  'text',
  'textarea',
  'select',
  'combobox',
  'radio',
  'checkbox',
  'date',
  'file',
  'number',
  'tel',
  'email',
  'url',
]);

export type FieldType = z.infer<typeof FieldTypeSchema>;

export const ResolutionSourceSchema = z.enum([
  'autocomplete',
  'keyword',
  'cache',
  'llm',
  'generated',
  'answerBank',
  'custom',
  'skip',
]);

export type ResolutionSource = z.infer<typeof ResolutionSourceSchema>;

export const ResolvedFieldSchema = z.object({
  fieldId: z.string(),
  profileKey: z.string().optional(),
  value: z.string().or(z.boolean()).or(z.array(z.string())),
  confidence: z.number().min(0).max(1),
  source: ResolutionSourceSchema,
  requiresApproval: z.boolean().default(false),
  fillStatus: z.enum(['pending', 'filled', 'failed', 'skipped', 'needs_attention']).default('pending'),
});

export type ResolvedField = z.infer<typeof ResolvedFieldSchema>;

// LLM response schema for field resolution
export const LLMFieldResolutionSchema = z.object({
  fields: z.array(z.object({
    fieldId: z.string(),
    source: ResolutionSourceSchema,
    profileKey: z.string().optional(),
    value: z.string().or(z.boolean()).or(z.array(z.string())),
    confidence: z.number().min(0).max(1),
  })),
});

export type LLMFieldResolution = z.infer<typeof LLMFieldResolutionSchema>;
