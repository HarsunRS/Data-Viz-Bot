"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Database, Sheet, Loader2, AlertCircle, CheckCircle2, Link2 } from "lucide-react";

type Tab = "sheets" | "airtable" | "sql";

interface ConnectorModalProps {
    open: boolean;
    onClose: () => void;
    onConnect: (rows: Record<string, unknown>[], columns: string[], sourceName: string) => void;
}

const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "sheets", label: "Google Sheets", icon: <Sheet size={14} /> },
    { id: "airtable", label: "Airtable", icon: <Database size={14} /> },
    { id: "sql", label: "PostgreSQL", icon: <Database size={14} /> },
];

function InputField({
    label,
    value,
    onChange,
    placeholder,
    type = "text",
    hint,
}: {
    label: string;
    value: string;
    onChange: (v: string) => void;
    placeholder?: string;
    type?: string;
    hint?: string;
}) {
    return (
        <div>
            <label className="block text-xs font-semibold mb-1.5" style={{ color: "var(--text-secondary)" }}>
                {label}
            </label>
            <input
                type={type}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                className="w-full px-3 py-2 rounded-xl text-sm outline-none transition-all"
                style={{
                    background: "var(--bg-tertiary)",
                    border: "1px solid var(--border-secondary)",
                    color: "var(--text-primary)",
                }}
                onFocus={(e) => (e.currentTarget.style.borderColor = "var(--accent)")}
                onBlur={(e) => (e.currentTarget.style.borderColor = "var(--border-secondary)")}
            />
            {hint && (
                <p className="text-[11px] mt-1.5" style={{ color: "var(--text-muted)" }}>
                    {hint}
                </p>
            )}
        </div>
    );
}

function TextareaField({
    label,
    value,
    onChange,
    placeholder,
    rows = 4,
    hint,
}: {
    label: string;
    value: string;
    onChange: (v: string) => void;
    placeholder?: string;
    rows?: number;
    hint?: string;
}) {
    return (
        <div>
            <label className="block text-xs font-semibold mb-1.5" style={{ color: "var(--text-secondary)" }}>
                {label}
            </label>
            <textarea
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                rows={rows}
                className="w-full px-3 py-2 rounded-xl text-sm outline-none transition-all font-mono resize-none"
                style={{
                    background: "var(--bg-tertiary)",
                    border: "1px solid var(--border-secondary)",
                    color: "var(--text-primary)",
                    lineHeight: 1.6,
                }}
                onFocus={(e) => (e.currentTarget.style.borderColor = "var(--accent)")}
                onBlur={(e) => (e.currentTarget.style.borderColor = "var(--border-secondary)")}
            />
            {hint && (
                <p className="text-[11px] mt-1.5" style={{ color: "var(--text-muted)" }}>
                    {hint}
                </p>
            )}
        </div>
    );
}

export function ConnectorModal({ open, onClose, onConnect }: ConnectorModalProps) {
    const [tab, setTab] = useState<Tab>("sheets");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);

    // Google Sheets
    const [sheetsUrl, setSheetsUrl] = useState("");

    // Airtable
    const [airtableToken, setAirtableToken] = useState("");
    const [airtableBaseId, setAirtableBaseId] = useState("");
    const [airtableTable, setAirtableTable] = useState("");

    // SQL
    const [sqlConn, setSqlConn] = useState("");
    const [sqlQuery, setSqlQuery] = useState("SELECT * FROM your_table LIMIT 500;");

    const reset = () => {
        setError(null);
        setSuccess(null);
    };

    const handleConnect = async () => {
        reset();
        setLoading(true);

        try {
            let body: Record<string, unknown>;

            if (tab === "sheets") {
                body = { type: "sheets", url: sheetsUrl };
            } else if (tab === "airtable") {
                body = { type: "airtable", token: airtableToken, baseId: airtableBaseId, tableName: airtableTable };
            } else {
                body = { type: "sql", connectionString: sqlConn, query: sqlQuery };
            }

            const res = await fetch("/api/connect", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });

            const data = await res.json() as { rows?: Record<string, unknown>[]; columns?: string[]; sourceName?: string; error?: string };

            if (!res.ok) throw new Error(data.error || "Connection failed");

            const { rows = [], columns = [], sourceName = "Live Source" } = data;
            setSuccess(`Connected — ${rows.length.toLocaleString()} rows × ${columns.length} columns`);

            setTimeout(() => {
                onConnect(rows, columns, sourceName);
                onClose();
            }, 800);
        } catch (e) {
            setError((e as Error).message);
        } finally {
            setLoading(false);
        }
    };

    const canConnect = (() => {
        if (tab === "sheets") return sheetsUrl.trim().length > 0;
        if (tab === "airtable") return airtableToken.trim() && airtableBaseId.trim() && airtableTable.trim();
        return sqlConn.trim() && sqlQuery.trim();
    })();

    return (
        <AnimatePresence>
            {open && (
                <>
                    {/* Backdrop */}
                    <motion.div
                        className="fixed inset-0 z-40"
                        style={{ background: "rgba(0,0,0,0.45)", backdropFilter: "blur(4px)" }}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={onClose}
                    />

                    {/* Dialog */}
                    <motion.div
                        className="fixed inset-0 z-50 flex items-center justify-center p-4"
                        initial={{ opacity: 0, scale: 0.95, y: 8 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95, y: 8 }}
                        transition={{ type: "spring", stiffness: 380, damping: 30 }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div
                            className="w-full max-w-lg rounded-2xl flex flex-col shadow-2xl"
                            style={{
                                background: "var(--bg-secondary)",
                                border: "1px solid var(--border-secondary)",
                                maxHeight: "90vh",
                            }}
                        >
                            {/* Header */}
                            <div
                                className="flex items-center justify-between px-6 py-4 shrink-0"
                                style={{ borderBottom: "1px solid var(--border-secondary)" }}
                            >
                                <div className="flex items-center gap-2.5">
                                    <div
                                        className="w-8 h-8 rounded-lg flex items-center justify-center"
                                        style={{ background: "var(--accent-subtle)" }}
                                    >
                                        <Link2 size={15} style={{ color: "var(--accent)" }} />
                                    </div>
                                    <div>
                                        <h2
                                            className="text-base font-semibold"
                                            style={{
                                                color: "var(--text-primary)",
                                                fontFamily: "var(--font-lora), Georgia, serif",
                                            }}
                                        >
                                            Connect Live Source
                                        </h2>
                                        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                                            Pull data directly from an external source
                                        </p>
                                    </div>
                                </div>
                                <button
                                    onClick={onClose}
                                    className="p-1.5 rounded-md transition-colors hover:bg-[var(--bg-hover)]"
                                    style={{ color: "var(--text-tertiary)" }}
                                    aria-label="Close"
                                >
                                    <X size={18} />
                                </button>
                            </div>

                            {/* Tabs */}
                            <div
                                className="flex gap-1 px-6 pt-4 shrink-0"
                                style={{ borderBottom: "1px solid var(--border-primary)" }}
                            >
                                {TABS.map(({ id, label, icon }) => (
                                    <button
                                        key={id}
                                        onClick={() => { setTab(id); reset(); }}
                                        className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-t-lg transition-all relative"
                                        style={{
                                            color: tab === id ? "var(--accent)" : "var(--text-muted)",
                                            background: tab === id ? "var(--accent-subtle)" : "transparent",
                                        }}
                                    >
                                        {icon}
                                        {label}
                                        {tab === id && (
                                            <motion.div
                                                layoutId="tab-indicator"
                                                className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full"
                                                style={{ background: "var(--accent)" }}
                                            />
                                        )}
                                    </button>
                                ))}
                            </div>

                            {/* Body */}
                            <div className="flex-1 overflow-y-auto px-6 py-5">
                                <AnimatePresence mode="wait">
                                    <motion.div
                                        key={tab}
                                        initial={{ opacity: 0, x: 8 }}
                                        animate={{ opacity: 1, x: 0 }}
                                        exit={{ opacity: 0, x: -8 }}
                                        transition={{ duration: 0.18 }}
                                        className="flex flex-col gap-4"
                                    >
                                        {tab === "sheets" && (
                                            <>
                                                <InputField
                                                    label="Google Sheets URL"
                                                    value={sheetsUrl}
                                                    onChange={setSheetsUrl}
                                                    placeholder="https://docs.google.com/spreadsheets/d/…"
                                                    hint='Paste the URL from your browser. The sheet must be shared as "Anyone with the link can view".'
                                                />
                                                <div
                                                    className="rounded-xl p-3 text-xs"
                                                    style={{
                                                        background: "var(--accent-subtle)",
                                                        border: "1px solid var(--accent-glow)",
                                                        color: "var(--text-secondary)",
                                                    }}
                                                >
                                                    <strong style={{ color: "var(--accent)" }}>How to share:</strong>{" "}
                                                    In Google Sheets click <em>Share → Change to anyone with the link → Viewer</em>, then copy the browser URL.
                                                    <br /><br />
                                                    <strong style={{ color: "var(--accent)" }}>Still not working?</strong>{" "}
                                                    Try <em>File → Share → Publish to web → CSV → Publish</em> and paste that URL instead.
                                                </div>
                                            </>
                                        )}

                                        {tab === "airtable" && (
                                            <>
                                                <InputField
                                                    label="Personal Access Token"
                                                    value={airtableToken}
                                                    onChange={setAirtableToken}
                                                    type="password"
                                                    placeholder="patXXXXXXXXXXXXXX"
                                                    hint="Create one at airtable.com → Account → Developer Hub → Personal access tokens."
                                                />
                                                <InputField
                                                    label="Base ID"
                                                    value={airtableBaseId}
                                                    onChange={setAirtableBaseId}
                                                    placeholder="appXXXXXXXXXXXXXX"
                                                    hint="Found in your base URL: airtable.com/appXXXX/…"
                                                />
                                                <InputField
                                                    label="Table Name"
                                                    value={airtableTable}
                                                    onChange={setAirtableTable}
                                                    placeholder="e.g. Sales, Customers, Inventory"
                                                />
                                            </>
                                        )}

                                        {tab === "sql" && (
                                            <>
                                                <InputField
                                                    label="Connection String"
                                                    value={sqlConn}
                                                    onChange={setSqlConn}
                                                    type="password"
                                                    placeholder="postgresql://user:pass@host:5432/database"
                                                    hint="Only PostgreSQL is supported. The connection is made server-side — credentials are never stored."
                                                />
                                                <TextareaField
                                                    label="SQL Query (SELECT only)"
                                                    value={sqlQuery}
                                                    onChange={setSqlQuery}
                                                    placeholder="SELECT * FROM your_table LIMIT 500;"
                                                    rows={4}
                                                    hint="Only SELECT and WITH queries are allowed for safety."
                                                />
                                            </>
                                        )}
                                    </motion.div>
                                </AnimatePresence>

                                {/* Error */}
                                {error && (
                                    <motion.div
                                        initial={{ opacity: 0, y: -4 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        className="mt-4 flex items-start gap-2 rounded-xl p-3 text-xs"
                                        style={{
                                            background: "rgba(181,51,51,0.08)",
                                            border: "1px solid rgba(181,51,51,0.2)",
                                            color: "var(--error)",
                                        }}
                                    >
                                        <AlertCircle size={13} className="mt-0.5 shrink-0" />
                                        <span>{error}</span>
                                    </motion.div>
                                )}

                                {/* Success */}
                                {success && (
                                    <motion.div
                                        initial={{ opacity: 0, y: -4 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        className="mt-4 flex items-center gap-2 rounded-xl p-3 text-xs"
                                        style={{
                                            background: "rgba(61,122,58,0.1)",
                                            border: "1px solid rgba(61,122,58,0.25)",
                                            color: "var(--success)",
                                        }}
                                    >
                                        <CheckCircle2 size={13} className="shrink-0" />
                                        <span>{success}</span>
                                    </motion.div>
                                )}
                            </div>

                            {/* Footer */}
                            <div
                                className="flex items-center justify-end gap-2 px-6 py-4 shrink-0"
                                style={{ borderTop: "1px solid var(--border-secondary)" }}
                            >
                                <button
                                    onClick={onClose}
                                    className="px-4 py-2 rounded-xl text-sm font-medium transition-colors"
                                    style={{
                                        background: "var(--bg-surface)",
                                        color: "var(--text-secondary)",
                                        border: "1px solid var(--border-secondary)",
                                    }}
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleConnect}
                                    disabled={!canConnect || loading}
                                    className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all disabled:opacity-50"
                                    style={{ background: "var(--accent)", color: "#fff" }}
                                >
                                    {loading ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
                                    {loading ? "Connecting…" : "Connect"}
                                </button>
                            </div>
                        </div>
                    </motion.div>
                </>
            )}
        </AnimatePresence>
    );
}
