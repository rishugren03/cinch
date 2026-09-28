import React, { useEffect, useRef, useState } from 'react';
import { sendMessage } from '../shared/messages';
import { extractTextFromFile } from '../shared/resume-parser';
import { useStoredResumeFile } from '../shared/resume-input';
import type { Profile, AppSettings, ApplicationRecord, LLMProvider, Link } from '../shared/schema';

type Tab = 'profile' | 'llm' | 'tracker' | 'data';

const DEFAULT_PROVIDER: LLMProvider['provider'] = 'openai';

const DEFAULT_MODELS: Record<LLMProvider['provider'], string> = {
  openai: 'gpt-4o',
  anthropic: 'claude-3-5-sonnet-20240620',
  ollama: 'llama3.1',
  custom: 'gpt-4o-mini',
};

// chrome.storage.local caps at 10MB and base64 inflates by a third, so reject
// anything that would not fit well inside the quota instead of failing at save.
const MAX_RESUME_BYTES = 5 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function base64ByteLength(base64: string): number {
  return Math.round((base64.length * 3) / 4);
}

// Auto-prefix bare domains so "linkedin.com/in/jane" still validates.
function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function isValidUrl(raw: string): boolean {
  try {
    const parsed = new URL(normalizeUrl(raw));
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function getLink(profile: Profile, type: Link['type']): string {
  return profile.links?.find((l) => l.type === type)?.url ?? '';
}

interface CustomRow {
  id: number;
  key: string;
  value: string;
}

function toCustomRows(custom: Profile['customFields']): CustomRow[] {
  return Object.entries(custom || {}).map(([key, value], id) => ({ id, key, value }));
}

// Rows without a label are dropped; the record is omitted entirely when empty so
// the stored profile stays clean.
function fromCustomRows(rows: CustomRow[]): Profile['customFields'] {
  const record: Record<string, string> = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (key) record[key] = row.value.trim();
  }
  return Object.keys(record).length > 0 ? record : undefined;
}

function setLink(profile: Profile, type: Link['type'], url: string): Profile {
  const remaining = (profile.links ?? []).filter((l) => l.type !== type);
  const value = url.trim();
  return {
    ...profile,
    links: value ? [...remaining, { type, url: normalizeUrl(value) }] : remaining,
  };
}

export const Options: React.FC = () => {
  const [activeTab, setActiveTab] = useState<Tab>('profile');
  const [profile, setProfile] = useState<Profile>({});
  const [settings, setSettings] = useState<AppSettings>({
    enableAutoDetect: true,
    enableHumanPacing: true,
    pacingMinMs: 10,
    pacingMaxMs: 60,
    maxRetries: 3,
    showConfidenceHighlights: true,
    tokenCount: 0,
    estimatedCostUsd: 0,
  });
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [parsingResume, setParsingResume] = useState<boolean>(false);
  const [resumeError, setResumeError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<boolean>(false);
  // Custom fields are edited as a list, not a record: a blank new row cannot be
  // keyed by "" without colliding with every other blank row.
  const [customRows, setCustomRows] = useState<CustomRow[]>([]);
  const [nextRowId, setNextRowId] = useState(0);
  const resumeInputRef = useRef<HTMLInputElement>(null);

  // Show the previously uploaded resume in the native control, not "No file chosen".
  useStoredResumeFile(resumeInputRef, profile);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [p, s, apps] = await Promise.all([
        sendMessage('GET_PROFILE', {}),
        sendMessage('GET_SETTINGS', {}),
        sendMessage('GET_APPLICATIONS', {}),
      ]);
      if (p) setProfile(p);
      if (p) setCustomRows(toCustomRows(p.customFields));
      if (s) setSettings(s);
      if (apps && Array.isArray(apps)) setApplications(apps);
    } catch (e) {
      console.error('Failed to load options data:', e);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveProfile = async () => {
    // LinkSchema requires a valid URL, so catch a bad one here rather than
    // letting zod throw an opaque error out of the save.
    const badLink = profile.links?.find((l) => l.url && !isValidUrl(l.url));
    if (badLink) {
      setSaveError(`"${badLink.url}" is not a valid URL.`);
      return;
    }
    setSaveError(null);

    const updated: Profile = {
      ...profile,
      customFields: fromCustomRows(customRows),
      updatedAt: Date.now(),
    };
    try {
      await sendMessage('SET_PROFILE', { profile: updated });
      setProfile(updated);
      flashMsg('Profile saved successfully!');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save your profile.');
    }
  };

  const handleResumeUpload = async (file: File) => {
    setResumeError(null);

    if (file.size > MAX_RESUME_BYTES) {
      setResumeError(
        `"${file.name}" is ${formatBytes(file.size)}. Extension storage holds 10MB, so resumes must be under ${formatBytes(MAX_RESUME_BYTES)}.`
      );
      return;
    }

    setParsingResume(true);
    try {
      const parsedFile = await extractTextFromFile(file);

      // Persist the file itself straight away, so autofill always has a resume
      // to attach even if the user navigates away before saving the form.
      const withResume: Profile = {
        ...profile,
        resumeFileName: parsedFile.fileName,
        resumeBase64: parsedFile.base64,
        resumeMimeType: parsedFile.mimeType,
        updatedAt: Date.now(),
      };
      await sendMessage('SET_PROFILE', { profile: withResume });
      setProfile(withResume);
      flashMsg(`Resume "${parsedFile.fileName}" saved (${formatBytes(file.size)}).`);

      // Then try to read it and fill the form in. These land in local state
      // only, so the user reviews them before "Save Profile Changes" persists
      // anything. Short text usually means a scan with no text layer.
      if (parsedFile.text.trim().length < 40) {
        setResumeError(
          'Almost no text could be read from that file. If it is a scanned image, export a text-based PDF or use a DOCX instead.'
        );
        return;
      }

      const res = await sendMessage('LLM_PARSE_RESUME', { text: parsedFile.text });
      if (res.profile) {
        const { resumeBase64: _b64, resumeFileName: _name, resumeMimeType: _mime, ...parsedFields } = res.profile;
        setProfile((prev) => ({ ...prev, ...parsedFields }));
        flashMsg(
          res.error
            ? `Resume saved, but parsing was incomplete (${res.error}). Review the fields, then save.`
            : 'Resume saved and profile fields filled in - review them, then save.'
        );
      }
    } catch (err) {
      setResumeError(err instanceof Error ? err.message : 'Could not read that file.');
    } finally {
      setParsingResume(false);
    }
  };

  const handleRemoveResume = async () => {
    setResumeError(null);
    const { resumeBase64: _b64, resumeFileName: _name, resumeMimeType: _mime, ...rest } = profile;
    await sendMessage('SET_PROFILE', { profile: { ...rest, updatedAt: Date.now() } });
    setProfile(rest);
    flashMsg('Resume removed from your profile.');
  };

  const handleSaveSettings = async () => {
    await sendMessage('SET_SETTINGS', { settings });
    flashMsg('Settings updated!');
  };

  const flashMsg = (msg: string) => {
    setSavedMsg(msg);
    setTimeout(() => setSavedMsg(null), 3000);
  };

  const handleExportJSON = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(profile, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `cinch-profile-${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileReader = new FileReader();
    if (e.target.files && e.target.files[0]) {
      fileReader.readAsText(e.target.files[0], 'UTF-8');
      fileReader.onload = async (event) => {
        try {
          const imported = JSON.parse(event.target?.result as string);
          await sendMessage('SET_PROFILE', { profile: imported });
          setProfile(imported);
          setCustomRows(toCustomRows(imported.customFields));
          flashMsg('Profile imported successfully!');
        } catch (err) {
          alert('Invalid JSON file format.');
        }
      };
    }
  };

  const handleDeleteAll = async () => {
    if (confirm('Are you sure you want to delete all profile data? This cannot be undone.')) {
      await sendMessage('DELETE_PROFILE', {});
      setProfile({});
      setCustomRows([]);
      flashMsg('All profile data deleted.');
    }
  };

  const handleExportCSV = () => {
    if (applications.length === 0) {
      alert('No application records to export.');
      return;
    }
    const headers = ['ID', 'Company', 'Role', 'URL', 'Status', 'Date', 'Notes'];
    const rows = applications.map((a) => [
      a.id,
      `"${a.company.replace(/"/g, '""')}"`,
      `"${(a.role || '').replace(/"/g, '""')}"`,
      `"${a.url.replace(/"/g, '""')}"`,
      a.status,
      new Date(a.date).toISOString(),
      `"${(a.notes || '').replace(/"/g, '""')}"`,
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `job-applications-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen text-slate-400">
        <div className="flex items-center space-x-2">
          <div className="w-5 h-5 border-2 border-slate-500 border-t-transparent rounded-full animate-spin"></div>
          <span>Loading settings…</span>
        </div>
      </div>
    );
  }

  const filteredApps = applications.filter(
    (app) =>
      app.company.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (app.role && app.role.toLowerCase().includes(searchQuery.toLowerCase())) ||
      app.url.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="max-w-6xl mx-auto px-6 py-8">
      {/* Top Header */}
      <div className="flex items-center justify-between pb-6 border-b border-slate-800 mb-8">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-md bg-[#2f5fd0] flex items-center justify-center font-semibold text-sm text-white">
            C
          </div>
          <div>
            <h1 className="text-lg font-semibold text-slate-100 tracking-tight">Cinch</h1>
            <p className="text-xs text-slate-500">Profile, LLM keys, and application history</p>
          </div>
        </div>

        {savedMsg && (
          <div className="px-3 py-1.5 bg-emerald-950/40 border border-emerald-800/60 text-emerald-300 text-xs rounded-md" role="status">
            {savedMsg}
          </div>
        )}
      </div>

      {/* Tabs Header */}
      <div className="flex gap-1 border-b border-slate-800 mb-8">
        {(['profile', 'llm', 'tracker', 'data'] as Tab[]).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2.5 text-sm -mb-px border-b-2 transition-colors ${
              activeTab === tab
                ? 'border-[#5b8def] text-slate-200'
                : 'border-transparent text-slate-500 hover:text-slate-300'
            }`}
          >
            {tab === 'profile' && 'Profile'}
            {tab === 'llm' && 'LLM'}
            {tab === 'tracker' && 'Applications'}
            {tab === 'data' && 'Data'}
          </button>
        ))}
      </div>

      {/* Tab 1: Profile Editor */}
      {activeTab === 'profile' && (
        <div className="space-y-8">
          {/* Resume Upload */}
          <div className="card space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <h2 className="text-base font-semibold text-slate-200">Resume</h2>
              {profile.resumeFileName && !parsingResume && (
                <button
                  onClick={handleRemoveResume}
                  className="text-xs text-slate-500 hover:text-rose-300 transition-colors"
                >
                  Remove
                </button>
              )}
            </div>

            {profile.resumeFileName && (
              <div className="flex items-center gap-3 px-4 py-3 bg-slate-900 border border-slate-800 rounded-md">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-200 truncate">{profile.resumeFileName}</p>
                  <p className="text-[11px] text-slate-500">
                    {profile.resumeBase64
                      ? `${formatBytes(base64ByteLength(profile.resumeBase64))} stored - will be attached to resume upload fields`
                      : 'Filename saved, but no file data attached - re-upload'}
                  </p>
                </div>
              </div>
            )}

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  handleResumeUpload(e.dataTransfer.files[0]);
                }
              }}
              className={`drop-zone rounded-md p-5 text-center cursor-pointer ${dragOver ? 'active' : ''}`}
            >
              <input
                type="file"
                id="dashboard-resume-input"
                ref={resumeInputRef}
                accept=".pdf,.docx,.txt"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    handleResumeUpload(e.target.files[0]);
                    // Allow re-selecting the same file after an error.
                    e.target.value = '';
                  }
                }}
              />
              <label htmlFor="dashboard-resume-input" className="cursor-pointer block">
                {parsingResume ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-2">
                    <div className="w-5 h-5 border-2 border-slate-500 border-t-transparent rounded-full animate-spin" aria-hidden="true"></div>
                    <span className="text-xs text-slate-400">Reading resume…</span>
                  </div>
                ) : (
                  <div className="space-y-1.5 py-1">
                    <p className="text-sm font-medium text-slate-200">
                      {profile.resumeFileName ? 'Replace Resume' : 'Upload Resume'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      PDF, DOCX, or TXT. Drag &amp; drop or click to select.
                    </p>
                    <p className="text-[11px] text-slate-600">
                      Stores the file for autofill and fills in the profile fields below.
                    </p>
                  </div>
                )}
              </label>
            </div>

            {resumeError && (
              <div className="px-3 py-2.5 bg-red-950/40 border border-red-800/60 text-red-300 text-xs rounded-md" role="alert">
                {resumeError}
              </div>
            )}
          </div>

          {/* Identity & Contact */}
          <div className="card space-y-4">
            <h2 className="text-base font-semibold text-slate-200 border-b border-slate-800 pb-2">Identity & Contact</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">First Name</label>
                <input
                  type="text"
                  value={profile.firstName || ''}
                  onChange={(e) => setProfile({ ...profile, firstName: e.target.value })}
                  className="input-field"
                  placeholder="Jane"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Last Name</label>
                <input
                  type="text"
                  value={profile.lastName || ''}
                  onChange={(e) => setProfile({ ...profile, lastName: e.target.value })}
                  className="input-field"
                  placeholder="Doe"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Preferred / Full Name</label>
                <input
                  type="text"
                  value={profile.fullName || ''}
                  onChange={(e) => setProfile({ ...profile, fullName: e.target.value })}
                  className="input-field"
                  placeholder="Jane Doe"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Email Address</label>
                <input
                  type="email"
                  value={profile.email || ''}
                  onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                  className="input-field"
                  placeholder="jane.doe@example.com"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Phone Number</label>
                <input
                  type="tel"
                  value={profile.phone || ''}
                  onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                  className="input-field"
                  placeholder="+1 (555) 000-0000"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Professional Summary</label>
              <textarea
                rows={3}
                value={profile.summary || ''}
                onChange={(e) => setProfile({ ...profile, summary: e.target.value })}
                className="input-field"
                placeholder="Senior Full Stack Software Engineer with 6+ years of experience in TypeScript, React, and Node.js..."
              />
            </div>
          </div>

          {/* Links */}
          <div className="card space-y-4">
            <h2 className="text-base font-semibold text-slate-200 border-b border-slate-800 pb-2">Links</h2>
            <p className="text-xs text-slate-500 -mt-2">
              AutoFill recognises these labels and pastes the matching link.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(
                [
                  ['linkedin', 'LinkedIn Profile', 'linkedin.com/in/janedoe'],
                  ['github', 'GitHub Profile', 'github.com/janedoe'],
                  ['portfolio', 'Portfolio / Website', 'janedoe.dev'],
                  ['other', 'Other Link', 'https://...'],
                ] as const
              ).map(([type, label, placeholder]) => {
                const current = getLink(profile, type);
                const invalid = current.length > 0 && !isValidUrl(current);
                return (
                  <div key={type}>
                    <label className="block text-xs text-slate-400 mb-1">{label}</label>
                    <input
                      type="url"
                      value={current}
                      onChange={(e) => setProfile(setLink(profile, type, e.target.value))}
                      className={`input-field ${invalid ? 'border-rose-500 focus:border-rose-500' : ''}`}
                      placeholder={placeholder}
                    />
                    {invalid && <p className="text-[11px] text-rose-400 mt-1">Not a valid URL</p>}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Additional Information */}
          <div className="card space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <h2 className="text-base font-semibold text-slate-200">Additional Information</h2>
              <button
                onClick={() => {
                  const id = nextRowId;
                  setNextRowId(id + 1);
                  setCustomRows([...customRows, { id, key: '', value: '' }]);
                }}
                className="text-xs font-semibold text-[#5b8def] hover:text-[#7ba3f5] transition-colors"
              >
                + Add field
              </button>
            </div>
            <p className="text-xs text-slate-500 -mt-2">
              Name any question the sections above do not cover. When a form asks something matching the
              field name, AutoFill answers with the value you enter here.
            </p>

            {customRows.length === 0 ? (
              <p className="text-xs text-slate-500 italic py-2">
                No additional fields yet. Use &ldquo;+ Add field&rdquo; to create one.
              </p>
            ) : (
              <div className="space-y-2">
                {customRows.map((row) => (
                  <div key={row.id} className="flex gap-2 items-start">
                    <input
                      type="text"
                      value={row.key}
                      placeholder="Field name (e.g. Preferred shift)"
                      onChange={(e) =>
                        setCustomRows(
                          customRows.map((r) => (r.id === row.id ? { ...r, key: e.target.value } : r))
                        )
                      }
                      className="input-field flex-1 min-w-0"
                    />
                    <input
                      type="text"
                      value={row.value}
                      placeholder="Value to answer with"
                      onChange={(e) =>
                        setCustomRows(
                          customRows.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r))
                        )
                      }
                      className="input-field flex-1 min-w-0"
                    />
                    <button
                      onClick={() => setCustomRows(customRows.filter((r) => r.id !== row.id))}
                      title="Remove field"
                      aria-label={`Remove custom field ${row.key || 'unnamed'}`}
                      className="shrink-0 px-2.5 py-2 text-slate-500 hover:text-rose-300 hover:bg-rose-950/40 rounded-md transition-colors"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Current Role & Work Authorization */}
          <div className="card space-y-4">
            <h2 className="text-base font-semibold text-slate-200 border-b border-slate-800 pb-2">Career & Work Authorization</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Current Job Title</label>
                <input
                  type="text"
                  value={profile.currentTitle || ''}
                  onChange={(e) => setProfile({ ...profile, currentTitle: e.target.value })}
                  className="input-field"
                  placeholder="Senior Software Engineer"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Current Company</label>
                <input
                  type="text"
                  value={profile.currentCompany || ''}
                  onChange={(e) => setProfile({ ...profile, currentCompany: e.target.value })}
                  className="input-field"
                  placeholder="Acme Corp"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Work Authorization</label>
                <input
                  type="text"
                  value={profile.workAuthorization || ''}
                  onChange={(e) => setProfile({ ...profile, workAuthorization: e.target.value })}
                  className="input-field"
                  placeholder="US Citizen / Permanent Resident"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Notice Period</label>
                <input
                  type="text"
                  value={profile.noticePeriod || ''}
                  onChange={(e) => setProfile({ ...profile, noticePeriod: e.target.value })}
                  className="input-field"
                  placeholder="2 weeks"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Expected Salary</label>
                <input
                  type="text"
                  value={profile.expectedSalary || ''}
                  onChange={(e) => setProfile({ ...profile, expectedSalary: e.target.value })}
                  className="input-field"
                  placeholder="$140,000"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-6 pt-2">
              <label className="flex items-center space-x-2 text-sm text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(profile.requiresSponsorship)}
                  onChange={(e) => setProfile({ ...profile, requiresSponsorship: e.target.checked })}
                  className="rounded border-slate-700 bg-slate-900 text-[#2f5fd0] focus:ring-[#5b8def]"
                />
                <span>Requires Visa Sponsorship</span>
              </label>

              <label className="flex items-center space-x-2 text-sm text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(profile.willingToRelocate)}
                  onChange={(e) => setProfile({ ...profile, willingToRelocate: e.target.checked })}
                  className="rounded border-slate-700 bg-slate-900 text-[#2f5fd0] focus:ring-[#5b8def]"
                />
                <span>Willing to Relocate</span>
              </label>

              <label className="flex items-center space-x-2 text-sm text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(profile.willingToWorkRemote)}
                  onChange={(e) => setProfile({ ...profile, willingToWorkRemote: e.target.checked })}
                  className="rounded border-slate-700 bg-slate-900 text-[#2f5fd0] focus:ring-[#5b8def]"
                />
                <span>Willing to Work Remote</span>
              </label>
            </div>
          </div>

          {/* EEO / Demographics */}
          <div className="card space-y-4">
            <h2 className="text-base font-semibold text-slate-200 border-b border-slate-800 pb-2">Demographic & EEO Preferences</h2>
            <p className="text-xs text-slate-400">Used for voluntary equalizer fields. Select your preferred options.</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Gender</label>
                <input
                  type="text"
                  value={profile.gender || ''}
                  onChange={(e) => setProfile({ ...profile, gender: e.target.value })}
                  className="input-field"
                  placeholder="Decline to Self-Identify / Male / Female"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Race / Ethnicity</label>
                <input
                  type="text"
                  value={profile.ethnicity || ''}
                  onChange={(e) => setProfile({ ...profile, ethnicity: e.target.value })}
                  className="input-field"
                  placeholder="Decline to Self-Identify"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Veteran Status</label>
                <input
                  type="text"
                  value={profile.veteranStatus || ''}
                  onChange={(e) => setProfile({ ...profile, veteranStatus: e.target.value })}
                  className="input-field"
                  placeholder="I am not a protected veteran"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Disability Status</label>
                <input
                  type="text"
                  value={profile.disabilityStatus || ''}
                  onChange={(e) => setProfile({ ...profile, disabilityStatus: e.target.value })}
                  className="input-field"
                  placeholder="No, I don't have a disability"
                />
              </div>
            </div>
          </div>

          {/* Save Profile Button */}
          <div className="flex items-center justify-end gap-4 pt-4">
            {saveError && (
              <span className="text-xs text-red-300 bg-red-950/40 border border-red-800/60 rounded-md px-3 py-2" role="alert">
                {saveError}
              </span>
            )}
            <button
              onClick={handleSaveProfile}
              className="px-6 py-3 bg-[#2f5fd0] hover:bg-[#3a6ce0] font-medium text-white rounded-md transition-colors"
            >
              Save Profile Changes
            </button>
          </div>
        </div>
      )}

      {/* Tab 2: LLM Settings */}
      {activeTab === 'llm' && (
        <div className="card space-y-6 max-w-2xl">
          <h2 className="text-base font-semibold text-slate-200 border-b border-slate-800 pb-2">LLM Provider Configuration</h2>

          <div>
            <label className="block text-xs text-slate-400 mb-1">LLM Provider</label>
            <select
              value={settings.llmProvider?.provider || DEFAULT_PROVIDER}
              onChange={(e) => {
                const provider = e.target.value as LLMProvider['provider'];
                setSettings({
                  ...settings,
                  llmProvider: {
                    provider,
                    apiKey: settings.llmProvider?.apiKey || '',
                    model: DEFAULT_MODELS[provider],
                    maxTokens: settings.llmProvider?.maxTokens || 4096,
                  },
                });
              }}
              className="input-field"
            >
              <option value="openai">OpenAI (GPT-4o)</option>
              <option value="anthropic">Anthropic (Claude 3.5 Sonnet)</option>
              <option value="ollama">Ollama (Local LLM)</option>
              <option value="custom">Custom OpenAI-Compatible API</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">API Key</label>
            <input
              type="password"
              value={settings.llmProvider?.apiKey || ''}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  llmProvider: {
                    ...(settings.llmProvider || { provider: DEFAULT_PROVIDER, model: DEFAULT_MODELS.openai, maxTokens: 4096 }),
                    apiKey: e.target.value,
                  },
                })
              }
              className="input-field"
              placeholder="sk-..."
            />
            <p className="text-[11px] text-slate-500 mt-1">Keys are stored locally in your browser chrome.storage.sync.</p>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Model Name</label>
            <input
              type="text"
              value={settings.llmProvider?.model || DEFAULT_MODELS.openai}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  llmProvider: {
                    ...(settings.llmProvider || { provider: DEFAULT_PROVIDER, apiKey: '', maxTokens: 4096 }),
                    model: e.target.value,
                  },
                })
              }
              className="input-field"
            />
          </div>

          <div className="flex justify-end pt-4">
            <button
              onClick={handleSaveSettings}
              className="px-6 py-3 bg-[#2f5fd0] hover:bg-[#3a6ce0] font-medium text-white rounded-md transition-colors"
            >
              Save Settings
            </button>
          </div>
        </div>
      )}

      {/* Tab 3: Applications Tracker */}
      {activeTab === 'tracker' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <input
              type="text"
              placeholder="Search applications by company or role..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="input-field max-w-md"
            />
            <button
              onClick={handleExportCSV}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium rounded-md transition-colors border border-slate-700"
            >
              Export CSV
            </button>
          </div>

          <div className="card overflow-x-auto p-0">
            <table className="w-full text-left text-sm text-slate-300">
              <thead className="bg-slate-900/80 text-xs text-slate-400 uppercase border-b border-slate-800">
                <tr>
                  <th className="py-3 px-4">Company</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">URL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredApps.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500 text-xs">
                      No application records found. Applications filled using Cinch will automatically log here.
                    </td>
                  </tr>
                ) : (
                  filteredApps.map((app) => (
                    <tr key={app.id} className="hover:bg-slate-900/40">
                      <td className="py-3 px-4 font-semibold text-slate-100">{app.company}</td>
                      <td className="py-3 px-4">{app.role || '—'}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-xs ${
                            app.status === 'filled' || app.status === 'submitted'
                              ? 'text-emerald-300'
                              : app.status === 'captcha_blocked'
                              ? 'text-amber-300'
                              : 'text-slate-500'
                          }`}
                        >
                          {app.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-400">{new Date(app.date).toLocaleDateString()}</td>
                      <td className="py-3 px-4 text-xs text-slate-500 truncate max-w-xs">
                        <a href={app.url} target="_blank" rel="noreferrer" className="hover:underline">
                          {app.url}
                        </a>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Data Management */}
      {activeTab === 'data' && (
        <div className="card space-y-6 max-w-xl">
          <h2 className="text-base font-semibold text-slate-200 border-b border-slate-800 pb-2">Backup & Data Privacy</h2>

          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-200">Export Profile</h3>
              <p className="text-xs text-slate-400 mb-2">Download a copy of your profile data as JSON.</p>
              <button
                onClick={handleExportJSON}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium rounded-md transition-colors border border-slate-700"
              >
                Export JSON
              </button>
            </div>

            <div className="pt-4 border-t border-slate-800">
              <h3 className="text-sm font-semibold text-slate-200">Import Profile</h3>
              <p className="text-xs text-slate-400 mb-2">Restore profile from a previously exported JSON file.</p>
              <input
                type="file"
                accept=".json"
                onChange={handleImportJSON}
                className="text-xs text-slate-400 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-800 file:text-slate-200 hover:file:bg-slate-700 cursor-pointer"
              />
            </div>

            <div className="pt-4 border-t border-slate-800">
              <h3 className="text-sm font-semibold text-rose-400">Danger Zone</h3>
              <p className="text-xs text-slate-400 mb-2">Wipe all stored profile data from your browser storage.</p>
              <button
                onClick={handleDeleteAll}
                className="px-4 py-2 bg-red-950/50 hover:bg-red-900 text-red-200 text-sm font-medium rounded-md border border-red-800/60"
              >
                Delete All Profile Data
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
