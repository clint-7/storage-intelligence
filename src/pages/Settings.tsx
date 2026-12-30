import { useEffect, useState } from "react";
import { Bot, CheckCircle2, FolderOpen, KeyRound, Save, ShieldCheck, Trash2, XCircle } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/format";
import type { AppInfo, ConnectionStatus, Settings as SettingsType } from "../types";
import { Badge, Card, Checkbox, ErrorBanner, InfoNote } from "../components/ui";

const DEFAULT_MODELS: Record<string, string> = {
  openai: "gpt-4o-mini",
  gemini: "gemini-2.0-flash",
  ollama: "llama3.2",
};

export default function Settings({
  settings,
  appInfo,
  onSaved,
  setToast,
}: {
  settings: SettingsType;
  appInfo: AppInfo | null;
  onSaved: (settings: SettingsType) => void;
  setToast: (message: string | null) => void;
}) {
  const [form, setForm] = useState<SettingsType>(settings);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keys, setKeys] = useState<Record<string, boolean>>({});
  const [keyInput, setKeyInput] = useState("");
  const [keyBusy, setKeyBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionStatus | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  useEffect(() => {
    api.aiKeyStatus().then(setKeys).catch(() => undefined);
  }, []);

  function update(patch: Partial<SettingsType>) {
    setForm((f) => ({ ...f, ...patch }));
  }
  function updateAi(patch: Partial<SettingsType["ai"]>) {
    setForm((f) => ({ ...f, ai: { ...f.ai, ...patch } }));
  }

  async function save(): Promise<SettingsType | null> {
    setSaving(true);
    setError(null);
    try {
      const clean = await api.saveSettings(form);
      setForm(clean);
      onSaved(clean);
      setToast("Settings saved.");
      return clean;
    } catch (e) {
      setError(errorMessage(e));
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function saveKey() {
    if (!keyInput.trim()) return;
    setKeyBusy(true);
    setError(null);
    try {
      await api.saveAiKey(form.ai.provider, keyInput.trim());
      setKeyInput("");
      setKeys(await api.aiKeyStatus());
      setToast(`Key saved for ${form.ai.provider} in Windows Credential Manager.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setKeyBusy(false);
    }
  }

  async function deleteKey() {
    setKeyBusy(true);
    setError(null);
    try {
      await api.deleteAiKey(form.ai.provider);
      setKeys(await api.aiKeyStatus());
      setToast(`Key removed for ${form.ai.provider}.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setKeyBusy(false);
    }
  }

  async function testConnection() {
    setTesting(true);
    setError(null);
    setTestResult(null);
    try {
      const saved = await save();
      if (!saved) return;
      const res = await api.testAiConnection();
      setTestResult(res);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setTesting(false);
    }
  }

  async function openDataFolder() {
    if (!appInfo) return;
    try {
      await api.openFolder(appInfo.dataDir);
    } catch (e) {
      setToast(errorMessage(e));
    }
  }

  const isLocal = form.ai.provider === "ollama";
  const hasKey = keys[form.ai.provider] === true;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100">Settings</h1>
        <p className="muted mt-1 text-sm">Tune detection thresholds, appearance and optional AI. Everything is stored on this PC.</p>
      </div>

      {error && <ErrorBanner message={error} />}

      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="card-pad space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">Appearance & scan</h2>
          <div>
            <label className="label mb-1.5 block">Theme</label>
            <div className="flex gap-2">
              {(["dark", "light", "system"] as const).map((t) => (
                <button
                  key={t}
                  className={`btn-secondary capitalize ${form.theme === t ? "border-accent/60 text-sky-200" : ""}`}
                  onClick={() => update({ theme: t })}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label mb-1.5 block">Large file threshold (MB)</label>
              <input
                type="number"
                min={1}
                className="input"
                value={form.largeFileThresholdMb}
                onChange={(e) => update({ largeFileThresholdMb: Math.max(1, Number(e.target.value) || 1) })}
              />
            </div>
            <div>
              <label className="label mb-1.5 block">Unused files: older than (days)</label>
              <input
                type="number"
                min={1}
                className="input"
                value={form.unusedDays}
                onChange={(e) => update({ unusedDays: Math.max(1, Number(e.target.value) || 1) })}
              />
            </div>
            <div>
              <label className="label mb-1.5 block">Duplicate minimum size (KB)</label>
              <input
                type="number"
                min={1}
                className="input"
                value={form.duplicateMinSizeKb}
                onChange={(e) => update({ duplicateMinSizeKb: Math.max(1, Number(e.target.value) || 1) })}
              />
            </div>
            <div>
              <label className="label mb-1.5 block">Maximum files per scan</label>
              <input
                type="number"
                min={1000}
                className="input"
                value={form.maxFilesPerScan}
                onChange={(e) => update({ maxFilesPerScan: Math.max(1000, Number(e.target.value) || 1000) })}
              />
            </div>
          </div>
          <Checkbox
            checked={form.skipSystemDirs}
            onChange={(v) => update({ skipSystemDirs: v })}
            label="Skip system-managed folders during scans (WinSxS, Installer, DriverStore, $Recycle.Bin)"
          />
          <InfoNote>
            Thresholds apply to the dashboard, Large Files page and duplicate analysis. Large file and unused counts
            update after you save. Duplicate detection uses the saved minimum size on the next scan.
          </InfoNote>
          <button className="btn-primary" onClick={save} disabled={saving}>
            <Save size={15} /> {saving ? "Saving..." : "Save settings"}
          </button>
        </Card>

        <Card className="card-pad space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Bot size={16} /> Optional AI advisor
            </h2>
            <Badge tone={form.ai.enabled ? "green" : "default"}>{form.ai.enabled ? "Enabled" : "Off"}</Badge>
          </div>
          <Checkbox
            checked={form.ai.enabled}
            onChange={(v) => updateAi({ enabled: v })}
            label="Enable the AI Advisor page. The app works fully without AI."
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label mb-1.5 block">Provider</label>
              <select
                className="input"
                value={form.ai.provider}
                onChange={(e) => {
                  const provider = e.target.value;
                  updateAi({ provider, model: DEFAULT_MODELS[provider] ?? "", baseUrl: "" });
                  setTestResult(null);
                }}
              >
                <option value="openai">OpenAI</option>
                <option value="gemini">Google Gemini</option>
                <option value="ollama">Ollama (local)</option>
              </select>
            </div>
            <div>
              <label className="label mb-1.5 block">Model</label>
              <input
                className="input"
                value={form.ai.model}
                onChange={(e) => updateAi({ model: e.target.value })}
                placeholder={DEFAULT_MODELS[form.ai.provider]}
              />
            </div>
          </div>
          {form.ai.provider === "openai" && (
            <div>
              <label className="label mb-1.5 block">API base URL (optional)</label>
              <input
                className="input font-mono text-xs"
                value={form.ai.baseUrl}
                onChange={(e) => updateAi({ baseUrl: e.target.value })}
                placeholder="https://api.openai.com/v1"
              />
              <div className="muted mt-1 text-xs">
                Leave empty for OpenAI. For another OpenAI-compatible service, enter its base URL (for example
                https://host/v1) and the model name it uses. Only https addresses and local addresses are accepted.
              </div>
            </div>
          )}
          {isLocal && (
            <div>
              <label className="label mb-1.5 block">Ollama address (local only)</label>
              <input
                className="input font-mono text-xs"
                value={form.ai.ollamaEndpoint}
                onChange={(e) => updateAi({ ollamaEndpoint: e.target.value })}
              />
              <div className="muted mt-1 text-xs">
                Only localhost addresses are accepted. Nothing leaves your PC with Ollama.
              </div>
            </div>
          )}
          {!isLocal && (
            <div className="space-y-2 rounded-xl border border-white/5 bg-white/[0.03] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-slate-200">
                  <KeyRound size={15} /> API key for {form.ai.provider}
                </div>
                {hasKey ? <Badge tone="green">Saved</Badge> : <Badge tone="amber">Not set</Badge>}
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  className="input flex-1"
                  placeholder={hasKey ? "Enter a new key to replace the saved one" : "Paste your API key"}
                  value={keyInput}
                  autoComplete="off"
                  onChange={(e) => setKeyInput(e.target.value)}
                />
                <button className="btn-secondary" onClick={saveKey} disabled={keyBusy || !keyInput.trim()}>
                  Save key
                </button>
                {hasKey && (
                  <button className="btn-ghost px-2" onClick={deleteKey} disabled={keyBusy} title="Delete saved key">
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
              <div className="muted text-xs">
                Keys are stored in Windows Credential Manager. They are never written to the app database, logs or the
                AI payload.
              </div>
            </div>
          )}
          <div className="space-y-2">
            <Checkbox
              checked={form.ai.includeLargeFileNames}
              onChange={(v) => updateAi({ includeLargeFileNames: v })}
              label="Include large file names and relative folder names in AI summaries (off by default)"
            />
            <Checkbox
              checked={form.ai.saveHistory}
              onChange={(v) => updateAi({ saveHistory: v })}
              label="Save AI answers locally in history"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn-secondary" onClick={testConnection} disabled={testing || saving}>
              {testing ? "Testing..." : "Save and test connection"}
            </button>
            {testResult && (
              <span className={`flex items-center gap-1.5 text-xs ${testResult.ok ? "text-accent-green" : "text-accent-red"}`}>
                {testResult.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                {testResult.message}
                {testResult.latencyMs !== null && <span className="muted">({testResult.latencyMs} ms)</span>}
              </span>
            )}
          </div>
          <InfoNote>
            <span className="flex items-start gap-1.5">
              <ShieldCheck size={15} className="mt-0.5 shrink-0" />
              AI is optional and never deletes files. No file contents are ever sent. You review and approve every
              summary before it is sent.
            </span>
          </InfoNote>
        </Card>
      </div>

      <Card className="card-pad space-y-3">
        <h2 className="text-sm font-semibold text-slate-100">About & data</h2>
        {appInfo && (
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <div className="label">Version</div>
              <div className="mt-0.5 text-slate-200">
                {appInfo.name} {appInfo.version} · {appInfo.platform}
              </div>
            </div>
            <div>
              <div className="label">Local database</div>
              <div className="mt-0.5 break-all font-mono text-xs text-slate-300">{appInfo.databasePath}</div>
            </div>
            <div className="sm:col-span-2">
              <div className="label">Last-access time</div>
              <div className={`mt-0.5 text-xs ${appInfo.accessTimeReliable ? "text-accent-green" : "text-accent-amber"}`}>
                {appInfo.accessTimeNote}
              </div>
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={openDataFolder} disabled={!appInfo}>
            <FolderOpen size={15} /> Open data folder
          </button>
        </div>
        <div className="muted text-xs">
          The app needs no account and no internet connection for scanning and cleanup. Scan data stays in the local
          database above. API keys live in Windows Credential Manager.
        </div>
      </Card>
    </div>
  );
}
