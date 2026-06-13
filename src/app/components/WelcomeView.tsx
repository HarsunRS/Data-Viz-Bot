"use client";

import { useState, useRef } from "react";
import { motion } from "framer-motion";
import { UploadCloud, BarChart3, TrendingUp, Cloud, Link2 } from "lucide-react";

interface WelcomeViewProps {
    onFileAccept: (file: File) => void;
    onSampleData: (type: "sales" | "stocks" | "weather") => void;
    onConnectorOpen: () => void;
}

const SAMPLES = [
    {
        id: "sales" as const,
        label: "Sales Data",
        sub: "Monthly revenue & orders",
        Icon: BarChart3,
        color: "#c96442",             // Terracotta Brand
        bg: "rgba(201, 100, 66, 0.10)",
    },
    {
        id: "stocks" as const,
        label: "Market Trends",
        sub: "Tech stock prices",
        Icon: TrendingUp,
        color: "#87867f",             // Stone Gray — warm neutral
        bg: "rgba(135, 134, 127, 0.10)",
    },
    {
        id: "weather" as const,
        label: "Climate Info",
        sub: "City temperature & rain",
        Icon: Cloud,
        color: "#5a7a3a",             // Muted olive green (Claude illustration palette)
        bg: "rgba(90, 122, 58, 0.10)",
    },
];

const MAX_FILE_SIZE_MB = 50;

export function WelcomeView({ onFileAccept, onSampleData, onConnectorOpen }: WelcomeViewProps) {
    const [isDragging, setIsDragging] = useState(false);
    const [sizeError, setSizeError] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const acceptFile = (file: File) => {
        setSizeError(null);
        if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
            setSizeError(`File is ${(file.size / 1024 / 1024).toFixed(1)} MB — max is ${MAX_FILE_SIZE_MB} MB.`);
            return;
        }
        onFileAccept(file);
    };

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(true);
    };

    // Only clear drag state when the pointer leaves the root element, not a child
    const handleDragLeave = (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setIsDragging(false);
        }
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files[0];
        if (file) acceptFile(file);
    };

    return (
        <motion.div
            className="h-full w-full flex flex-col items-center justify-center relative overflow-hidden select-none"
            style={{ background: "var(--bg-primary)" }}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 0.97, y: -16 }}
            transition={{ duration: 0.35, ease: "easeInOut" }}
        >
            {/* ── Ambient background blobs ── */}
            <div className="absolute inset-0 pointer-events-none overflow-hidden">
                <motion.div
                    animate={{ x: [0, 40, 0], y: [0, -30, 0] }}
                    transition={{ duration: 9, repeat: Infinity, ease: "easeInOut" }}
                    className="absolute -top-20 left-1/3 w-[480px] h-[480px] rounded-full"
                    style={{
                        background: "radial-gradient(circle, rgba(201,100,66,0.12) 0%, transparent 70%)",
                    }}
                />
                <motion.div
                    animate={{ x: [0, -30, 0], y: [0, 40, 0] }}
                    transition={{ duration: 11, repeat: Infinity, ease: "easeInOut", delay: 3 }}
                    className="absolute bottom-0 right-1/3 w-[400px] h-[400px] rounded-full"
                    style={{
                        background: "radial-gradient(circle, rgba(135,134,127,0.09) 0%, transparent 70%)",
                    }}
                />
            </div>

            {/* ── Drop overlay when dragging a file over the whole pane ── */}
            {isDragging && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="absolute inset-4 rounded-3xl pointer-events-none z-20 flex items-center justify-center"
                    style={{
                        border: "2px dashed var(--accent)",
                        background: "rgba(124,58,237,0.07)",
                    }}
                >
                    <div className="flex flex-col items-center gap-3">
                        <motion.div
                            animate={{ y: [-4, 4, -4] }}
                            transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
                        >
                            <UploadCloud size={40} style={{ color: "var(--accent)" }} />
                        </motion.div>
                        <p className="text-lg font-bold" style={{ color: "var(--accent)" }}>
                            Release to upload
                        </p>
                    </div>
                </motion.div>
            )}

            {/* ── Main content ── */}
            <motion.div
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: isDragging ? 0.3 : 1, y: 0 }}
                transition={{ duration: 0.5, ease: "easeOut" }}
                className="relative z-10 flex flex-col items-center w-full max-w-xl px-6"
            >
                {/* Headline */}
                <div className="mb-8 text-center">
                    <h1
                        className="text-3xl tracking-tight mb-2"
                        style={{
                            color: "var(--text-primary)",
                            fontFamily: "var(--font-lora), Georgia, serif",
                            fontWeight: 500,
                        }}
                    >
                        Visualize your data
                    </h1>
                    <p className="text-sm" style={{ color: "var(--text-tertiary)" }}>
                        Drop a file to the pane or pick a sample dataset — chat with your data below
                    </p>
                </div>

                {/* Click-to-browse drop zone */}
                <motion.button
                    whileHover={{ scale: 1.015 }}
                    whileTap={{ scale: 0.99 }}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full rounded-2xl p-8 flex flex-col items-center gap-3 transition-colors mb-2"
                    style={{
                        background: "var(--bg-secondary)",
                        border: "2px dashed var(--border-secondary)",
                    }}
                    aria-label="Click to browse files, or drag and drop"
                >
                    <div
                        className="w-12 h-12 rounded-2xl flex items-center justify-center"
                        style={{ background: "var(--accent-subtle)" }}
                    >
                        <UploadCloud size={22} style={{ color: "var(--accent)" }} />
                    </div>
                    <div className="text-center">
                        <p className="text-sm font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                            Click to browse or drag a file anywhere
                        </p>
                        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                            CSV · JSON · Excel — up to 50 MB
                        </p>
                    </div>
                    <div className="flex gap-2 mt-1">
                        {[".csv", ".json", ".xlsx"].map((t) => (
                            <span
                                key={t}
                                className="text-[10px] font-bold px-2 py-0.5 rounded-md"
                                style={{
                                    background: "var(--bg-surface)",
                                    color: "var(--text-muted)",
                                    border: "1px solid var(--border-primary)",
                                }}
                            >
                                {t}
                            </span>
                        ))}
                    </div>
                </motion.button>

                <input
                    ref={fileInputRef}
                    type="file"
                    className="hidden"
                    accept=".csv,.json,.xlsx,.xls"
                    onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) { acceptFile(f); e.target.value = ""; }
                    }}
                />

                {/* Size error */}
                {sizeError && (
                    <motion.p
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="text-xs mt-1 mb-2"
                        style={{ color: "var(--error)" }}
                        role="alert"
                    >
                        {sizeError}
                    </motion.p>
                )}

                {/* Sample dataset cards */}
                <p
                    className="text-[10px] font-bold uppercase tracking-widest mt-5 mb-3"
                    style={{ color: "var(--text-muted)" }}
                >
                    or try with sample data
                </p>

                <div className="grid grid-cols-3 gap-3 w-full">
                    {SAMPLES.map(({ id, label, sub, Icon, color, bg }, i) => (
                        <motion.button
                            key={id}
                            initial={{ opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.1 + i * 0.07, duration: 0.35 }}
                            whileHover={{ scale: 1.04, y: -3 }}
                            whileTap={{ scale: 0.97 }}
                            onClick={() => onSampleData(id)}
                            className="flex flex-col items-center p-4 rounded-2xl text-center transition-colors"
                            style={{
                                background: "var(--bg-secondary)",
                                border: "1px solid var(--border-primary)",
                            }}
                        >
                            <div
                                className="w-10 h-10 rounded-xl flex items-center justify-center mb-2.5"
                                style={{ background: bg }}
                            >
                                <Icon size={18} style={{ color }} />
                            </div>
                            <span className="text-xs font-semibold block mb-0.5" style={{ color: "var(--text-primary)" }}>
                                {label}
                            </span>
                            <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                                {sub}
                            </span>
                        </motion.button>
                    ))}
                </div>

                {/* Connect Live Source */}
                <div className="w-full mt-4 flex items-center gap-3">
                    <div className="flex-1 h-px" style={{ background: "var(--border-secondary)" }} />
                    <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "var(--text-muted)" }}>
                        or
                    </span>
                    <div className="flex-1 h-px" style={{ background: "var(--border-secondary)" }} />
                </div>

                <motion.button
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.35, duration: 0.3 }}
                    whileHover={{ scale: 1.015 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={onConnectorOpen}
                    className="w-full flex items-center justify-center gap-2.5 px-5 py-3 rounded-2xl text-sm font-semibold transition-all mt-1"
                    style={{
                        background: "var(--bg-secondary)",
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
                        e.currentTarget.style.background = "var(--bg-secondary)";
                    }}
                >
                    <Link2 size={15} />
                    Connect Live Source
                    <span
                        className="text-[10px] font-bold px-2 py-0.5 rounded-full ml-1"
                        style={{ background: "var(--accent-subtle)", color: "var(--accent)" }}
                    >
                        Google Sheets · Airtable · PostgreSQL
                    </span>
                </motion.button>
            </motion.div>
        </motion.div>
    );
}
