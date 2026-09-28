import React, { useEffect, useRef, useState } from 'react';
import { sendMessage } from '../shared/messages';
import { extractTextFromFile } from '../shared/resume-parser';
import { useStoredResumeFile } from '../shared/resume-input';
import type { Profile, AppSettings } from '../shared/schema';

export const Popup: React.FC = () => {
  const [profile, setProfileState] = useState<Profile | null>(null);
  const [settings, setSettingsState] = useState<AppSettings | null>(null);
  const [tokenUsage, setTokenUsage] = useState<{ tokenCount: number; estimatedCostUsd: number }>({ tokenCount: 0, estimatedCostUsd: 0 });
  const [loading, setLoading] = useState<boolean>(true);
  const [parsing, setParsing] = useState<boolean>(false);
  const [fillStatus, setFillStatus] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const resumeInputRef = useRef<HTMLInputElement>(null);

  // Reflect the stored resume in the native control instead of "No file chosen".
  useStoredResumeFile(resumeInputRef, profile);

  useEffect(() => {
    loadInitialData();
  }, []);

  const loadInitialData = async () => {
    setLoading(true);
    try {
      const [p, s, usage] = await Promise.all([
        sendMessage('GET_PROFILE', {}),
        sendMessage('GET_SETTINGS', {}),
        sendMessage('GET_TOKEN_USAGE', {}),
      ]);
      setProfileState(p);
      setSettingsState(s);
      if (usage && !('error' in usage)) {
        setTokenUsage(usage);
      }
    } catch (e) {
      console.error('Failed to load initial data:', e);
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (file: File) => {
    setErrorMsg(null);
    setParsing(true);
    try {
      const parsedFile = await extractTextFromFile(file);
      const res = await sendMessage('LLM_PARSE_RESUME', { text: parsedFile.text });

      if (res.error) {
        setErrorMsg(`Partial parse: ${res.error}`);
      }

      if (res.profile) {
        const updatedProfile: Profile = {
          ...(profile || {}),
          ...res.profile,
          resumeFileName: parsedFile.fileName,
          resumeBase64: parsedFile.base64,
          resumeMimeType: parsedFile.mimeType,
          updatedAt: Date.now(),
        };

        await sendMessage('SET_PROFILE', { profile: updatedProfile });
        setProfileState(updatedProfile);
        setFillStatus('Resume parsed and profile saved successfully.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to parse resume');
    } finally {
      setParsing(false);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  };

  const handleAutofill = async () => {
    setFillStatus('Scanning page and filling fields…');
    setErrorMsg(null);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) {
        setErrorMsg('No active tab found.');
        return;
      }

      const res = await sendMessage('START_AUTOFILL', { tabId: tab.id });
      if (res?.started) {
        setFillStatus('Form filling initiated.');
      } else {
        setErrorMsg(res?.error || 'Could not trigger autofill on this page.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error triggering autofill.');
    }
  };

  const openOptions = () => {
    chrome.runtime.openOptionsPage();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full p-8 text-slate-500">
        <svg className="w-5 h-5 animate-spin mr-2 text-slate-400" fill="none" viewBox="0 0 24 24" aria-hidden="true">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
        </svg>
        <span>Loading profile…</span>
      </div>
    );
  }

  const hasApiKey = Boolean(settings?.llmProvider?.apiKey || settings?.llmProvider?.provider === 'ollama');
  const resumeSet = Boolean(profile?.resumeFileName);

  return (
    <div className="p-4 flex flex-col gap-4">
      {/* Header */}
      <header className="flex items-center justify-between pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-[5px] bg-[#2f5fd0] flex items-center justify-center font-semibold text-[11px] text-white">
            C
          </div>
          <div className="flex items-baseline gap-2">
            <h1 className="text-base font-semibold text-slate-100 tracking-tight">Cinch</h1>
            <span className="text-xs text-slate-500">Job application autofill</span>
          </div>
        </div>
        <button
          onClick={openOptions}
          aria-label="Open profile and settings"
          title="Profile and settings"
          className="p-1.5 rounded-md text-slate-500 hover:bg-slate-800 hover:text-slate-200 transition-colors"
        >
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path
              d="M10 3.5a.5.5 0 0 0-.5-.5h-.3a1.8 1.8 0 0 0-1.5.9l-.3.5-.6-.1a1.8 1.8 0 0 0-1.9.9l-.1.3.1.6-.5.3a1.8 1.8 0 0 0-.9 1.5v.3z"
              stroke="currentColor"
              strokeWidth="1.4"
            />
            <circle cx="10" cy="10" r="3" stroke="currentColor" strokeWidth="1.4" />
          </svg>
        </button>
      </header>

      {/* Primary Action Button */}
      <button
        onClick={handleAutofill}
        disabled={!profile}
        className="w-full py-2.5 px-4 rounded-md text-sm font-medium border transition-colors disabled:cursor-not-allowed text-white bg-[#2f5fd0] border-[#2f5fd0] hover:bg-[#3a6ce0] disabled:bg-slate-800 disabled:border-slate-800 disabled:text-slate-500"
      >
        Fill Application Form
      </button>

      {/* Profile Overview or Upload Prompt */}
      {profile ? (
        <div className="card space-y-1.5 text-xs p-3">
          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-200">
              {profile.firstName || profile.lastName ? `${profile.firstName || ''} ${profile.lastName || ''}`.trim() : 'User profile'}
            </span>
            <button onClick={openOptions} className="text-slate-500 hover:text-slate-300 underline underline-offset-2">
              Edit
            </button>
          </div>
          <p className="text-slate-500 truncate">{profile.email || 'No email set'}</p>
          <div className="flex items-center justify-between pt-1.5 border-t border-slate-800 text-slate-500">
            <span className="truncate min-w-0">{resumeSet ? profile.resumeFileName : 'No resume uploaded'}</span>
            <span className="text-[10px] uppercase tracking-wide pl-2 flex-none">{tokenUsage.tokenCount > 0 ? 'active' : 'ready'}</span>
          </div>
        </div>
      ) : (
        <div className="card p-3 text-xs text-slate-400">
          No profile yet. Upload a resume below to get started.
        </div>
      )}

      {/* Drag & Drop Resume Upload */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className={`drop-zone rounded-md p-3 text-center cursor-pointer card ${dragOver ? 'active' : ''}`}
      >
        <input
          type="file"
          id="resume-file-input"
          ref={resumeInputRef}
          accept=".pdf,.docx,.txt"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files[0]) {
              handleFileUpload(e.target.files[0]);
            }
            // Allow re-choosing the same file after a failure.
            e.target.value = '';
          }}
        />
        <label htmlFor="resume-file-input" className="cursor-pointer block">
          {parsing ? (
            <div className="flex items-center justify-center gap-2 py-2">
              <div className="w-4 h-4 border-2 border-slate-500 border-t-transparent rounded-full animate-spin" aria-hidden="true"></div>
              <span className="text-xs text-slate-400">Parsing resume with AI…</span>
            </div>
          ) : (
            <div className="space-y-1 py-1.5">
              <p className="text-xs font-medium text-slate-200">
                {resumeSet ? 'Replace resume' : 'Upload resume'}
              </p>
              <p className="text-[11px] text-slate-500">{resumeSet ? profile?.resumeFileName : 'PDF, DOCX, or TXT — details are extracted automatically'}</p>
            </div>
          )}
        </label>
      </div>

      {/* Status & Messages */}
      {fillStatus && (
        <div className="border border-emerald-800/60 bg-emerald-950/40 rounded-md p-2.5 text-xs text-emerald-300" role="status">
          {fillStatus}
        </div>
      )}

      {errorMsg && (
        <div className="border border-red-800/60 bg-red-950/40 rounded-md p-2.5 text-xs text-red-300" role="alert">
          {errorMsg}
        </div>
      )}

      {/* API Key Banner if missing */}
      {!hasApiKey && (
        <div className="border border-slate-800 bg-slate-900 rounded-md p-2.5 text-xs text-slate-400 flex items-center justify-between gap-2">
          <span className="min-w-0">Add an OpenAI API key for open-ended answers.</span>
          <button onClick={openOptions} className="text-slate-300 underline underline-offset-2 hover:text-slate-100 flex-none">
            Configure
          </button>
        </div>
      )}

      {/* Footer Stats */}
      <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-600">
        <span>{tokenUsage.tokenCount.toLocaleString()} tokens</span>
        <span>${tokenUsage.estimatedCostUsd.toFixed(4)} estimated</span>
      </div>
    </div>
  );
};