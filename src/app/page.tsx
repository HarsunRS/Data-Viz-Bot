"use client";

import { useState, useCallback } from "react";
import { Sidebar } from "./components/Sidebar";
import { ChatInterface, type ChatSession } from "./components/ChatInterface";
import { VisualizationDashboard } from "./components/VisualizationDashboard";
import { DataTable } from "./components/DataTable";
import { SettingsPanel } from "./components/SettingsPanel";
import { WelcomeView } from "./components/WelcomeView";
import { ConnectorModal } from "./components/ConnectorModal";
import { AnimatePresence, motion } from "framer-motion";
import { FileText, Database, Sparkles, X, Table2, Loader2, RefreshCw } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type ActiveView = "chat" | "dashboard" | "data";

export interface Dataset {
    id: string;
    name: string;
    rows: Record<string, unknown>[];
    columns: string[];
    source: "file" | "sample" | "connector";
    addedAt: number;
}

export interface ChartConfig {
    id: string;
    title?: string;
    data: Array<{
        type?: string;
        x?: unknown[];
        y?: unknown[];
        values?: unknown[];
        labels?: string[];
        [key: string]: unknown;
    }>;
    layout: Record<string, unknown>;
}

export default function Home() {
    const [charts, setCharts] = useState<ChartConfig[]>([]);
    const [sessions, setSessions] = useState<ChatSession[]>([]);
    const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
    const [activeView, setActiveView] = useState<ActiveView>("chat");
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [datasets, setDatasets] = useState<Dataset[]>([]);
    const [activeDatasetId, setActiveDatasetId] = useState<string | null>(null);
    const [newChatTrigger, setNewChatTrigger] = useState(0);
    const [dataViewMode, setDataViewMode] = useState<"table" | "insights">("table");
    const [datasetInsights, setDatasetInsights] = useState<Record<string, { content: string; loading: boolean; error?: string }>>({});

    // Controls WelcomeView: true once a dataset has been loaded
    const [hasData, setHasData] = useState(false);

    // Signals piped from WelcomeView → ChatInterface for file processing
    const [externalFile, setExternalFile] = useState<{ file: File; id: number } | null>(null);
    const [externalSample, setExternalSample] = useState<{ type: "sales" | "stocks" | "weather"; id: number } | null>(null);

    // Live connector state
    const [connectorOpen, setConnectorOpen] = useState(false);
    const [externalConnectorData, setExternalConnectorData] = useState<{
        rows: Record<string, unknown>[];
        columns: string[];
        sourceName: string;
        id: number;
    } | null>(null);

    // ── Callbacks ──────────────────────────────────────────────────────────────

    const handleChartGenerated = useCallback((chart: unknown) => {
        const withId = {
            ...(chart as Omit<ChartConfig, "id">),
            id: `chart-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        } as ChartConfig;
        setCharts((prev) => [withId, ...prev]);
        // Auto-switch to the dashboard so the user sees the new chart
        setActiveView("dashboard");
    }, []);

    const handleDataUploaded = useCallback(
        (rows: Record<string, unknown>[], columns: string[], name: string, source: "file" | "sample" | "connector") => {
            const newDataset: Dataset = {
                id: `ds-${Date.now()}-${Math.random().toString(36).slice(2)}`,
                name,
                rows,
                columns,
                source,
                addedAt: Date.now(),
            };
            setDatasets((prev) => [newDataset, ...prev]);
            setActiveDatasetId(newDataset.id);
        },
        []
    );

    const handleRemoveDataset = useCallback((id: string) => {
        setDatasets((prev) => {
            const next = prev.filter((d) => d.id !== id);
            setActiveDatasetId((cur) => {
                if (cur !== id) return cur;
                return next.length > 0 ? next[0].id : null;
            });
            return next;
        });
        setDatasetInsights((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
        });
    }, []);

    const handleGenerateInsights = useCallback(async (ds: Dataset, force = false) => {
        setActiveDatasetId(ds.id);
        setDataViewMode("insights");

        // Return cached result unless forcing a refresh
        if (!force && datasetInsights[ds.id]?.content) return;

        setDatasetInsights((prev) => ({ ...prev, [ds.id]: { content: "", loading: true } }));

        try {
            // Build a lightweight schema + numeric stats for the prompt
            const schema: Record<string, string> = {};
            const numStats: string[] = [];
            for (const col of ds.columns) {
                const sample = ds.rows.find((r) => r[col] != null && r[col] !== "");
                const v = sample?.[col];
                if (typeof v === "number") {
                    schema[col] = "number";
                    const vals = ds.rows.map((r) => Number(r[col])).filter((n) => !isNaN(n));
                    if (vals.length) {
                        const sum = vals.reduce((a, b) => a + b, 0);
                        const min = Math.min(...vals), max = Math.max(...vals);
                        numStats.push(`${col}: min=${min}, max=${max}, avg=${(sum / vals.length).toFixed(2)}`);
                    }
                } else if (typeof v === "string") {
                    schema[col] = (!isNaN(Number(v)) && v.trim() !== "") ? "number" : "string";
                } else if (v == null) {
                    schema[col] = "unknown";
                } else {
                    schema[col] = typeof v;
                }
            }

            const contextData = [
                `Dataset: ${ds.name}`,
                `Source: ${ds.source}`,
                `Total Rows: ${ds.rows.length}`,
                `Columns (${ds.columns.length}): ${ds.columns.join(", ")}`,
                `Column types: ${JSON.stringify(schema)}`,
                numStats.length ? `Numeric summary:\n${numStats.join("\n")}` : "",
            ].filter(Boolean).join("\n");

            const sampleRows = JSON.stringify(ds.rows.slice(0, 30));

            const settings = (() => {
                try { return JSON.parse(localStorage.getItem("dataviz-settings") || "{}"); }
                catch { return {}; }
            })();

            const res = await fetch("/api/chat", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    messages: [{
                        role: "user",
                        content: `You are a senior data analyst. Produce a structured briefing for this dataset using exactly these ## sections:\n\n## Overview\nWhat this dataset contains and what domain it covers.\n\n## Key Metrics\nThe most important numbers: totals, averages, ranges, unique value counts.\n\n## Patterns & Distributions\nNotable distributions, dominant categories, concentrations, or time trends.\n\n## Data Quality\nSparse columns, outliers, type mismatches, or fields needing cleaning.\n\n## Analyst Notes\n5 specific, actionable observations — what to investigate or visualize first.\n\nUse actual column names and real values. Keep each section concise.`,
                    }],
                    contextData,
                    dataRows: sampleRows,
                    model: settings.ollamaModel || "qwen2.5-coder",
                    ollamaUrl: settings.ollamaUrl || undefined,
                }),
            });

            if (!res.ok || !res.body) throw new Error("Request failed");

            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let text = "";

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                text += decoder.decode(value, { stream: true });
                setDatasetInsights((prev) => ({ ...prev, [ds.id]: { content: text, loading: true } }));
            }

            setDatasetInsights((prev) => ({ ...prev, [ds.id]: { content: text, loading: false } }));
        } catch {
            setDatasetInsights((prev) => ({
                ...prev,
                [ds.id]: { content: "", loading: false, error: "Could not generate insights — is Ollama running?" },
            }));
        }
    }, [datasetInsights]);

    const handleNewChat = useCallback(() => {
        setNewChatTrigger((n) => n + 1);
        setHasData(false);
        setActiveView("chat");
    }, []);

    const handleDeleteChart = useCallback((id: string) => {
        setCharts((prev) => prev.filter((c) => c.id !== id));
    }, []);

    const handleReplaceChart = useCallback((id: string, newChart: Omit<ChartConfig, "id">) => {
        setCharts((prev) => prev.map((c) => c.id === id ? { ...newChart, id } : c));
    }, []);

    const handleDeleteSession = useCallback(
        (id: string) => {
            setSessions((prev) => {
                const updated = prev.filter((s) => s.id !== id);
                if (id === activeSessionId) {
                    setActiveSessionId(updated.length > 0 ? updated[0].id : null);
                }
                return updated;
            });
        },
        [activeSessionId]
    );

    // WelcomeView callbacks — immediately flip to chat so the processing
    // animation in ChatInterface is visible right away
    const handleWelcomeFile = useCallback((file: File) => {
        setExternalFile({ file, id: Date.now() });
        setHasData(true);
        setActiveView("chat");
    }, []);

    const handleWelcomeSample = useCallback((type: "sales" | "stocks" | "weather") => {
        setExternalSample({ type, id: Date.now() });
        setHasData(true);
    }, []);

    const handleConnectorData = useCallback(
        (rows: Record<string, unknown>[], columns: string[], sourceName: string) => {
            setExternalConnectorData({ rows, columns, sourceName, id: Date.now() });
            setHasData(true);
            setConnectorOpen(false);
        },
        []
    );

    // ── Render ─────────────────────────────────────────────────────────────────

    return (
        <main
            className="flex h-screen w-full overflow-hidden"
            style={{ background: "var(--bg-primary)" }}
        >
            <Sidebar
                sessions={sessions}
                activeSessionId={activeSessionId}
                activeView={activeView}
                onNewChat={handleNewChat}
                onSelectSession={(id) => setActiveSessionId(id)}
                onDeleteSession={handleDeleteSession}
                onViewChange={setActiveView}
                onOpenSettings={() => setSettingsOpen(true)}
            />

            {/* ── Main content area ── */}
            <div className="relative flex-1 overflow-hidden">

                {/* ── Chat — always mounted to preserve session state.
                    Hidden via CSS (not unmounted) when another tab is active. ── */}
                <div
                    className="absolute inset-0 flex flex-col"
                    style={{ display: activeView === "chat" ? "flex" : "none" }}
                >
                    {/* WelcomeView overlays the chat area until a dataset is loaded */}
                    <AnimatePresence>
                        {!hasData && (
                            <motion.div
                                key="welcome"
                                className="absolute inset-0 z-10"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0, scale: 0.97, y: -16 }}
                                transition={{ duration: 0.35, ease: "easeInOut" }}
                            >
                                <WelcomeView
                                    onFileAccept={handleWelcomeFile}
                                    onSampleData={handleWelcomeSample}
                                    onConnectorOpen={() => setConnectorOpen(true)}
                                />
                            </motion.div>
                        )}
                    </AnimatePresence>

                    <ChatInterface
                        onChartGenerated={handleChartGenerated}
                        onDataUploaded={handleDataUploaded}
                        activeSessionId={activeSessionId}
                        newChatSignal={newChatTrigger}
                        onSessionChange={setActiveSessionId}
                        onSessionsUpdate={setSessions}
                        datasets={datasets}
                        externalFile={externalFile}
                        externalSample={externalSample}
                        externalConnectorData={externalConnectorData}
                        onConnectorOpen={() => setConnectorOpen(true)}
                    />
                </div>

                {/* ── Dashboard & Data — mounted on top with enter/exit animations ── */}
                <AnimatePresence mode="wait">
                    {activeView === "dashboard" && (
                        <motion.div
                            key="dashboard"
                            className="absolute inset-0"
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.25, ease: "easeOut" }}
                        >
                            <VisualizationDashboard
                                charts={charts}
                                onDeleteChart={handleDeleteChart}
                                onReplaceChart={handleReplaceChart}
                                contextData={(() => {
                                    const ds = datasets.find((d) => d.id === activeDatasetId) ?? datasets[0];
                                    return ds ? `Columns: ${ds.columns.join(", ")}\nTotal rows: ${ds.rows.length}` : "";
                                })()}
                                dataRows={(() => {
                                    const ds = datasets.find((d) => d.id === activeDatasetId) ?? datasets[0];
                                    return ds && ds.rows.length > 0 ? JSON.stringify(ds.rows.slice(0, 20)) : "";
                                })()}
                            />
                        </motion.div>
                    )}

                    {activeView === "data" && (
                        <motion.div
                            key="data"
                            className="absolute inset-0 overflow-y-auto p-8"
                            style={{ background: "var(--bg-primary)" }}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.2 }}
                        >
                            <header className="mb-6 flex items-end justify-between">
                                <div>
                                    <h1
                                        className="text-2xl tracking-tight mb-1"
                                        style={{
                                            color: "var(--text-primary)",
                                            fontFamily: "var(--font-lora), Georgia, serif",
                                            fontWeight: 500,
                                        }}
                                    >
                                        Data Explorer
                                    </h1>
                                    <p className="text-sm" style={{ color: "var(--text-tertiary)" }}>
                                        {datasets.length > 0
                                            ? `${datasets.length} dataset${datasets.length !== 1 ? "s" : ""} loaded`
                                            : "Upload a dataset using the chat or connect a live source."}
                                    </p>
                                </div>
                            </header>

                            {datasets.length === 0 ? (
                                <div
                                    role="status"
                                    className="flex flex-col items-center justify-center rounded-2xl py-24"
                                    style={{ border: "2px dashed var(--border-secondary)", background: "var(--bg-secondary)" }}
                                >
                                    <div
                                        className="w-14 h-14 rounded-2xl flex items-center justify-center mb-4"
                                        style={{ background: "var(--accent-subtle)" }}
                                        aria-hidden="true"
                                    >
                                        <Table2 size={24} style={{ color: "var(--accent)" }} />
                                    </div>
                                    <p className="text-base font-semibold mb-1" style={{ color: "var(--text-secondary)" }}>
                                        No datasets yet
                                    </p>
                                    <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                                        Upload a CSV, JSON, or Excel file — or connect a live source.
                                    </p>
                                </div>
                            ) : (
                                <div className="flex gap-5 items-start">
                                    {/* ── Source sidebar ── */}
                                    <div className="w-60 flex-shrink-0 flex flex-col gap-2">
                                        {datasets.map((ds) => {
                                            const isActive = ds.id === activeDatasetId;
                                            const Icon = ds.source === "connector" ? Database : ds.source === "sample" ? Sparkles : FileText;
                                            const mins = Math.floor((Date.now() - ds.addedAt) / 60000);
                                            const ago = mins < 1 ? "just now" : mins < 60 ? `${mins}m ago` : `${Math.floor(mins / 60)}h ago`;
                                            const hasInsights = !!datasetInsights[ds.id]?.content;
                                            const isLoadingInsights = !!datasetInsights[ds.id]?.loading;
                                            return (
                                                <div
                                                    key={ds.id}
                                                    role="button"
                                                    tabIndex={0}
                                                    onClick={() => { setActiveDatasetId(ds.id); }}
                                                    onKeyDown={(e) => e.key === "Enter" && setActiveDatasetId(ds.id)}
                                                    className="w-full text-left rounded-xl p-3 transition-all group/ds cursor-pointer"
                                                    style={{
                                                        background: isActive ? "var(--accent-subtle)" : "var(--bg-secondary)",
                                                        border: `1px solid ${isActive ? "var(--accent-glow)" : "var(--border-primary)"}`,
                                                    }}
                                                    aria-pressed={isActive}
                                                    aria-label={`Select dataset ${ds.name}`}
                                                >
                                                    <div className="flex items-start justify-between gap-1.5">
                                                        <div className="flex items-start gap-2 min-w-0">
                                                            <div
                                                                className="mt-0.5 flex-shrink-0 w-6 h-6 rounded-md flex items-center justify-center"
                                                                style={{ background: isActive ? "var(--accent)" : "var(--bg-tertiary)" }}
                                                                aria-hidden="true"
                                                            >
                                                                <Icon size={12} style={{ color: isActive ? "#fff" : "var(--accent)" }} />
                                                            </div>
                                                            <div className="min-w-0">
                                                                <p
                                                                    className="text-xs font-semibold truncate leading-tight"
                                                                    style={{ color: "var(--text-primary)" }}
                                                                    title={ds.name}
                                                                >
                                                                    {ds.name}
                                                                </p>
                                                                <p className="text-[11px] mt-0.5" style={{ color: "var(--text-muted)" }}>
                                                                    {ds.rows.length.toLocaleString()} rows · {ds.columns.length} cols
                                                                </p>
                                                            </div>
                                                        </div>
                                                        <button
                                                            onClick={(e) => { e.stopPropagation(); handleRemoveDataset(ds.id); }}
                                                            className="flex-shrink-0 p-0.5 rounded opacity-0 group-hover/ds:opacity-100 transition-opacity hover:bg-[var(--bg-hover)]"
                                                            style={{ color: "var(--text-muted)" }}
                                                            aria-label={`Remove dataset ${ds.name}`}
                                                            title="Remove"
                                                        >
                                                            <X size={12} />
                                                        </button>
                                                    </div>

                                                    {/* Source badge + timestamp */}
                                                    <div className="flex items-center gap-1.5 mt-2">
                                                        <span
                                                            className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded"
                                                            style={{ background: "var(--bg-tertiary)", color: "var(--text-tertiary)" }}
                                                        >
                                                            {ds.source === "connector" ? "Live" : ds.source === "sample" ? "Sample" : ds.name.split(".").pop()?.toUpperCase() ?? "File"}
                                                        </span>
                                                        <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>{ago}</span>
                                                    </div>

                                                    {/* Insights button */}
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); handleGenerateInsights(ds); }}
                                                        className="mt-2.5 w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-semibold transition-all"
                                                        style={{
                                                            background: hasInsights
                                                                ? "var(--accent-subtle)"
                                                                : "var(--bg-tertiary)",
                                                            border: `1px solid ${hasInsights ? "var(--accent-glow)" : "var(--border-primary)"}`,
                                                            color: hasInsights ? "var(--accent)" : "var(--text-muted)",
                                                        }}
                                                        aria-label={`Generate insights for ${ds.name}`}
                                                        title="AI Insights"
                                                        disabled={isLoadingInsights}
                                                    >
                                                        {isLoadingInsights
                                                            ? <Loader2 size={11} className="animate-spin" />
                                                            : <Sparkles size={11} />}
                                                        {isLoadingInsights ? "Analyzing…" : hasInsights ? "View Insights" : "Insights"}
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>

                                    {/* ── Right panel (Table / Insights) ── */}
                                    <div className="flex-1 min-w-0">
                                        {(() => {
                                            const active = datasets.find((d) => d.id === activeDatasetId) ?? datasets[0];
                                            if (!active) return null;
                                            const insight = datasetInsights[active.id];
                                            return (
                                                <div>
                                                    {/* Tab toggle */}
                                                    <div className="flex items-center gap-1 mb-4">
                                                        <button
                                                            onClick={() => setDataViewMode("table")}
                                                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all"
                                                            style={{
                                                                background: dataViewMode === "table" ? "var(--accent)" : "var(--bg-secondary)",
                                                                color: dataViewMode === "table" ? "#fff" : "var(--text-secondary)",
                                                                border: `1px solid ${dataViewMode === "table" ? "var(--accent)" : "var(--border-primary)"}`,
                                                            }}
                                                        >
                                                            <Table2 size={12} aria-hidden="true" />
                                                            Table
                                                        </button>
                                                        <button
                                                            onClick={() => {
                                                                setDataViewMode("insights");
                                                                if (!insight?.content && !insight?.loading) {
                                                                    handleGenerateInsights(active);
                                                                }
                                                            }}
                                                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all"
                                                            style={{
                                                                background: dataViewMode === "insights" ? "var(--accent)" : "var(--bg-secondary)",
                                                                color: dataViewMode === "insights" ? "#fff" : "var(--text-secondary)",
                                                                border: `1px solid ${dataViewMode === "insights" ? "var(--accent)" : "var(--border-primary)"}`,
                                                            }}
                                                        >
                                                            <Sparkles size={12} aria-hidden="true" />
                                                            Insights
                                                        </button>
                                                    </div>

                                                    <AnimatePresence mode="wait">
                                                        {dataViewMode === "table" ? (
                                                            <motion.div key="table" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
                                                                <DataTable data={active.rows} columns={active.columns} />
                                                            </motion.div>
                                                        ) : (
                                                            <motion.div key="insights" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
                                                                <div
                                                                    className="rounded-2xl overflow-hidden"
                                                                    style={{ background: "var(--bg-secondary)", border: "1px solid var(--border-primary)" }}
                                                                >
                                                                    {/* Insights header */}
                                                                    <div className="px-5 py-4 flex items-center justify-between border-b" style={{ borderColor: "var(--border-primary)" }}>
                                                                        <div className="flex items-center gap-2.5">
                                                                            <div className="p-2 rounded-lg" style={{ background: "var(--accent-subtle)" }} aria-hidden="true">
                                                                                <Sparkles size={16} style={{ color: "var(--accent)" }} />
                                                                            </div>
                                                                            <div>
                                                                                <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                                                                                    AI Insights
                                                                                </h3>
                                                                                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                                                                                    {active.name} · {active.rows.length.toLocaleString()} rows
                                                                                </p>
                                                                            </div>
                                                                        </div>
                                                                        {insight?.content && !insight.loading && (
                                                                            <button
                                                                                onClick={() => handleGenerateInsights(active, true)}
                                                                                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all hover:bg-[var(--bg-hover)]"
                                                                                style={{ color: "var(--text-tertiary)", border: "1px solid var(--border-primary)" }}
                                                                                title="Regenerate insights"
                                                                            >
                                                                                <RefreshCw size={12} />
                                                                                Refresh
                                                                            </button>
                                                                        )}
                                                                    </div>

                                                                    {/* Insights body */}
                                                                    <div className="px-6 py-5">
                                                                        {insight?.error ? (
                                                                            <p className="text-sm" style={{ color: "var(--error, #ef4444)" }}>{insight.error}</p>
                                                                        ) : !insight?.content ? (
                                                                            <div className="flex items-center gap-3 py-8 justify-center">
                                                                                <Loader2 size={18} className="animate-spin" style={{ color: "var(--accent)" }} />
                                                                                <span className="text-sm" style={{ color: "var(--text-muted)" }}>Analyzing dataset…</span>
                                                                            </div>
                                                                        ) : (
                                                                            <div
                                                                                className="prose prose-sm max-w-none"
                                                                                style={{ "--tw-prose-body": "var(--text-secondary)", "--tw-prose-headings": "var(--text-primary)", "--tw-prose-bullets": "var(--accent)" } as React.CSSProperties}
                                                                            >
                                                                                <ReactMarkdown
                                                                                    remarkPlugins={[remarkGfm]}
                                                                                    components={{
                                                                                        h2: ({ children }) => (
                                                                                            <h2 className="text-sm font-bold mt-5 mb-1.5 first:mt-0 flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
                                                                                                <span className="w-1 h-4 rounded-full flex-shrink-0" style={{ background: "var(--accent)" }} aria-hidden="true" />
                                                                                                {children}
                                                                                            </h2>
                                                                                        ),
                                                                                        p: ({ children }) => (
                                                                                            <p className="text-sm leading-relaxed mb-2" style={{ color: "var(--text-secondary)" }}>{children}</p>
                                                                                        ),
                                                                                        ul: ({ children }) => (
                                                                                            <ul className="space-y-1 mb-2 pl-4">{children}</ul>
                                                                                        ),
                                                                                        li: ({ children }) => (
                                                                                            <li className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                                                                                                <span className="mr-1.5" style={{ color: "var(--accent)" }}>·</span>{children}
                                                                                            </li>
                                                                                        ),
                                                                                        strong: ({ children }) => (
                                                                                            <strong className="font-semibold" style={{ color: "var(--text-primary)" }}>{children}</strong>
                                                                                        ),
                                                                                        code: ({ children }) => (
                                                                                            <code className="text-xs px-1.5 py-0.5 rounded font-mono" style={{ background: "var(--bg-tertiary)", color: "var(--accent)" }}>{children}</code>
                                                                                        ),
                                                                                    }}
                                                                                >
                                                                                    {insight.content}
                                                                                </ReactMarkdown>
                                                                                {insight.loading && (
                                                                                    <span className="inline-block w-1.5 h-3.5 ml-0.5 rounded-sm animate-pulse" style={{ background: "var(--accent)" }} aria-hidden="true" />
                                                                                )}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            </motion.div>
                                                        )}
                                                    </AnimatePresence>
                                                </div>
                                            );
                                        })()}
                                    </div>
                                </div>
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />

            <ConnectorModal
                open={connectorOpen}
                onClose={() => setConnectorOpen(false)}
                onConnect={handleConnectorData}
            />
        </main>
    );
}
