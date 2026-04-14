"use client";

import { useState, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { UploadCloud, FileSpreadsheet, X, CheckCircle, AlertCircle } from "lucide-react";

const MAX_FILE_SIZE_MB = 50;
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;
const ACCEPTED_TYPES = [".csv", ".json", ".xlsx", ".xls"];

interface UploadZoneProps {
    onFileAccept?: (file: File) => void;
    onSampleData?: (type: "sales" | "stocks" | "weather") => void;
}

export function UploadZone({ onFileAccept, onSampleData }: UploadZoneProps) {
    const [isDragging, setIsDragging] = useState(false);
    const [file, setFile] = useState<File | null>(null);
    const [sizeError, setSizeError] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    // Validates file size before accepting — previously the 50 MB limit was
    // mentioned in the UI but never enforced.
    const acceptFile = (candidate: File) => {
        setSizeError(null);
        if (candidate.size > MAX_FILE_SIZE_BYTES) {
            setSizeError(
                `File is ${(candidate.size / 1024 / 1024).toFixed(1)} MB — max is ${MAX_FILE_SIZE_MB} MB.`
            );
            return;
        }
        setFile(candidate);
        onFileAccept?.(candidate);
    };

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(true);
    };

    const handleDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            acceptFile(e.dataTransfer.files[0]);
        }
    };

    return (
        <div className="w-full mb-2">
            <AnimatePresence mode="wait">
                {!file ? (
                    <motion.div
                        key="dropzone"
                        initial={{ opacity: 0, scale: 0.96 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.96 }}
                        className="relative group"
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                    >
                        {/* Clickable drop area — uses a visible div with a hidden input overlay
                            for native drag-and-drop while keeping keyboard/click accessibility */}
                        <div
                            className="flex flex-col items-center justify-center p-8 rounded-xl cursor-pointer transition-all duration-300 relative overflow-hidden"
                            style={{
                                background: isDragging ? "var(--accent-subtle)" : "var(--bg-tertiary)",
                                border: `2px dashed ${
                                    sizeError
                                        ? "var(--error)"
                                        : isDragging
                                        ? "var(--accent)"
                                        : "var(--border-secondary)"
                                }`,
                            }}
                            onClick={() => inputRef.current?.click()}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    inputRef.current?.click();
                                }
                            }}
                            role="button"
                            tabIndex={0}
                            aria-label="Upload a file. Accepts CSV, JSON, and Excel files up to 50 MB"
                        >
                            {/* Pulse background glow */}
                            <motion.div
                                animate={{ scale: [1, 1.05, 1], opacity: [0.3, 0.5, 0.3] }}
                                transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
                                className="absolute inset-0 pointer-events-none"
                                style={{
                                    background: "radial-gradient(circle, var(--accent-subtle) 0%, transparent 70%)",
                                }}
                                aria-hidden="true"
                            />

                            <div
                                className="p-3 rounded-xl mb-4 relative z-10"
                                style={{
                                    background: isDragging ? "var(--accent-subtle)" : "var(--bg-surface)",
                                    boxShadow: isDragging ? "0 0 20px var(--accent-subtle)" : "none",
                                }}
                                aria-hidden="true"
                            >
                                <UploadCloud
                                    size={24}
                                    style={{
                                        color: isDragging ? "var(--accent)" : "var(--text-tertiary)",
                                    }}
                                />
                            </div>
                            <p
                                className="text-sm font-semibold mb-1 relative z-10"
                                style={{ color: "var(--text-primary)" }}
                            >
                                {isDragging ? "Release to upload" : "Drop your dataset here"}
                            </p>
                            <p className="text-xs relative z-10" style={{ color: "var(--text-tertiary)" }}>
                                CSV, JSON, Excel — up to {MAX_FILE_SIZE_MB} MB
                            </p>

                            <div className="flex gap-2 mt-4 relative z-10">
                                {ACCEPTED_TYPES.map((type) => (
                                    <span
                                        key={type}
                                        className="text-[10px] font-bold px-2.5 py-1 rounded-md"
                                        style={{
                                            background: "var(--bg-surface)",
                                            color: "var(--text-muted)",
                                            border: "1px solid var(--border-primary)",
                                        }}
                                    >
                                        {type}
                                    </span>
                                ))}
                            </div>
                        </div>

                        {/* Hidden file input — triggered programmatically via ref */}
                        <input
                            ref={inputRef}
                            type="file"
                            className="hidden"
                            accept={ACCEPTED_TYPES.join(",")}
                            aria-hidden="true"
                            onChange={(e) => {
                                if (e.target.files && e.target.files.length > 0) {
                                    acceptFile(e.target.files[0]);
                                    e.target.value = "";
                                }
                            }}
                        />

                        {/* File size error — previously unchecked */}
                        <AnimatePresence>
                            {sizeError && (
                                <motion.div
                                    initial={{ opacity: 0, y: -4 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0 }}
                                    className="mt-2 flex items-center gap-2 px-3 py-2 rounded-lg text-xs"
                                    style={{
                                        background: "rgba(239,68,68,0.1)",
                                        color: "var(--error)",
                                        border: "1px solid rgba(239,68,68,0.2)",
                                    }}
                                    role="alert"
                                >
                                    <AlertCircle size={13} aria-hidden="true" />
                                    {sizeError}
                                </motion.div>
                            )}
                        </AnimatePresence>

                        {/* Sample Data Shortcuts */}
                        <div className="mt-4 flex flex-col items-center gap-2">
                            <p
                                className="text-[10px] uppercase tracking-wider font-bold"
                                style={{ color: "var(--text-muted)" }}
                            >
                                or try with sample data
                            </p>
                            <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="Sample datasets">
                                {(
                                    [
                                        { id: "sales", label: "Sales Data", icon: "💰" },
                                        { id: "stocks", label: "Market Trends", icon: "📈" },
                                        { id: "weather", label: "Climate Info", icon: "⛅" },
                                    ] as const
                                ).map((item) => (
                                    <button
                                        key={item.id}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onSampleData?.(item.id);
                                        }}
                                        className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all hover:scale-105 active:scale-95"
                                        style={{
                                            background: "var(--bg-tertiary)",
                                            border: "1px solid var(--border-primary)",
                                            color: "var(--text-secondary)",
                                        }}
                                        aria-label={`Load ${item.label} sample dataset`}
                                    >
                                        <span aria-hidden="true">{item.icon}</span>
                                        <span>{item.label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    </motion.div>
                ) : (
                    <motion.div
                        key="file-preview"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        className="flex items-center justify-between p-4 rounded-xl"
                        style={{
                            background: "var(--bg-tertiary)",
                            border: "1px solid var(--border-primary)",
                            boxShadow: "0 4px 20px rgba(0,0,0,0.2)",
                        }}
                        role="status"
                        aria-label={`${file.name} uploaded — ${(file.size / 1024 / 1024).toFixed(2)} MB`}
                    >
                        <div className="flex items-center gap-3">
                            <div
                                className="p-2.5 rounded-xl animate-pulse-glow"
                                style={{ background: "var(--accent-subtle)" }}
                                aria-hidden="true"
                            >
                                <FileSpreadsheet size={18} style={{ color: "var(--accent)" }} />
                            </div>
                            <div className="flex flex-col">
                                <span
                                    className="text-sm font-bold truncate max-w-[180px]"
                                    style={{ color: "var(--text-primary)" }}
                                >
                                    {file.name}
                                </span>
                                <div className="flex items-center gap-1.5">
                                    <CheckCircle size={10} style={{ color: "var(--success)" }} aria-hidden="true" />
                                    <span
                                        className="text-[11px] font-medium"
                                        style={{ color: "var(--text-tertiary)" }}
                                    >
                                        {(file.size / 1024 / 1024).toFixed(2)} MB · Ready for analysis
                                    </span>
                                </div>
                            </div>
                        </div>
                        <button
                            onClick={() => {
                                setFile(null);
                                setSizeError(null);
                            }}
                            className="p-2 rounded-lg transition-colors bg-white/5 hover:bg-white/10"
                            style={{ color: "var(--text-tertiary)" }}
                            aria-label={`Remove file: ${file.name}`}
                            onMouseEnter={(e) => (e.currentTarget.style.color = "var(--error)")}
                            onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-tertiary)")}
                        >
                            <X size={14} aria-hidden="true" />
                        </button>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
