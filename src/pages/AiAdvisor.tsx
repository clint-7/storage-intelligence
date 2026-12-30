import { useEffect, useState } from "react";
import { Bot, Eye, Send, ShieldCheck, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { errorMessage, formatBytes, formatDateTime } from "../lib/format";
import type { AiAnalysis, AiPayloadPreview, ScanRecord, Settings } from "../types";
import { Badge, Card, Checkbox, EmptyState, ErrorBanner, InfoNote, Spinner } from "../components/ui";

export default function AiAdvisor({
  scan,
  settings,
  onOpenSettings,
  setToast,
}: {
  scan: ScanRecord | null;
  settings: Settings;
  onOpenSettings: () => void;
  setToast: (message: string | null) => void;
}) {
  const [includeDrives, setIncludeDrives] = useState(true);
  const [includeCategories, setIncludeCategories] = useState(true);
  const [includeLargeFiles, setIncludeLargeFiles] = useState(true);
  const [includeDuplicates, setIncludeDuplicates] = useState(true);
  const [includeTemp, setIncludeTemp] = useState(true);
  const [includeFolderSummary, setIncludeFolderSummary] = useState(true);
  const [question, setQuestion] = useState("");
  const [preview, setPreview] = useState<AiPayloadPreview | null>(null);
  const [building, setBuilding] = useState(false);
  const [consent, setConsent] = useState(false);
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<AiAnalysis | null>(null);
  const [history, setHistory] = useState<AiAnalysis[]>([]);
  const [keys, setKeys] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  const provider = settings.ai.provider;
  const keyReady = provider === "ollama" || keys[provider] === true;
  const ready = settings.ai.enabled && scan !== null && keyReady;

  useEffect(() => {
    setPreview(null);
    setConsent(false);
    setAnswer(null);
  }, [scan?.id, provider, question, includeDrives, includeCategories, includeLargeFiles, includeDuplicates, includeTemp, includeFolderSummary]);

  useEffect(() => {
    api.aiKeyStatus().then(setKeys).catch(() => undefined);
    api.listAiAnalyses(15).then(setHistory).catch(() => undefined);
  }, [provider]);

  async function buildPreview() {
    if (!scan) return;
    setBuilding(true);
    setError(null);
    setAnswer(null);
    setConsent(false);
    try {
      const p = await api.buildAiPayload({
        scanId: scan.id,
        includeDrives,
        includeCategories,
        includeLargeFiles,
        includeDuplicates,
        includeTemp,
        includeFolderSummary,
        question: question.trim() || null,
      });
      setPreview(p);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBuilding(false);
    }
  }

  async function ask() {
    if (!preview || !consent) return;
    setAsking(true);
    setError(null);
    try {
      const res = await api.aiAnalyze(preview.payloadJson, question.trim() || null, true);
      setAnswer(res);
      setToast("The AI answer is ready.");
      if (settings.ai.saveHistory) {
        api.listAiAnalyses(15).then(setHistory).catch(() => undefined);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setAsking(false);
    }
  }

  async function removeHistory(id: string) {
    try {
      await api.deleteAiAnalysis(id);
      setHistory((h) => h.filter((x) => x.id !== id));
    } catch (e) {
      setToast(errorMessage(e));
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100">AI Advisor</h1>
        <p className="muted mt-1 text-sm">
          Optional. Ask for cleanup advice from a provider you choose. You see the exact summary before it leaves your
          PC.
        </p>
      </div>

      {!settings.ai.enabled && (
        <InfoNote tone="warn">
          AI is turned off. It is optional and the app works fully without it.{" "}
          <button className="underline" onClick={onOpenSettings}>
            Enable AI in Settings
          </button>{" "}
          to use this page.
        </InfoNote>
      )}
      {settings.ai.enabled && !keyReady && (
        <InfoNote tone="warn">
          No API key is saved for {provider}.{" "}
          <button className="underline" onClick={onOpenSettings}>
            Add a key in Settings
          </button>
          . Keys are stored in Windows Credential Manager.
        </InfoNote>
      )}
      {!scan && (
        <InfoNote tone="warn">Run a scan first. The AI advisor works on redacted results from the active scan.</InfoNote>
      )}

      {error && <ErrorBanner message={error} />}

      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="card-pad space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">1. Choose what to share</h2>
            <Badge tone="blue">
              <Bot size={12} /> {provider} · {settings.ai.model}
            </Badge>
          </div>
          <div className="grid gap-2 text-sm">
            <Checkbox checked={includeDrives} onChange={setIncludeDrives} label="Drive capacity summary (no drive letters or volume names)" />
            <Checkbox checked={includeCategories} onChange={setIncludeCategories} label="File categories by count and size" />
            <Checkbox checked={includeLargeFiles} onChange={setIncludeLargeFiles} label="Largest files (size and category only)" />
            <Checkbox checked={includeDuplicates} onChange={setIncludeDuplicates} label="Duplicate summary (groups and wasted space)" />
            <Checkbox checked={includeTemp} onChange={setIncludeTemp} label="Temp and cache totals" />
            <Checkbox checked={includeFolderSummary} onChange={setIncludeFolderSummary} label="Largest top-level folder names and sizes" />
          </div>
          <div>
            <label className="label mb-1.5 block">Your question (optional)</label>
            <textarea
              className="input min-h-[84px] resize-y"
              placeholder="e.g. What should I review first to free space safely?"
              value={question}
              maxLength={1000}
              onChange={(e) => setQuestion(e.target.value)}
            />
          </div>
          <button className="btn-primary" onClick={buildPreview} disabled={!ready || building}>
            <Eye size={15} /> {building ? "Building summary..." : "Build summary to review"}
          </button>
          <InfoNote>
            The AI never sees file contents, file names (unless you enable that in Settings), user names or full paths.
            The AI cannot delete or change files. It only returns text advice.
          </InfoNote>
        </Card>

        <Card className="card-pad space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">2. Review and send</h2>
          {!preview && (
            <div className="muted rounded-xl border border-dashed border-white/10 px-4 py-10 text-center text-sm">
              Build a summary to see the exact data that would be sent.
            </div>
          )}
          {preview && (
            <>
              <div className="rounded-xl border border-white/5 bg-white/[0.03] p-3 text-xs text-slate-300">
                <div className="font-medium text-slate-100">{preview.summaryText}</div>
                <div className="muted mt-1">
                  {preview.bytes.toLocaleString()} characters of JSON would be sent to {provider}.
                </div>
                <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[11px] text-slate-400">
                  {preview.redactions.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
              <pre className="max-h-64 overflow-auto rounded-xl border border-white/5 bg-ink-950 p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                {preview.payloadJson}
              </pre>
              <Checkbox
                checked={consent}
                onChange={setConsent}
                label={
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck size={14} className="text-accent-green" /> I reviewed this summary and agree to send it
                    to {provider}.
                  </span>
                }
              />
              <button className="btn-primary" onClick={ask} disabled={!consent || asking || !ready}>
                <Send size={15} /> {asking ? "Waiting for the answer..." : "Send and get advice"}
              </button>
            </>
          )}
        </Card>
      </div>

      {(asking || answer) && (
        <Card className="card-pad space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Advice</h2>
            {answer && (
              <span className="muted text-xs">
                {answer.provider} · {answer.model} · {formatDateTime(answer.createdAt)} · {formatBytes(answer.payloadBytes)} shared
              </span>
            )}
          </div>
          {asking && !answer ? (
            <Spinner label={`Waiting for ${provider} to answer...`} />
          ) : (
            answer && (
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-200">{answer.response}</div>
            )
          )}
        </Card>
      )}

      <Card className="card-pad space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">Saved advice history</h2>
          <span className="muted text-xs">Stored locally in the app database</span>
        </div>
        {history.length === 0 ? (
          <EmptyState icon={<Bot size={22} />} title="No saved advice yet" description="Answers you request are saved here when history is enabled in Settings." />
        ) : (
          <div className="space-y-2">
            {history.map((a) => (
              <div key={a.id} className="rounded-xl border border-white/5">
                <div className="flex items-center justify-between gap-2 px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-sm text-slate-200">{a.question || "What should I review first?"}</div>
                    <div className="muted text-[11px]">
                      {a.provider} · {a.model} · {formatDateTime(a.createdAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setAnswer(a)}>
                      Show
                    </button>
                    <button className="btn-ghost px-2 py-1 text-xs" onClick={() => removeHistory(a.id)} title="Delete saved answer">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
