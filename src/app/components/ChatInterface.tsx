"use client";

import { useState, useRef, useEffect, useCallback, memo } from "react";
import { Send, Paperclip, Loader2, Sparkles, AlertCircle } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import Papa from "papaparse";
import * as XLSX from "xlsx";

export type Message = {
    id: string;
    role: "user" | "assistant";
    content: string;
};

export type ChatSession = {
    id: string;
    title: string;
    messages: Message[];
    contextData: string;
    dataRows: string;
    createdAt: number;
};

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
    onDataUploaded: (rows: Record<string, unknown>[], columns: string[]) => void;
    activeSessionId: string | null;
    newChatSignal: number;
    onSessionChange: (sessionId: string) => void;
    onSessionsUpdate: (sessions: ChatSession[]) => void;
    // File / sample data triggered from the WelcomeView in the top pane
    externalFile?: { file: File; id: number } | null;
    externalSample?: { type: "sales" | "stocks" | "weather"; id: number } | null;
}

export function ChatInterface({
    onChartGenerated,
    onDataUploaded,
    activeSessionId,
    newChatSignal,
    onSessionChange,
    onSessionsUpdate,
    externalFile,
    externalSample,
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
    }, [newChatSignal]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Handle file dropped in the WelcomeView top pane ────────────────────
    useEffect(() => {
        if (!externalFile || !mounted) return;
        handleFileUpload(externalFile.file);
    }, [externalFile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Handle sample data selected in the WelcomeView top pane ────────────
    useEffect(() => {
        if (!externalSample || !mounted) return;
        handleSampleData(externalSample.type);
    }, [externalSample?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Auto-scroll to bottom on new messages ───────────────────────────────

    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [currentSession?.messages, isTyping]);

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

    const handleSend = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        if (!input.trim() || !currentSession) return;

        setError(null);
        const newMsg: Message = { id: Date.now().toString(), role: "user", content: input };
        const updatedMessages = [...currentSession.messages, newMsg];

        // Auto-title from first user message
        const isFirstUserMsg =
            currentSession.messages.filter((m) => m.role === "user").length === 0;
        const title = isFirstUserMsg
            ? input.slice(0, 40) + (input.length > 40 ? "…" : "")
            : currentSession.title;

        const updatedSession: ChatSession = { ...currentSession, messages: updatedMessages, title };
        updateSession(updatedSession);
        setInput("");
        setIsTyping(true);
        setStatusText("Analyzing data...");

        // Use the model selected in the header dropdown.
        // ollamaUrl still comes from settings (only configurable in Settings panel).
        const { ollamaUrl } = loadOllamaSettings();

        try {
            const res = await fetch("/api/chat", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    messages: updatedMessages.filter((m) => m.id !== "welcome"),
                    contextData: currentSession.contextData,
                    dataRows: currentSession.dataRows,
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
        fileType: string
    ) => {
        if (data.length === 0) {
            const emptySession: ChatSession = {
                ...currentSession!,
                messages: [
                    ...currentSession!.messages,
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

        const schemaInfo = `Filename: ${fileName}\nTotal Rows: ${data.length}\nColumns: ${fields.length}\nSchema:\n${JSON.stringify(schema, null, 2)}`;

        // For manageable datasets send all rows; for larger ones send a sample + note
        const MAX_ROWS_FOR_CONTEXT = 500;
        const dataRowsStr =
            data.length <= MAX_ROWS_FOR_CONTEXT
                ? JSON.stringify(data)
                : JSON.stringify(data.slice(0, 50)) + `\n... (${data.length - 50} more rows)`;

        const resultSession: ChatSession = {
            ...currentSession!,
            contextData: schemaInfo,
            dataRows: dataRowsStr,
            messages: [
                ...currentSession!.messages,
                {
                    id: (Date.now() + 1).toString(),
                    role: "assistant",
                    // Fixed: previously had two "Columns" rows in the table
                    content: `✅ Successfully parsed **${fileName}**\n\n| Metric | Value |\n|--------|-------|\n| Rows | ${data.length.toLocaleString()} |\n| Columns | ${fields.length} |\n| Fields | ${fields.join(", ")} |\n\nWhat kind of visualization would you like to see?`,
                },
            ],
        };
        updateSession(resultSession);
        onDataUploaded(data as Record<string, unknown>[], fields);
        setIsTyping(false);
    };

    // ── File upload handler ──────────────────────────────────────────────────

    const handleFileUpload = useCallback(
        (file: File) => {
            if (!currentSession) return;

            const fileMsg: Message = {
                id: Date.now().toString(),
                role: "user",
                content: `📎 Uploaded **${file.name}**`,
            };
            // Capture current session before async ops to avoid stale-closure bugs
            const sessionSnapshot = { ...currentSession, messages: [...currentSession.messages, fileMsg] };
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
                            "CSV"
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
                        processData(data, fields, file.name, "JSON");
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
                        processData(data, fields, file.name, "Excel");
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
        (type: "sales" | "stocks" | "weather") => {
            if (!currentSession) return;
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
                processData(data, fields, fileName, "Sample");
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
                                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                            >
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
                <form
                    onSubmit={handleSend}
                    className="relative flex items-center rounded-xl overflow-hidden transition-all"
                    style={{
                        background: "var(--bg-tertiary)",
                        border: "1px solid var(--border-primary)",
                    }}
                    aria-label="Send a message"
                >
                    {/* "Add files" button — replaces the old hidden paperclip icon.
                        Visible with a label so users know they can attach more files
                        after the initial upload in the WelcomeView. */}
                    <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="ml-2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold flex-shrink-0 transition-all"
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
