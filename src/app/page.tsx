"use client";

import { useState, useCallback } from "react";
import { Sidebar } from "./components/Sidebar";
import { ChatInterface, type ChatSession } from "./components/ChatInterface";
import { VisualizationDashboard } from "./components/VisualizationDashboard";
import { DataTable } from "./components/DataTable";
import { SettingsPanel } from "./components/SettingsPanel";
import { WelcomeView } from "./components/WelcomeView";
import { AnimatePresence, motion } from "framer-motion";

type ActiveView = "chat" | "dashboard" | "data";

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
    const [tableData, setTableData] = useState<Record<string, unknown>[]>([]);
    const [tableColumns, setTableColumns] = useState<string[]>([]);
    const [newChatTrigger, setNewChatTrigger] = useState(0);

    // Controls WelcomeView: true once a dataset has been loaded
    const [hasData, setHasData] = useState(false);

    // Signals piped from WelcomeView → ChatInterface for file processing
    const [externalFile, setExternalFile] = useState<{ file: File; id: number } | null>(null);
    const [externalSample, setExternalSample] = useState<{ type: "sales" | "stocks" | "weather"; id: number } | null>(null);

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
        (rows: Record<string, unknown>[], columns: string[]) => {
            setTableData(rows);
            setTableColumns(columns);
        },
        []
    );

    const handleNewChat = useCallback(() => {
        setNewChatTrigger((n) => n + 1);
        setHasData(false);
        setActiveView("chat");
    }, []);

    const handleDeleteChart = useCallback((id: string) => {
        setCharts((prev) => prev.filter((c) => c.id !== id));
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
    }, []);

    const handleWelcomeSample = useCallback((type: "sales" | "stocks" | "weather") => {
        setExternalSample({ type, id: Date.now() });
        setHasData(true);
    }, []);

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
                        externalFile={externalFile}
                        externalSample={externalSample}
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
                            <header className="mb-8">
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
                                    {tableData.length > 0
                                        ? `${tableData.length.toLocaleString()} rows × ${tableColumns.length} columns`
                                        : "Upload a dataset using the chat."}
                                </p>
                            </header>
                            {tableData.length > 0 ? (
                                <DataTable data={tableData} columns={tableColumns} />
                            ) : (
                                <div
                                    role="status"
                                    className="flex flex-col items-center justify-center rounded-2xl py-24"
                                    style={{ border: "2px dashed var(--border-secondary)", background: "var(--bg-secondary)" }}
                                >
                                    <p className="text-base font-semibold mb-2" style={{ color: "var(--text-secondary)" }}>
                                        No dataset loaded
                                    </p>
                                    <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                                        Upload a CSV, JSON, or Excel file using the chat.
                                    </p>
                                </div>
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />
        </main>
    );
}
