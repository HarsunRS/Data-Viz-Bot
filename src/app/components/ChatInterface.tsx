"use client";

import { useState, useRef, useEffect, useCallback, memo } from "react";
import { Send, Paperclip, Loader2, Sparkles, AlertCircle, Link2, FileText, Database } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import Papa from "papaparse";
import * as XLSX from "xlsx";

export type Message = {
    id: string;
    role: "user" | "assistant";
    content: string;
    suggestions?: string[];
};

export type ChatSession = {
    id: string;
    title: string;
    messages: Message[];
    contextData: string;
    dataRows: string;
    createdAt: number;
};

// Structural interface matching page.tsx's Dataset — defined locally to avoid
// a circular import (page.tsx already imports ChatInterface).
export interface DatasetSource {
    id: string;
    name: string;
    rows: Record<string, unknown>[];
    columns: string[];
    source: "file" | "sample" | "connector";
}

const STORAGE_KEY = "dataviz-chat-sessions";
const ACTIVE_SESSION_KEY = "dataviz-active-session";
const SETTINGS_KEY = "dataviz-settings";

// ─── Storage helpers ──────────────────────────────────────────────────────────

function loadSessions(): ChatSession[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch {
        return [];
    }
}

function saveSessions(sessions: ChatSession[]) {
    if (typeof window === "undefined") return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
}

function getActiveSessionId(): string | null {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(ACTIVE_SESSION_KEY);
}

function setActiveSessionId(id: string) {
    if (typeof window === "undefined") return;
    localStorage.setItem(ACTIVE_SESSION_KEY, id);
}

// Reads user-saved Ollama settings so the API call can use them.
// Previously ChatInterface never read these, making the Settings panel a no-op.
function loadOllamaSettings(): { ollamaUrl: string; ollamaModel: string } {
    if (typeof window === "undefined") return { ollamaUrl: "", ollamaModel: "" };
    try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        if (!raw) return { ollamaUrl: "", ollamaModel: "" };
        const parsed = JSON.parse(raw);
        return {
            ollamaUrl: parsed.ollamaUrl || "",
            ollamaModel: parsed.ollamaModel || "",
        };
    } catch {
        return { ollamaUrl: "", ollamaModel: "" };
    }
}

// Models shown in the quick-select dropdown in the chat header.
// Keep in sync with SettingsPanel's POPULAR_MODELS list.
export const CHAT_MODELS = [
    "qwen2.5-coder",
    "qwen3.5:9b",
    "llama3.2",
];

// ─── LLM JSON sanitiser ───────────────────────────────────────────────────────
// LLMs frequently produce JSON-like output that is technically invalid JSON:
//   - Unquoted property names:      { x: 1 }  →  { "x": 1 }
//   - Single-quoted property names: { 'x': 1 } → { "x": 1 }
//   - Single-quoted string values:  { "a": 'hi' } → { "a": "hi" }
//   - Trailing commas:              [1, 2,]  → [1, 2]
//   - JS-style comments:            // …  /* … */
//   - Leading-dot numbers:          .4  →  0.4
//   - JS-only literals:             undefined / NaN / Infinity → null
//
// This runs before JSON.parse so those quirks don't throw SyntaxErrors.

function sanitizeLLMJson(raw: string): string {
    let s = raw.trim();

    // 1. Remove single-line JS comments (// …)
    s = s.replace(/\/\/[^\n]*/g, "");
    // 2. Remove block JS comments (/* … */)
    s = s.replace(/\/\*[\s\S]*?\*\//g, "");

    // 3. Quote unquoted object keys:  { key: → { "key":
    //    Matches after { or , (with optional whitespace), an identifier, then colon.
    //    Skips keys that are already quoted.
    s = s.replace(/([{,]\s*)([a-zA-Z_$][a-zA-Z0-9_$]*)\s*:/g, '$1"$2":');

    // 4. Replace single-quoted property names: { 'key': → { "key":
    //    Must run after step 3 in case single-quotes + unquoted coexist.
    s = s.replace(/([{,]\s*)'([^'\\]*(\\.[^'\\]*)*)'\s*:/g, '$1"$2":');

    // 5. Replace single-quoted string values:  : 'value'  →  : "value"
    //    Only matches after a colon or inside arrays so apostrophes in
    //    un-quoted running text are not accidentally matched.
    s = s.replace(/([:,\[]\s*)'([^'\\]*(\\.[^'\\]*)*)'/g, '$1"$2"');

    // 6. Fix leading-dot decimals:  : .4  →  : 0.4
    s = s.replace(/:\s*\.([0-9])/g, ": 0.$1");

    // 7. Remove trailing commas before } or ]
    s = s.replace(/,\s*([}\]])/g, "$1");

    // 8. Replace JS-only literals that have no JSON equivalent
    s = s.replace(/\bundefined\b/g, "null");
    s = s.replace(/\bNaN\b/g, "null");
    s = s.replace(/\bInfinity\b/g, "null");

    return s;
}

// ─── Upload analysis helpers ──────────────────────────────────────────────────

function computeAggregations(
    data: Record<string, unknown>[],
    fields: string[],
    schema: Record<string, string>
): string {
    const numericFields = fields.filter((f) => schema[f] === "number");
    const catFields = fields.filter((f) => schema[f] === "string" || schema[f] === "date");
    if (numericFields.length === 0) return "";

    const fmt = (n: number) => Math.round(n * 1000) / 1000;
    const lines: string[] = [];

    // Overall totals & averages from every row
    const totals: Record<string, number> = {};
    const counts: Record<string, number> = {};
    for (const f of numericFields) {
        const vals = data.map((r) => Number(r[f])).filter((v) => !isNaN(v) && isFinite(v));
        totals[f] = vals.reduce((a, b) => a + b, 0);
        counts[f] = vals.length;
    }
    lines.push(`Total rows processed: ${data.length}`);
    lines.push(`Totals:   ${numericFields.map((f) => `${f}=${fmt(totals[f])}`).join("  |  ")}`);
    lines.push(`Averages: ${numericFields.map((f) => `${f}=${fmt(counts[f] ? totals[f] / counts[f] : 0)}`).join("  |  ")}`);

    // Group-by sums for each categorical / date column
    for (const cat of catFields.slice(0, 4)) {
        const groups: Record<string, Record<string, number>> = {};
        const order: string[] = [];
        for (const row of data) {
            const key = String(row[cat] ?? "(empty)");
            if (!groups[key]) { groups[key] = {}; order.push(key); }
            for (const f of numericFields) {
                groups[key][f] = (groups[key][f] ?? 0) + (Number(row[f]) || 0);
            }
        }
        lines.push(`\nGrouped by "${cat}" (${order.length} unique values — summed across all rows):`);
        for (const key of order) {
            const vals = numericFields.map((f) => `${f}=${fmt(groups[key][f] ?? 0)}`).join(", ");
            lines.push(`  "${key}": { ${vals} }`);
        }
    }
    return lines.join("\n");
}

function computeStats(
    data: Record<string, unknown>[],
    fields: string[],
    schema: Record<string, string>
): Record<string, { min: number; max: number; mean: number; median: number }> {
    const stats: Record<string, { min: number; max: number; mean: number; median: number }> = {};
    for (const field of fields) {
        if (schema[field] !== "number") continue;
        const values = data.map((r) => Number(r[field])).filter((v) => !isNaN(v));
        if (values.length < 2) continue;
        const sorted = [...values].sort((a, b) => a - b);
        const sum = sorted.reduce((a, b) => a + b, 0);
        const mid = Math.floor(sorted.length / 2);
        stats[field] = {
            min: sorted[0],
            max: sorted[sorted.length - 1],
            mean: sum / sorted.length,
            median: sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid],
        };
    }
    return stats;
}

function formatStatsMarkdown(
    stats: Record<string, { min: number; max: number; mean: number; median: number }>
): string {
    const cols = Object.keys(stats);
    if (cols.length === 0) return "";
    const fmt = (n: number) =>
        n % 1 === 0
            ? n.toLocaleString()
            : n.toLocaleString(undefined, { maximumFractionDigits: 2 });
    const rows = cols
        .map((c) => `| ${c} | ${fmt(stats[c].min)} | ${fmt(stats[c].max)} | ${fmt(stats[c].mean)} | ${fmt(stats[c].median)} |`)
        .join("\n");
    return `\n\n**Column Statistics**\n\n| Column | Min | Max | Mean | Median |\n|--------|-----|-----|------|--------|\n${rows}`;
}

function generateChartSuggestions(fields: string[], schema: Record<string, string>): string[] {
    const num = fields.filter((f) => schema[f] === "number");
    const cat = fields.filter((f) => schema[f] === "string" || schema[f] === "date");
    const out: string[] = [];
    if (cat.length > 0 && num.length > 0) {
        out.push(`Bar chart of ${num[0]} by ${cat[0]}`);
        out.push(
            num.length > 1
                ? `Compare ${num[0]} and ${num[1]} over ${cat[0]}`
                : `Line chart of ${num[0]} over ${cat[0]}`
        );
    }
    if (cat.length > 0 && num.length > 0) out.push(`Pie chart of ${num[0]} by ${cat[0]}`);
    out.push("Give me 3 charts that best summarize this dataset");
    return [...new Set(out)].slice(0, 4);
}

// ─── Multi-dataset context builder ───────────────────────────────────────────
// Builds the contextData + dataRows strings for the LLM when the user has
// selected specific datasets from the source selector.

function inferFieldType(value: unknown): string {
    if (value === null || value === undefined) return "unknown";
    if (typeof value === "number") return "number";
    if (typeof value === "boolean") return "boolean";
    if (typeof value === "string") {
        if (!isNaN(Number(value)) && value.trim() !== "") return "number";
        return "string";
    }
    return typeof value;
}

function buildLLMContext(datasets: DatasetSource[]): { contextData: string; dataRows: string } {
    if (datasets.length === 0) return { contextData: "", dataRows: "" };

    const contextParts: string[] = [];
    const allSampleRows: Record<string, unknown>[] = [];
    const rowsPerDs = Math.max(5, Math.floor(80 / datasets.length));
    const multi = datasets.length > 1;

    for (const ds of datasets) {
        const schema: Record<string, string> = {};
        for (const col of ds.columns) {
            const sample = ds.rows.find((r) => r[col] != null && r[col] !== "");
            schema[col] = sample ? inferFieldType(sample[col]) : "unknown";
        }

        const aggs = computeAggregations(ds.rows, ds.columns, schema);

        contextParts.push(
            [
                multi ? `=== Dataset: ${ds.name} ===` : `Filename: ${ds.name}`,
                `Total Rows: ${ds.rows.length}`,
                `Columns: ${ds.columns.length}`,
                `Schema:\n${JSON.stringify(schema, null, 2)}`,
                aggs
                    ? `\nPRE-COMPUTED AGGREGATIONS (from ALL ${ds.rows.length} rows — use these exact values for charts):\n${aggs}`
                    : "",
            ]
                .filter(Boolean)
                .join("\n")
        );

        const sample = ds.rows
            .slice(0, rowsPerDs)
            .map((row) => (multi ? { _source: ds.name, ...row } : row));
        allSampleRows.push(...sample);
    }

    const truncated = datasets.some((ds) => ds.rows.length > rowsPerDs);
    return {
        contextData: contextParts.join("\n\n"),
        dataRows:
            JSON.stringify(allSampleRows) +
            (truncated
                ? `\n... (sample only — use PRE-COMPUTED AGGREGATIONS for chart values)`
                : ""),
    };
}

// ─── Static data ──────────────────────────────────────────────────────────────

const defaultMessage: Message = {
    id: "welcome",
    role: "assistant",
    content:
        "Hello! I'm your **Data Visualization AI**. Upload a dataset (CSV, JSON, or Excel) or describe the data you'd like to visualize, and I'll generate beautiful interactive charts for you.",
};

function createNewSession(): ChatSession {
    return {
        id: Date.now().toString(),
        title: "New Chat",
        messages: [defaultMessage],
        contextData: "",
        dataRows: "",
        createdAt: Date.now(),
    };
}

// ─── ChartCard ────────────────────────────────────────────────────────────────
// Moved outside the component so it is not re-created on every render.
// Previously defined inside ChatInterface, causing a new function reference
// (and thus re-mount) on every state update.

interface ChartCardProps {
    content: string;
}

const ChartCard = memo(function ChartCard({ content }: ChartCardProps) {
    const titleMatch = content.match(/"title":\s*"([^"]+)"/i);
    const typeMatch = content.match(/"type":\s*"([^"]+)"/i);
    const title = titleMatch ? titleMatch[1] : "Visualization";
    const type = typeMatch ? typeMatch[1] : "plot";

    return (
        <div className="mt-2 mb-1 p-3 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-tertiary)] flex items-center gap-3 group/card transition-all hover:border-[var(--accent)]">
            <div className="w-10 h-10 rounded-lg bg-[var(--accent-subtle)] flex items-center justify-center" aria-hidden="true">
                <Sparkles size={18} className="text-[var(--accent)]" />
            </div>
            <div className="flex-1 overflow-hidden">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent)] mb-0.5">
                    {type} generated
                </p>
                <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                    {title}
                </p>
            </div>
            <div className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-tertiary)] group-hover/card:text-[var(--text-secondary)]">
                Dashboard →
            </div>
        </div>
    );
});

// ─── renderContent ────────────────────────────────────────────────────────────
// Extracted to module scope to avoid re-creation on each render.
// Strips ```json plotly … ``` blocks from display and renders a ChartCard badge
// in their place so the raw JSON is never shown in the chat.

function renderContent(content: string) {
    const parts = content.split(/(```(?:json)?\s*plotly\s*[\s\S]*?```)/gi);
    return parts.map((part, i) => {
        if (part.startsWith("```") && part.toLowerCase().includes("plotly")) {
            return <ChartCard key={i} content={part} />;
        }
        if (!part.trim()) return null;
        return (
            <div key={i} className="markdown-content">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{part}</ReactMarkdown>
            </div>
        );
    });
}

// ─── Component ────────────────────────────────────────────────────────────────

interface ChatInterfaceProps {
    onChartGenerated: (chart: unknown) => void;
    onDataUploaded: (rows: Record<string, unknown>[], columns: string[], name: string, source: "file" | "sample" | "connector") => void;
    activeSessionId: string | null;
    newChatSignal: number;
    onSessionChange: (sessionId: string) => void;
    onSessionsUpdate: (sessions: ChatSession[]) => void;
    // All datasets loaded in this page session — drives the source selector
    datasets?: DatasetSource[];
    // File / sample data triggered from the WelcomeView in the top pane
    externalFile?: { file: File; id: number } | null;
    externalSample?: { type: "sales" | "stocks" | "weather"; id: number } | null;
    // Live connector data (Google Sheets / Airtable / SQL)
    externalConnectorData?: { rows: Record<string, unknown>[]; columns: string[]; sourceName: string; id: number } | null;
    onConnectorOpen?: () => void;
}

export function ChatInterface({
    onChartGenerated,
    onDataUploaded,
    activeSessionId,
    newChatSignal,
    onSessionChange,
    onSessionsUpdate,
    datasets,
    externalFile,
    externalSample,
    externalConnectorData,
    onConnectorOpen,
}: ChatInterfaceProps) {
    const [sessions, setSessions] = useState<ChatSession[]>([]);
    const [currentSession, setCurrentSession] = useState<ChatSession | null>(null);
    const [input, setInput] = useState("");
    const [isTyping, setIsTyping] = useState(false);
    const [statusText, setStatusText] = useState("Thinking...");
    const [error, setError] = useState<string | null>(null);
    const [mounted, setMounted] = useState(false);
    // Active model — initialised from saved settings, persisted on every change
    const [selectedModel, setSelectedModel] = useState<string>("qwen2.5-coder");
    const [inputSuggestions, setInputSuggestions] = useState<string[]>([]);
    // IDs of datasets selected for the next query (defaults to all)
    const [selectedDatasetIds, setSelectedDatasetIds] = useState<string[]>([]);

    const scrollRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    // ── Initialise from localStorage ────────────────────────────────────────

    useEffect(() => {
        setMounted(true);
        // Restore the previously selected model
        const { ollamaModel } = loadOllamaSettings();
        if (ollamaModel) setSelectedModel(ollamaModel);

        const loaded = loadSessions();
        if (loaded.length === 0) {
            const first = createNewSession();
            const newSessions = [first];
            setSessions(newSessions);
            setCurrentSession(first);
            saveSessions(newSessions);
            setActiveSessionId(first.id);
            onSessionChange(first.id);
            onSessionsUpdate(newSessions);
        } else {
            setSessions(loaded);
            const activeId = activeSessionId || getActiveSessionId();
            const active = loaded.find((s) => s.id === activeId) || loaded[0];
            setCurrentSession(active);
            setActiveSessionId(active.id);
            onSessionChange(active.id);
            onSessionsUpdate(loaded);
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Switch session when parent changes activeSessionId ──────────────────

    useEffect(() => {
        if (!activeSessionId || !mounted) return;
        const session = sessions.find((s) => s.id === activeSessionId);
        if (session && session.id !== currentSession?.id) {
            setCurrentSession(session);
            setActiveSessionId(session.id);
        }
    }, [activeSessionId]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Handle new chat signal from parent ──────────────────────────────────

    useEffect(() => {
        if (newChatSignal === 0 || !mounted) return;
        const newSession = createNewSession();
        setSessions((prev) => {
            const updated = [newSession, ...prev];
            saveSessions(updated);
            queueMicrotask(() => onSessionsUpdate(updated));
            return updated;
        });
        setCurrentSession(newSession);
        setActiveSessionId(newSession.id);
        onSessionChange(newSession.id);
        setInput("");
        setError(null);
        setInputSuggestions([]);
    }, [newChatSignal]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Handle file dropped in the WelcomeView top pane ────────────────────
    // Always opens a brand-new session so the upload is never appended to
    // a session that was restored from localStorage on page reload.
    useEffect(() => {
        if (!externalFile || !mounted) return;
        const newSession = createNewSession();
        setSessions((prev) => {
            const updated = [newSession, ...prev];
            saveSessions(updated);
            queueMicrotask(() => onSessionsUpdate(updated));
            return updated;
        });
        setCurrentSession(newSession);
        setActiveSessionId(newSession.id);
        onSessionChange(newSession.id);
        setInput("");
        setError(null);
        setInputSuggestions([]);
        handleFileUpload(externalFile.file, newSession);
    }, [externalFile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Handle sample data selected in the WelcomeView top pane ────────────
    useEffect(() => {
        if (!externalSample || !mounted) return;
        const newSession = createNewSession();
        setSessions((prev) => {
            const updated = [newSession, ...prev];
            saveSessions(updated);
            queueMicrotask(() => onSessionsUpdate(updated));
            return updated;
        });
        setCurrentSession(newSession);
        setActiveSessionId(newSession.id);
        onSessionChange(newSession.id);
        setInput("");
        setError(null);
        setInputSuggestions([]);
        handleSampleData(externalSample.type, newSession);
    }, [externalSample?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Handle live connector data ───────────────────────────────────────────
    useEffect(() => {
        if (!externalConnectorData || !mounted || !currentSession) return;
        const { rows, columns, sourceName } = externalConnectorData;
        const fileMsg: Message = {
            id: Date.now().toString(),
            role: "user",
            content: `🔗 Connected to **${sourceName}**`,
        };
        const sessionSnapshot = { ...currentSession, messages: [...currentSession.messages, fileMsg] };
        updateSession(sessionSnapshot);
        setIsTyping(true);
        setStatusText("Loading live data...");
        const sessionAtCallTime = currentSession;
        setTimeout(() => processData(rows, columns, sourceName, "Live", sessionAtCallTime), 400);
    }, [externalConnectorData?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Auto-scroll to bottom on new messages ───────────────────────────────

    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [currentSession?.messages, isTyping]);

    // ── Sync source selector when datasets prop changes ─────────────────────
    // Auto-select any newly added dataset so new uploads are queried by default.
    useEffect(() => {
        if (!datasets || datasets.length === 0) return;
        setSelectedDatasetIds((prev) => {
            const existing = new Set(prev);
            const updated = [...prev];
            for (const ds of datasets) {
                if (!existing.has(ds.id)) updated.push(ds.id);
            }
            // Also prune IDs whose dataset was removed
            const allIds = new Set(datasets.map((d) => d.id));
            return updated.filter((id) => allIds.has(id));
        });
    }, [datasets]);

    // ── Dataset selection toggle helpers ────────────────────────────────────
    const toggleDataset = useCallback((id: string) => {
        setSelectedDatasetIds((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
        );
    }, []);

    const toggleAllDatasets = useCallback(() => {
        if (!datasets) return;
        setSelectedDatasetIds((prev) =>
            prev.length === datasets.length ? [] : datasets.map((d) => d.id)
        );
    }, [datasets]);

    // ── Session updater ─────────────────────────────────────────────────────

    const updateSession = useCallback(
        (updatedSession: ChatSession) => {
            setCurrentSession(updatedSession);
            setSessions((prev) => {
                const updated = prev.map((s) =>
                    s.id === updatedSession.id ? updatedSession : s
                );
                saveSessions(updated);
                // Defer parent update to avoid setState-during-render warning
                queueMicrotask(() => onSessionsUpdate(updated));
                return updated;
            });
        },
        [onSessionsUpdate]
    );

    // ── Plotly JSON extraction ───────────────────────────────────────────────

    const extractPlotlyJSON = useCallback(
        (text: string) => {
            const regex = /```(?:json)?\s*plotly\s*([\s\S]*?)```/gi;
            let match;
            while ((match = regex.exec(text)) !== null) {
                try {
                    const configStr = sanitizeLLMJson(match[1].trim());
                    if (configStr.startsWith("{") && configStr.endsWith("}")) {
                        const config = JSON.parse(configStr);
                        if (config.data && config.layout) {
                            onChartGenerated(config);
                        }
                    }
                } catch (e) {
                    console.error("Failed to parse Plotly config:", e);
                }
            }
        },
        [onChartGenerated]
    );

    // ── Send message ─────────────────────────────────────────────────────────

    const handleSend = async (e?: React.FormEvent, overrideText?: string) => {
        if (e) e.preventDefault();
        const textToSend = (overrideText !== undefined ? overrideText : input).trim();
        if (!textToSend || !currentSession || isTyping) return;

        setError(null);
        const newMsg: Message = { id: Date.now().toString(), role: "user", content: textToSend };
        const updatedMessages = [...currentSession.messages, newMsg];

        // Auto-title from first user message
        const isFirstUserMsg =
            currentSession.messages.filter((m) => m.role === "user").length === 0;
        const title = isFirstUserMsg
            ? textToSend.slice(0, 40) + (textToSend.length > 40 ? "…" : "")
            : currentSession.title;

        const updatedSession: ChatSession = { ...currentSession, messages: updatedMessages, title };
        updateSession(updatedSession);
        setInput("");
        setIsTyping(true);
        setStatusText("Analyzing data...");

        const { ollamaUrl } = loadOllamaSettings();

        // Build LLM context from user-selected datasets, or fall back to session context.
        let contextData = currentSession.contextData;
        let dataRows = currentSession.dataRows;
        if (datasets && datasets.length > 0 && selectedDatasetIds.length > 0) {
            const selected = datasets.filter((d) => selectedDatasetIds.includes(d.id));
            if (selected.length > 0) {
                const built = buildLLMContext(selected);
                contextData = built.contextData;
                dataRows = built.dataRows;
            }
        }

        try {
            const res = await fetch("/api/chat", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    messages: updatedMessages.filter((m) => m.id !== "welcome"),
                    contextData,
                    dataRows,
                    model: selectedModel,
                    ollamaUrl: ollamaUrl || undefined,
                }),
            });

            if (!res.ok) {
                const errData = await res.json().catch(() => ({ error: res.statusText }));
                throw new Error(errData.error || `Server error: ${res.status}`);
            }

            if (!res.body) throw new Error("No response body");

            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let assistantMessage = "";

            const assistantId = (Date.now() + 1).toString();
            const withAssistant: ChatSession = {
                ...updatedSession,
                messages: [
                    ...updatedMessages,
                    { id: assistantId, role: "assistant", content: "" },
                ],
            };
            updateSession(withAssistant);

            let lastStatusUpdate = Date.now();
            const statuses = [
                "Processing data...",
                "Synthesizing visualization...",
                "Optimizing layout...",
                "Finalizing results...",
            ];
            let statusIdx = 0;

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                // Rotate status text every 2 s to give feedback during long responses
                if (Date.now() - lastStatusUpdate > 2000) {
                    setStatusText(statuses[statusIdx % statuses.length]);
                    statusIdx++;
                    lastStatusUpdate = Date.now();
                }

                assistantMessage += decoder.decode(value, { stream: true });

                const streamSession: ChatSession = {
                    ...withAssistant,
                    messages: withAssistant.messages.map((msg) =>
                        msg.id === assistantId
                            ? { ...msg, content: assistantMessage }
                            : msg
                    ),
                };
                updateSession(streamSession);
            }

            extractPlotlyJSON(assistantMessage);
        } catch (err) {
            const errMsg = err instanceof Error ? err.message : "Unknown error";
            setError(errMsg);
            const errorSession: ChatSession = {
                ...updatedSession,
                messages: [
                    ...updatedMessages,
                    {
                        id: Date.now().toString(),
                        role: "assistant",
                        content: `⚠️ **Error**: ${errMsg}`,
                    },
                ],
            };
            updateSession(errorSession);
        } finally {
            setIsTyping(false);
        }
    };

    // ── Type inference ───────────────────────────────────────────────────────

    const inferType = (value: unknown): string => {
        if (value === null || value === undefined) return "null";
        if (typeof value === "boolean") return "boolean";
        if (typeof value === "number") return "number";
        if (typeof value === "string") {
            if (!isNaN(Date.parse(value)) && value.length > 5) return "date";
            if (!isNaN(Number(value)) && value.trim() !== "") return "number";
            return "string";
        }
        return typeof value;
    };

    // ── Data processing after upload ─────────────────────────────────────────

    const processData = (
        data: Record<string, unknown>[],
        fields: string[],
        fileName: string,
        fileType: string,
        sessionOverride?: ChatSession | null
    ) => {
        const session = (sessionOverride ?? currentSession)!;
        if (data.length === 0) {
            const emptySession: ChatSession = {
                ...session,
                messages: [
                    ...session.messages,
                    {
                        id: (Date.now() + 1).toString(),
                        role: "assistant",
                        content: `The uploaded ${fileType} appears to be empty.`,
                    },
                ],
            };
            updateSession(emptySession);
            setIsTyping(false);
            return;
        }

        const schema: Record<string, string> = {};
        fields.forEach((field) => {
            const firstValid = data.find(
                (row) => row[field] !== null && row[field] !== undefined && row[field] !== ""
            );
            schema[field] = firstValid ? inferType(firstValid[field]) : "unknown";
        });

        const aggregations = computeAggregations(data, fields, schema);
        const schemaInfo = [
            `Filename: ${fileName}`,
            `Total Rows: ${data.length}`,
            `Columns: ${fields.length}`,
            `Schema:\n${JSON.stringify(schema, null, 2)}`,
            aggregations
                ? `\nPRE-COMPUTED AGGREGATIONS (calculated from ALL ${data.length} rows — use these exact values for chart data):\n${aggregations}`
                : "",
        ].filter(Boolean).join("\n");

        // For small datasets send all rows so the LLM can see every value.
        // For larger datasets send a short sample; chart values must come from the
        // PRE-COMPUTED AGGREGATIONS above, not from this sample.
        const MAX_FULL_ROWS = 100;
        const SAMPLE_SIZE = 20;
        const dataRowsStr =
            data.length <= MAX_FULL_ROWS
                ? JSON.stringify(data)
                : JSON.stringify(data.slice(0, SAMPLE_SIZE)) +
                  `\n... (${data.length - SAMPLE_SIZE} more rows — use the PRE-COMPUTED AGGREGATIONS in the dataset context for chart values, NOT this sample)`;

        const stats = computeStats(data, fields, schema);
        const statsMarkdown = formatStatsMarkdown(stats);
        const suggestions = generateChartSuggestions(fields, schema);

        const resultSession: ChatSession = {
            ...session,
            contextData: schemaInfo,
            dataRows: dataRowsStr,
            messages: [
                ...session.messages,
                {
                    id: (Date.now() + 1).toString(),
                    role: "assistant",
                    content: `✅ Successfully parsed **${fileName}**\n\n| Metric | Value |\n|--------|-------|\n| Rows | ${data.length.toLocaleString()} |\n| Columns | ${fields.length} |\n| Fields | ${fields.join(", ")} |${statsMarkdown}`,
                    suggestions,
                } as Message,
            ],
        };
        updateSession(resultSession);
        setInputSuggestions(suggestions);
        const sourceType = fileType === "Sample" ? "sample" : fileType === "Live" ? "connector" : "file";
        onDataUploaded(data as Record<string, unknown>[], fields, fileName, sourceType);
        setIsTyping(false);
    };

    // ── File upload handler ──────────────────────────────────────────────────

    const handleFileUpload = useCallback(
        (file: File, sessionOverride?: ChatSession) => {
            const session = sessionOverride ?? currentSession;
            if (!session) return;

            const fileMsg: Message = {
                id: Date.now().toString(),
                role: "user",
                content: `📎 Uploaded **${file.name}**`,
            };
            const sessionSnapshot = { ...session, messages: [...session.messages, fileMsg] };
            updateSession(sessionSnapshot);
            setIsTyping(true);

            const ext = file.name.split(".").pop()?.toLowerCase();

            if (ext === "csv" || file.type === "text/csv") {
                Papa.parse(file, {
                    header: true,
                    skipEmptyLines: true,
                    dynamicTyping: true,
                    complete: (results) => {
                        const fields =
                            results.meta.fields || Object.keys(results.data[0] || {});
                        processData(
                            results.data as Record<string, unknown>[],
                            fields,
                            file.name,
                            "CSV",
                            sessionSnapshot
                        );
                    },
                });
            } else if (ext === "json" || file.type === "application/json") {
                const reader = new FileReader();
                reader.onload = (e) => {
                    try {
                        const json = JSON.parse(e.target?.result as string);
                        const data = Array.isArray(json) ? json : [json];
                        const fields = Object.keys(data[0] || {});
                        processData(data, fields, file.name, "JSON", sessionSnapshot);
                    } catch {
                        updateSession({
                            ...sessionSnapshot,
                            messages: [
                                ...sessionSnapshot.messages,
                                {
                                    id: (Date.now() + 1).toString(),
                                    role: "assistant",
                                    content: "❌ Failed to parse JSON file.",
                                },
                            ],
                        });
                        setIsTyping(false);
                    }
                };
                reader.readAsText(file);
            } else if (ext === "xlsx" || ext === "xls") {
                const reader = new FileReader();
                reader.onload = (e) => {
                    try {
                        const wb = XLSX.read(e.target?.result, { type: "array" });
                        const firstSheet = wb.Sheets[wb.SheetNames[0]];
                        const data = XLSX.utils.sheet_to_json(firstSheet) as Record<
                            string,
                            unknown
                        >[];
                        const fields = Object.keys(data[0] || {});
                        processData(data, fields, file.name, "Excel", sessionSnapshot);
                    } catch {
                        updateSession({
                            ...sessionSnapshot,
                            messages: [
                                ...sessionSnapshot.messages,
                                {
                                    id: (Date.now() + 1).toString(),
                                    role: "assistant",
                                    content: "❌ Failed to parse Excel file.",
                                },
                            ],
                        });
                        setIsTyping(false);
                    }
                };
                reader.readAsArrayBuffer(file);
            } else {
                updateSession({
                    ...sessionSnapshot,
                    messages: [
                        ...sessionSnapshot.messages,
                        {
                            id: (Date.now() + 1).toString(),
                            role: "assistant",
                            content:
                                "I currently support **CSV**, **JSON**, and **Excel** (.xlsx/.xls) files for data visualization.",
                        },
                    ],
                });
                setIsTyping(false);
            }
        },
        [currentSession, updateSession] // eslint-disable-line react-hooks/exhaustive-deps
    );

    // ── Sample data loader ───────────────────────────────────────────────────

    const handleSampleData = useCallback(
        (type: "sales" | "stocks" | "weather", sessionOverride?: ChatSession) => {
            const session = sessionOverride ?? currentSession;
            if (!session) return;
            setIsTyping(true);
            setStatusText("Loading sample dataset...");

            let data: Record<string, unknown>[] = [];
            let fileName = "";

            if (type === "sales") {
                fileName = "sales_2024.csv";
                data = [
                    { Month: "Jan", Revenue: 45000, Orders: 120 },
                    { Month: "Feb", Revenue: 52000, Orders: 145 },
                    { Month: "Mar", Revenue: 48000, Orders: 132 },
                    { Month: "Apr", Revenue: 61000, Orders: 168 },
                    { Month: "May", Revenue: 55000, Orders: 151 },
                    { Month: "Jun", Revenue: 67000, Orders: 184 },
                ];
            } else if (type === "stocks") {
                fileName = "tech_stocks.json";
                data = [
                    { Date: "2024-01", AAPL: 185, MSFT: 390, GOOG: 142 },
                    { Date: "2024-02", AAPL: 188, MSFT: 405, GOOG: 145 },
                    { Date: "2024-03", AAPL: 182, MSFT: 415, GOOG: 151 },
                    { Date: "2024-04", AAPL: 175, MSFT: 425, GOOG: 158 },
                ];
            } else {
                fileName = "weather_history.csv";
                data = [
                    { City: "London", Temp: 12, Rain: 85 },
                    { City: "New York", Temp: 15, Rain: 62 },
                    { City: "Tokyo", Temp: 18, Rain: 45 },
                    { City: "Paris", Temp: 14, Rain: 71 },
                    { City: "Sydney", Temp: 22, Rain: 30 },
                ];
            }

            setTimeout(() => {
                const fields = Object.keys(data[0]);
                processData(data, fields, fileName, "Sample", session);
            }, 800);
        },
        [currentSession] // eslint-disable-line react-hooks/exhaustive-deps
    );

    const messages = currentSession?.messages || [defaultMessage];

    // ── Loading skeleton while hydrating ─────────────────────────────────────

    if (!mounted) {
        return (
            <div
                className="flex flex-col h-full items-center justify-center"
                style={{ background: "var(--bg-secondary)" }}
                aria-busy="true"
                aria-label="Loading chat"
            >
                <Loader2 size={24} className="animate-spin" style={{ color: "var(--text-tertiary)" }} />
            </div>
        );
    }

    // ── Render ───────────────────────────────────────────────────────────────

    return (
        <div
            className="flex flex-col h-full relative"
            style={{ background: "var(--bg-secondary)" }}
            role="main"
            aria-label="Chat interface"
        >
            {/* Header — branding on the left, model selector on the right */}
            <div
                className="px-4 py-2.5 flex items-center justify-between border-b flex-shrink-0"
                style={{ borderColor: "var(--border-primary)", background: "var(--bg-secondary)" }}
            >
                <div className="flex items-center gap-2">
                    <div
                        className="w-7 h-7 rounded-lg flex items-center justify-center"
                        style={{ background: "var(--accent-subtle)" }}
                        aria-hidden="true"
                    >
                        <Sparkles size={14} style={{ color: "var(--accent)" }} />
                    </div>
                    <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                        DataViz AI
                    </h2>
                </div>

                {/* Model selector — changes take effect on the next message send */}
                <label className="flex items-center gap-2" aria-label="Select model">
                    <span className="text-[11px] font-medium" style={{ color: "var(--text-muted)" }}>
                        Model
                    </span>
                    <select
                        value={selectedModel}
                        onChange={(e) => {
                            const model = e.target.value;
                            setSelectedModel(model);
                            // Persist so Settings panel and the next session use this model too
                            const current = loadOllamaSettings();
                            localStorage.setItem(
                                SETTINGS_KEY,
                                JSON.stringify({ ...current, ollamaModel: model })
                            );
                        }}
                        className="text-xs font-mono rounded-lg px-2 py-1 outline-none transition-all cursor-pointer"
                        style={{
                            background: "var(--bg-surface)",
                            color: "var(--text-secondary)",
                            border: "1px solid var(--border-secondary)",
                        }}
                        aria-label="Active Ollama model"
                    >
                        {CHAT_MODELS.map((m) => (
                            <option key={m} value={m} style={{ background: "var(--bg-tertiary)" }}>
                                {m}
                            </option>
                        ))}
                        {/* If a custom model is saved that isn't in the list, show it too */}
                        {!CHAT_MODELS.includes(selectedModel) && (
                            <option value={selectedModel} style={{ background: "var(--bg-tertiary)" }}>
                                {selectedModel}
                            </option>
                        )}
                    </select>
                </label>
            </div>

            {/* Messages
                The top-edge gradient mask creates the "messages fading as they
                scroll up" effect the user requested — older messages dissolve
                toward the top rather than hard-cutting off.
                The UploadZone that previously lived here has moved to the
                WelcomeView in the top pane, so it no longer appears inline. */}
            <div
                ref={scrollRef}
                className="flex-1 overflow-y-auto px-4 py-3 scroll-smooth"
                role="log"
                aria-label="Chat messages"
                aria-live="polite"
                style={{
                    maskImage: "linear-gradient(to bottom, transparent 0%, black 18%)",
                    WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, black 18%)",
                }}
            >
                <div className="flex flex-col gap-3 pb-20" style={{ color: "var(--text-primary)" }}>

                    <AnimatePresence initial={false}>
                        {messages.map((msg) => (
                            <motion.div
                                key={msg.id}
                                initial={{ opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ duration: 0.25 }}
                            >
                                <div className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                                    <div
                                        className={`max-w-[88%] rounded-2xl px-4 py-3 ${
                                            msg.role === "user" ? "rounded-br-md" : "rounded-bl-md"
                                        }`}
                                        role={msg.role === "assistant" ? "article" : undefined}
                                        aria-label={msg.role === "user" ? "Your message" : "Assistant response"}
                                        style={{
                                            background:
                                                msg.role === "user"
                                                    ? "var(--user-bubble)"
                                                    : "var(--assistant-bubble)",
                                            color:
                                                msg.role === "user"
                                                    ? "var(--user-bubble-text)"
                                                    : "var(--assistant-bubble-text)",
                                            border:
                                                msg.role === "assistant"
                                                    ? "1px solid var(--assistant-bubble-border)"
                                                    : "none",
                                        }}
                                    >
                                        {msg.role === "user" ? (
                                            <p className="text-sm leading-relaxed whitespace-pre-wrap">
                                                {msg.content}
                                            </p>
                                        ) : (
                                            renderContent(msg.content)
                                        )}
                                    </div>
                                </div>
                            </motion.div>
                        ))}
                    </AnimatePresence>

                    {/* Typing indicator — now shows rotating status text next to dots */}
                    {isTyping && (
                        <motion.div
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className="flex justify-start"
                            aria-live="polite"
                            aria-label={statusText}
                        >
                            <div
                                className="rounded-2xl rounded-bl-md px-5 py-4 flex items-center gap-3"
                                style={{
                                    background: "var(--assistant-bubble)",
                                    border: "1px solid var(--assistant-bubble-border)",
                                }}
                            >
                                <div className="flex items-center gap-1">
                                    <div className="typing-dot" />
                                    <div className="typing-dot" />
                                    <div className="typing-dot" />
                                </div>
                                {/* Status text was tracked in state but never rendered — fixed */}
                                <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                                    {statusText}
                                </span>
                            </div>
                        </motion.div>
                    )}

                    {error && (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="flex justify-center"
                            role="alert"
                        >
                            <div
                                className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs"
                                style={{ background: "rgba(239,68,68,0.1)", color: "var(--error)" }}
                            >
                                <AlertCircle size={14} aria-hidden="true" />
                                <span>{error}</span>
                            </div>
                        </motion.div>
                    )}
                </div>
            </div>

            {/* Input bar */}
            <div
                className="absolute bottom-0 w-full p-4"
                style={{
                    background: `linear-gradient(to top, var(--bg-secondary) 60%, transparent)`,
                }}
            >
                <AnimatePresence>
                    {input === "" && !isTyping && inputSuggestions.length > 0 && (
                        <motion.div
                            key="input-suggestions"
                            initial={{ opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: 4 }}
                            transition={{ duration: 0.2 }}
                            className="flex flex-wrap gap-1.5 mb-2 px-1"
                        >
                            {inputSuggestions.map((s, i) => (
                                <button
                                    key={i}
                                    type="button"
                                    onClick={() => handleSend(undefined, s)}
                                    className="text-xs px-3 py-1.5 rounded-full transition-all"
                                    style={{
                                        background: "var(--bg-tertiary)",
                                        border: "1px solid var(--border-secondary)",
                                        color: "var(--text-secondary)",
                                    }}
                                    onMouseEnter={(e) => {
                                        e.currentTarget.style.borderColor = "var(--accent)";
                                        e.currentTarget.style.color = "var(--accent)";
                                        e.currentTarget.style.background = "var(--accent-subtle)";
                                    }}
                                    onMouseLeave={(e) => {
                                        e.currentTarget.style.borderColor = "var(--border-secondary)";
                                        e.currentTarget.style.color = "var(--text-secondary)";
                                        e.currentTarget.style.background = "var(--bg-tertiary)";
                                    }}
                                >
                                    {s}
                                </button>
                            ))}
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* ── Data source selector ── */}
                <AnimatePresence>
                    {datasets && datasets.length > 1 && (
                        <motion.div
                            key="source-selector"
                            initial={{ opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: 4 }}
                            transition={{ duration: 0.2 }}
                            className="flex flex-wrap items-center gap-1.5 mb-2 px-1"
                        >
                            <span
                                className="text-[11px] font-semibold flex-shrink-0 mr-0.5"
                                style={{ color: "var(--text-muted)" }}
                            >
                                Query:
                            </span>
                            {/* All toggle */}
                            <button
                                type="button"
                                onClick={toggleAllDatasets}
                                className="text-[11px] px-2.5 py-1 rounded-full font-semibold transition-all flex-shrink-0"
                                style={{
                                    background: selectedDatasetIds.length === datasets.length
                                        ? "var(--accent)"
                                        : "var(--bg-tertiary)",
                                    border: `1px solid ${selectedDatasetIds.length === datasets.length ? "var(--accent)" : "var(--border-secondary)"}`,
                                    color: selectedDatasetIds.length === datasets.length ? "#fff" : "var(--text-secondary)",
                                }}
                            >
                                All
                            </button>
                            {datasets.map((ds) => {
                                const isSelected = selectedDatasetIds.includes(ds.id);
                                const Icon = ds.source === "connector" ? Database : ds.source === "sample" ? Sparkles : FileText;
                                return (
                                    <button
                                        key={ds.id}
                                        type="button"
                                        onClick={() => toggleDataset(ds.id)}
                                        title={ds.name}
                                        className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-full transition-all"
                                        style={{
                                            maxWidth: "160px",
                                            background: isSelected ? "var(--accent-subtle)" : "var(--bg-tertiary)",
                                            border: `1px solid ${isSelected ? "var(--accent-glow)" : "var(--border-secondary)"}`,
                                            color: isSelected ? "var(--accent)" : "var(--text-muted)",
                                        }}
                                        onMouseEnter={(e) => {
                                            if (!isSelected) {
                                                e.currentTarget.style.borderColor = "var(--accent-glow)";
                                                e.currentTarget.style.color = "var(--accent)";
                                            }
                                        }}
                                        onMouseLeave={(e) => {
                                            if (!isSelected) {
                                                e.currentTarget.style.borderColor = "var(--border-secondary)";
                                                e.currentTarget.style.color = "var(--text-muted)";
                                            }
                                        }}
                                    >
                                        <Icon size={10} aria-hidden="true" className="flex-shrink-0" />
                                        <span className="truncate">{ds.name}</span>
                                    </button>
                                );
                            })}
                        </motion.div>
                    )}
                </AnimatePresence>

                <form
                    onSubmit={handleSend}
                    className="relative flex items-center rounded-xl overflow-hidden transition-all"
                    style={{
                        background: "var(--bg-tertiary)",
                        border: "1px solid var(--border-primary)",
                    }}
                    aria-label="Send a message"
                >
                    {/* Add files + Live Data buttons */}
                    <div className="ml-2 flex items-center gap-1.5 flex-shrink-0">
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all"
                            aria-label="Add a file (CSV, JSON, or Excel)"
                            style={{
                                background: "var(--bg-hover)",
                                color: "var(--text-tertiary)",
                                border: "1px solid var(--border-primary)",
                            }}
                            onMouseEnter={(e) => {
                                e.currentTarget.style.background = "var(--accent-subtle)";
                                e.currentTarget.style.color = "var(--accent-hover)";
                                e.currentTarget.style.borderColor = "rgba(201,100,66,0.3)";
                            }}
                            onMouseLeave={(e) => {
                                e.currentTarget.style.background = "var(--bg-hover)";
                                e.currentTarget.style.color = "var(--text-tertiary)";
                                e.currentTarget.style.borderColor = "var(--border-primary)";
                            }}
                        >
                            <Paperclip size={12} aria-hidden="true" />
                            <span>Add files</span>
                        </button>
                        {onConnectorOpen && (
                            <button
                                type="button"
                                onClick={onConnectorOpen}
                                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all"
                                aria-label="Connect a live data source"
                                style={{
                                    background: "var(--bg-hover)",
                                    color: "var(--text-tertiary)",
                                    border: "1px solid var(--border-primary)",
                                }}
                                onMouseEnter={(e) => {
                                    e.currentTarget.style.background = "var(--accent-subtle)";
                                    e.currentTarget.style.color = "var(--accent-hover)";
                                    e.currentTarget.style.borderColor = "rgba(201,100,66,0.3)";
                                }}
                                onMouseLeave={(e) => {
                                    e.currentTarget.style.background = "var(--bg-hover)";
                                    e.currentTarget.style.color = "var(--text-tertiary)";
                                    e.currentTarget.style.borderColor = "var(--border-primary)";
                                }}
                            >
                                <Link2 size={12} aria-hidden="true" />
                                <span>Live Data</span>
                            </button>
                        )}
                    </div>
                    <input
                        ref={fileInputRef}
                        type="file"
                        className="hidden"
                        accept=".csv,.json,.xlsx,.xls"
                        aria-hidden="true"
                        onChange={(e) => {
                            if (e.target.files && e.target.files.length > 0) {
                                handleFileUpload(e.target.files[0]);
                                e.target.value = "";
                            }
                        }}
                    />
                    <input
                        ref={inputRef}
                        type="text"
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        placeholder="Ask for a chart, describe your data..."
                        className="flex-1 py-3.5 outline-none text-sm font-medium bg-transparent"
                        style={{ color: "var(--text-primary)" }}
                        disabled={isTyping}
                        aria-label="Message input"
                        aria-disabled={isTyping}
                    />
                    <button
                        type="submit"
                        disabled={!input.trim() || isTyping}
                        className="pr-3 pl-2 transition-all"
                        aria-label="Send message"
                    >
                        <div
                            className="p-2 rounded-lg flex items-center justify-center transition-all"
                            style={{
                                background: input.trim() ? "var(--accent)" : "transparent",
                                color: input.trim() ? "#fff" : "var(--text-muted)",
                            }}
                        >
                            <Send size={15} className={input.trim() ? "translate-x-[0.5px]" : ""} aria-hidden="true" />
                        </div>
                    </button>
                </form>
            </div>
        </div>
    );
}
