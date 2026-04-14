"use client";

import { useState, useRef, useEffect } from "react";
import dynamic from "next/dynamic";
import { motion, AnimatePresence } from "framer-motion";
import {
    Trash2,
    Maximize2,
    X,
    Download,
    BarChart3,
    TrendingUp,
    PieChart,
    ScatterChart,
    AreaChart,
} from "lucide-react";
import type { ChartConfig } from "../page";

const Plot = dynamic(() => import("react-plotly.js"), { ssr: false });

interface VisualizationDashboardProps {
    charts: ChartConfig[];
    // Now accepts a stable chart ID instead of a mutable array index
    onDeleteChart: (id: string) => void;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getChartTypeIcon(config: ChartConfig) {
    const type = config.data?.[0]?.type || "bar";
    switch (type) {
        case "scatter": return <ScatterChart size={14} aria-hidden="true" />;
        case "pie":     return <PieChart size={14} aria-hidden="true" />;
        case "line":    return <TrendingUp size={14} aria-hidden="true" />;
        case "area":    return <AreaChart size={14} aria-hidden="true" />;
        default:        return <BarChart3 size={14} aria-hidden="true" />;
    }
}

function getChartTypeName(config: ChartConfig) {
    const type = config.data?.[0]?.type || "bar";
    return type.charAt(0).toUpperCase() + type.slice(1) + " Chart";
}

// Resolves a Plotly title that can be either a plain string or an object
// like { text: "My title" }. Previously rendered as "[object Object]" for
// the latter case.
function resolveTitle(value: unknown): string {
    if (!value) return "";
    if (typeof value === "string") return value;
    if (typeof value === "object" && value !== null && "text" in value) {
        return String((value as { text: unknown }).text);
    }
    return "";
}

// Base Plotly layout applied to every chart instance (card + fullscreen).
// Colors use the warm parchment palette — Olive Gray text, Border Warm grid lines.
const BASE_LAYOUT = {
    paper_bgcolor: "transparent",
    plot_bgcolor: "transparent",
    font: { color: "#5e5d59", family: "system-ui" }, // Olive Gray
    xaxis: { gridcolor: "#e8e6dc", linecolor: "#e8e6dc", zerolinecolor: "#e8e6dc" }, // Border Warm
    yaxis: { gridcolor: "#e8e6dc", linecolor: "#e8e6dc", zerolinecolor: "#e8e6dc" },
};

// ─── Component ────────────────────────────────────────────────────────────────

export function VisualizationDashboard({ charts, onDeleteChart }: VisualizationDashboardProps) {
    const [fullscreenId, setFullscreenId] = useState<string | null>(null);
    // Map from stable chart ID → containing div so download always targets
    // the right element regardless of deletions (previously keyed by index).
    const plotRefs = useRef<Map<string, HTMLDivElement>>(new Map());

    const fullscreenChart = fullscreenId ? charts.find((c) => c.id === fullscreenId) ?? null : null;

    const handleDownload = async (id: string) => {
        const plotDiv = plotRefs.current.get(id);
        if (!plotDiv) return;
        try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const Plotly = (await import("plotly.js-dist-min")) as any;
            const plotEl = plotDiv.querySelector(".js-plotly-plot") as HTMLDivElement;
            if (!plotEl) return;
            const url: string = await Plotly.toImage(plotEl, {
                format: "png",
                width: 1200,
                height: 700,
                scale: 2,
            });
            const a = document.createElement("a");
            a.href = url;
            a.download = `chart-${id}.png`;
            a.click();
        } catch (e) {
            console.error("Download failed:", e);
        }
    };

    // Close fullscreen on Escape
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if (e.key === "Escape") setFullscreenId(null);
        };
        window.addEventListener("keydown", handler);
        return () => window.removeEventListener("keydown", handler);
    }, []);

    return (
        <div
            className="flex-1 overflow-y-auto p-8 relative"
            style={{ background: "var(--bg-primary)" }}
        >
            {/* Header */}
            <header className="mb-8">
                <h1
                    className="text-2xl tracking-tight mb-1"
                    style={{
                        color: "var(--text-primary)",
                        fontFamily: "var(--font-lora), Georgia, serif",
                        fontWeight: 500,
                    }}
                >
                    Dashboard
                </h1>
                <p className="text-sm font-medium" style={{ color: "var(--text-tertiary)" }}>
                    {charts.length === 0
                        ? "Charts will appear here once generated."
                        : `${charts.length} visualization${charts.length !== 1 ? "s" : ""} generated`}
                </p>
            </header>

            {charts.length === 0 ? (
                // Empty state — replaced h-[60%] (ineffective in flex/scroll containers)
                // with padding-based vertical centering
                <div
                    role="status"
                    className="flex flex-col items-center justify-center rounded-2xl py-24 mx-4"
                    style={{
                        border: "2px dashed var(--border-primary)",
                        background: "var(--bg-secondary)",
                    }}
                >
                    <div
                        className="w-16 h-16 rounded-2xl flex items-center justify-center mb-5"
                        style={{ background: "var(--accent-subtle)" }}
                        aria-hidden="true"
                    >
                        <BarChart3 size={28} style={{ color: "var(--accent)" }} />
                    </div>
                    <p className="text-base font-semibold mb-2" style={{ color: "var(--text-secondary)" }}>
                        No visualizations yet
                    </p>
                    <p className="text-sm max-w-sm text-center" style={{ color: "var(--text-muted)" }}>
                        Upload a dataset and ask the AI to generate charts. They&apos;ll appear here in a beautiful grid layout.
                    </p>
                </div>
            ) : (
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 pb-20">
                    <AnimatePresence>
                        {charts.map((config) => {
                            // Resolved display title — handles both string and {text:…} shapes
                            const displayTitle =
                                config.title ||
                                resolveTitle(config.layout?.title) ||
                                "Visualization";

                            return (
                                <motion.div
                                    // Use stable chart.id as key so re-ordering/deleting
                                    // doesn't cause all remaining cards to re-animate.
                                    key={config.id}
                                    initial={{ opacity: 0, scale: 0.95, y: 16 }}
                                    animate={{ opacity: 1, scale: 1, y: 0 }}
                                    exit={{ opacity: 0, scale: 0.95 }}
                                    transition={{ duration: 0.3 }}
                                    ref={(el) => {
                                        if (el) plotRefs.current.set(config.id, el);
                                        else plotRefs.current.delete(config.id);
                                    }}
                                    className="rounded-2xl p-5 flex flex-col group"
                                    style={{
                                        background: "var(--bg-secondary)",
                                        border: "1px solid var(--border-primary)",
                                    }}
                                >
                                    {/* Chart Header */}
                                    <div className="flex items-center justify-between mb-4">
                                        <div className="flex items-center gap-2.5">
                                            <div
                                                className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold"
                                                style={{
                                                    background: "var(--accent-subtle)",
                                                    color: "var(--accent-hover)",
                                                }}
                                            >
                                                {getChartTypeIcon(config)}
                                                <span>{getChartTypeName(config)}</span>
                                            </div>
                                            <h2
                                                className="text-sm font-semibold truncate max-w-[200px]"
                                                style={{ color: "var(--text-primary)" }}
                                                title={displayTitle}
                                            >
                                                {displayTitle}
                                            </h2>
                                        </div>
                                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                            <button
                                                onClick={() => setFullscreenId(config.id)}
                                                className="p-1.5 rounded-md transition-colors hover:bg-[var(--bg-hover)]"
                                                style={{ color: "var(--text-tertiary)" }}
                                                aria-label={`View ${displayTitle} fullscreen`}
                                                title="Fullscreen"
                                            >
                                                <Maximize2 size={14} aria-hidden="true" />
                                            </button>
                                            <button
                                                onClick={() => handleDownload(config.id)}
                                                className="p-1.5 rounded-md transition-colors hover:bg-[var(--bg-hover)]"
                                                style={{ color: "var(--text-tertiary)" }}
                                                aria-label={`Download ${displayTitle} as PNG`}
                                                title="Download PNG"
                                            >
                                                <Download size={14} aria-hidden="true" />
                                            </button>
                                            <button
                                                onClick={() => onDeleteChart(config.id)}
                                                className="p-1.5 rounded-md transition-colors hover:bg-[var(--bg-hover)]"
                                                style={{ color: "var(--text-tertiary)" }}
                                                aria-label={`Delete ${displayTitle}`}
                                                title="Delete"
                                            >
                                                <Trash2 size={14} aria-hidden="true" />
                                            </button>
                                        </div>
                                    </div>

                                    {/* Chart */}
                                    <div className="h-[320px] w-full flex items-center justify-center rounded-xl overflow-hidden">
                                        {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                                        <Plot
                                            data={config.data as any}
                                            layout={{
                                                autosize: true,
                                                margin: { t: 10, r: 20, l: 45, b: 40 },
                                                ...BASE_LAYOUT,
                                                font: { ...BASE_LAYOUT.font, size: 11 },
                                                ...config.layout,
                                                // Always suppress the inline title; it is shown in the card header
                                                title: undefined,
                                            }}
                                            config={{ responsive: true, displayModeBar: false }}
                                            style={{ width: "100%", height: "100%" }}
                                        />
                                    </div>
                                </motion.div>
                            );
                        })}
                    </AnimatePresence>
                </div>
            )}

            {/* Fullscreen Modal */}
            <AnimatePresence>
                {fullscreenChart && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-50 flex items-center justify-center p-8"
                        style={{ background: "rgba(0,0,0,0.85)", backdropFilter: "blur(8px)" }}
                        onClick={() => setFullscreenId(null)}
                        role="dialog"
                        aria-modal="true"
                        aria-label={`Fullscreen: ${
                            fullscreenChart.title ||
                            resolveTitle(fullscreenChart.layout?.title) ||
                            "Visualization"
                        }`}
                    >
                        <motion.div
                            initial={{ scale: 0.9, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.9, opacity: 0 }}
                            className="w-full max-w-5xl h-[80vh] rounded-2xl p-6 relative"
                            style={{
                                background: "var(--bg-secondary)",
                                border: "1px solid var(--border-primary)",
                            }}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center justify-between mb-4">
                                <h2 className="text-lg font-bold" style={{ color: "var(--text-primary)" }}>
                                    {fullscreenChart.title ||
                                        resolveTitle(fullscreenChart.layout?.title) ||
                                        "Visualization"}
                                </h2>
                                <button
                                    onClick={() => setFullscreenId(null)}
                                    className="p-2 rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
                                    style={{ color: "var(--text-tertiary)" }}
                                    aria-label="Close fullscreen"
                                >
                                    <X size={20} aria-hidden="true" />
                                </button>
                            </div>
                            <div className="h-[calc(100%-60px)] w-full">
                                {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                                <Plot
                                    data={fullscreenChart.data as any}
                                    layout={{
                                        autosize: true,
                                        margin: { t: 20, r: 30, l: 60, b: 50 },
                                        ...BASE_LAYOUT,
                                        font: { ...BASE_LAYOUT.font, size: 12 },
                                        ...fullscreenChart.layout,
                                        title: undefined,
                                    }}
                                    config={{ responsive: true, displayModeBar: true }}
                                    style={{ width: "100%", height: "100%" }}
                                />
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
