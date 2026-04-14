"use client";

import { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Server, Cpu, Save, RotateCcw, CheckCircle } from "lucide-react";

interface SettingsProps {
    open: boolean;
    onClose: () => void;
}

const SETTINGS_KEY = "dataviz-settings";

interface AppSettings {
    ollamaUrl: string;
    ollamaModel: string;
}

const DEFAULTS: AppSettings = {
    ollamaUrl: "http://127.0.0.1:11434",
    ollamaModel: "qwen2.5-coder",
};

function loadSettings(): AppSettings {
    if (typeof window === "undefined") return DEFAULTS;
    try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : DEFAULTS;
    } catch {
        return DEFAULTS;
    }
}

const POPULAR_MODELS = [
    "qwen2.5-coder",
    "qwen3.5:9b",
    "llama3.2",
];

// Heading serif style used throughout the panel
const SERIF_STYLE: React.CSSProperties = {
    fontFamily: "var(--font-lora), Georgia, serif",
    fontWeight: 500,
};

export function SettingsPanel({ open, onClose }: SettingsProps) {
    const [settings, setSettings] = useState<AppSettings>(DEFAULTS);
    const [saved, setSaved] = useState(false);

    useEffect(() => {
        if (open) {
            setSettings(loadSettings());
            setSaved(false);
        }
    }, [open]);

    // Close on Escape key — previously missing, required clicking the X or backdrop
    const handleKeyDown = useCallback(
        (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        },
        [onClose]
    );

    useEffect(() => {
        if (!open) return;
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [open, handleKeyDown]);

    const handleSave = () => {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
    };

    const handleReset = () => {
        setSettings(DEFAULTS);
    };

    return (
        <AnimatePresence>
            {open && (
                <>
                    {/* Backdrop */}
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-40"
                        style={{ background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)" }}
                        onClick={onClose}
                        aria-hidden="true"
                    />

                    {/* Panel — role="dialog" and aria-modal make it a proper modal for AT */}
                    <motion.div
                        initial={{ opacity: 0, x: 40, scale: 0.97 }}
                        animate={{ opacity: 1, x: 0, scale: 1 }}
                        exit={{ opacity: 0, x: 40, scale: 0.97 }}
                        transition={{ type: "spring", damping: 25, stiffness: 300 }}
                        className="fixed top-6 right-6 bottom-6 z-50 w-[360px] rounded-2xl flex flex-col overflow-hidden"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Settings"
                        style={{
                            background: "var(--bg-secondary)",
                            border: "1px solid var(--border-primary)",
                            boxShadow: "0 24px 80px rgba(0,0,0,0.6)",
                        }}
                    >
                        {/* Header */}
                        <div
                            className="flex items-center justify-between px-6 py-4 border-b"
                            style={{ borderColor: "var(--border-primary)" }}
                        >
                            <h2 className="text-base" style={{ color: "var(--text-primary)", ...SERIF_STYLE }}>
                                Settings
                            </h2>
                            <button
                                onClick={onClose}
                                className="p-2 rounded-lg transition-colors"
                                style={{ color: "var(--text-tertiary)" }}
                                aria-label="Close settings"
                                onMouseEnter={(e) => (e.currentTarget.style.color = "var(--text-primary)")}
                                onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-tertiary)")}
                            >
                                <X size={18} aria-hidden="true" />
                            </button>
                        </div>

                        {/* Content */}
                        <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-6">
                            {/* Ollama Connection */}
                            <section aria-labelledby="ollama-heading">
                                <div className="flex items-center gap-2 mb-4">
                                    <div
                                        className="p-2 rounded-lg"
                                        style={{ background: "var(--accent-subtle)" }}
                                        aria-hidden="true"
                                    >
                                        <Server size={15} style={{ color: "var(--accent)" }} />
                                    </div>
                                    <h3
                                        id="ollama-heading"
                                        className="text-sm"
                                        style={{ color: "var(--text-primary)", ...SERIF_STYLE }}
                                    >
                                        Ollama Connection
                                    </h3>
                                </div>

                                <div className="flex flex-col gap-4">
                                    <div>
                                        <label
                                            htmlFor="ollama-url"
                                            className="block text-xs font-semibold mb-1.5"
                                            style={{ color: "var(--text-secondary)" }}
                                        >
                                            Server URL
                                        </label>
                                        <input
                                            id="ollama-url"
                                            type="url"
                                            value={settings.ollamaUrl}
                                            onChange={(e) =>
                                                setSettings((s) => ({ ...s, ollamaUrl: e.target.value }))
                                            }
                                            className="w-full px-3 py-2.5 rounded-lg text-sm outline-none transition-all"
                                            style={{
                                                background: "var(--bg-tertiary)",
                                                color: "var(--text-primary)",
                                                border: "1px solid var(--border-primary)",
                                            }}
                                            onFocus={(e) => (e.currentTarget.style.borderColor = "var(--accent)")}
                                            onBlur={(e) => (e.currentTarget.style.borderColor = "var(--border-primary)")}
                                            placeholder="http://127.0.0.1:11434"
                                        />
                                        <p className="text-[10px] mt-1.5" style={{ color: "var(--text-muted)" }}>
                                            Default: http://127.0.0.1:11434
                                        </p>
                                    </div>

                                    <div>
                                        <label
                                            htmlFor="ollama-model"
                                            className="block text-xs font-semibold mb-1.5"
                                            style={{ color: "var(--text-secondary)" }}
                                        >
                                            Model
                                        </label>
                                        <input
                                            id="ollama-model"
                                            type="text"
                                            value={settings.ollamaModel}
                                            onChange={(e) =>
                                                setSettings((s) => ({ ...s, ollamaModel: e.target.value }))
                                            }
                                            className="w-full px-3 py-2.5 rounded-lg text-sm outline-none transition-all mb-2"
                                            style={{
                                                background: "var(--bg-tertiary)",
                                                color: "var(--text-primary)",
                                                border: "1px solid var(--border-primary)",
                                            }}
                                            onFocus={(e) => (e.currentTarget.style.borderColor = "var(--accent)")}
                                            onBlur={(e) => (e.currentTarget.style.borderColor = "var(--border-primary)")}
                                            placeholder="qwen2.5-coder"
                                        />
                                        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Popular models">
                                            {POPULAR_MODELS.map((m) => (
                                                <button
                                                    key={m}
                                                    onClick={() => setSettings((s) => ({ ...s, ollamaModel: m }))}
                                                    className="text-[10px] font-mono px-2 py-1 rounded-md transition-colors"
                                                    aria-pressed={settings.ollamaModel === m}
                                                    style={{
                                                        background:
                                                            settings.ollamaModel === m
                                                                ? "var(--accent)"
                                                                : "var(--bg-surface)",
                                                        color:
                                                            settings.ollamaModel === m
                                                                ? "#faf9f5"
                                                                : "var(--text-secondary)",
                                                        border: settings.ollamaModel === m
                                                            ? "1px solid var(--accent)"
                                                            : "1px solid var(--border-secondary)",
                                                    }}
                                                >
                                                    {m}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </section>

                            {/* Setup Guide */}
                            <section aria-labelledby="setup-heading">
                                <div className="flex items-center gap-2 mb-4">
                                    <div
                                        className="p-2 rounded-lg"
                                        style={{ background: "var(--bg-surface)" }}
                                        aria-hidden="true"
                                    >
                                        <Cpu size={15} style={{ color: "var(--text-secondary)" }} />
                                    </div>
                                    <h3
                                        id="setup-heading"
                                        className="text-sm"
                                        style={{ color: "var(--text-primary)", ...SERIF_STYLE }}
                                    >
                                        Setup Guide
                                    </h3>
                                </div>
                                <div
                                    className="rounded-xl p-4 text-xs space-y-2"
                                    style={{
                                        background: "var(--bg-tertiary)",
                                        border: "1px solid var(--border-primary)",
                                        color: "var(--text-tertiary)",
                                    }}
                                >
                                    <p>1. Install Ollama from <span style={{ color: "var(--accent-hover)" }}>ollama.com</span></p>
                                    <p>2. Start the server: <code className="font-mono" style={{ color: "var(--text-secondary)" }}>ollama serve</code></p>
                                    <p>3. Pull a model: <code className="font-mono" style={{ color: "var(--text-secondary)" }}>ollama pull qwen2.5-coder</code></p>
                                    <p>4. Save settings and start chatting!</p>
                                </div>
                            </section>
                        </div>

                        {/* Footer */}
                        <div
                            className="p-4 border-t flex gap-2"
                            style={{ borderColor: "var(--border-primary)" }}
                        >
                            <button
                                onClick={handleReset}
                                className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors"
                                style={{
                                    background: "var(--bg-tertiary)",
                                    color: "var(--text-tertiary)",
                                    border: "1px solid var(--border-primary)",
                                }}
                                aria-label="Reset settings to defaults"
                                onMouseEnter={(e) => (e.currentTarget.style.color = "var(--text-primary)")}
                                onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-tertiary)")}
                            >
                                <RotateCcw size={14} aria-hidden="true" />
                                Reset
                            </button>
                            <button
                                onClick={handleSave}
                                className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all"
                                style={{
                                    background: saved ? "var(--success)" : "var(--accent)",
                                    color: "#fff",
                                }}
                                aria-live="polite"
                                aria-label={saved ? "Settings saved" : "Save settings"}
                            >
                                {saved ? (
                                    <CheckCircle size={14} aria-hidden="true" />
                                ) : (
                                    <Save size={14} aria-hidden="true" />
                                )}
                                {saved ? "Saved!" : "Save Settings"}
                            </button>
                        </div>
                    </motion.div>
                </>
            )}
        </AnimatePresence>
    );
}
