"use client";

import { useState, useMemo } from "react";
import { motion } from "framer-motion";
import { ArrowUp, ArrowDown, ArrowUpDown, Table2, Hash, Type, Calendar } from "lucide-react";

interface DataTableProps {
    data: Record<string, unknown>[];
    columns: string[];
}

function getTypeIcon(value: unknown) {
    if (value === null || value === undefined) return <Hash size={12} aria-hidden="true" />;
    if (typeof value === "number") return <Hash size={12} aria-hidden="true" />;
    if (typeof value === "string") {
        if (!isNaN(Date.parse(value)) && value.length > 5)
            return <Calendar size={12} aria-hidden="true" />;
        if (!isNaN(Number(value)) && value.trim() !== "")
            return <Hash size={12} aria-hidden="true" />;
        return <Type size={12} aria-hidden="true" />;
    }
    return <Type size={12} aria-hidden="true" />;
}

export function DataTable({ data, columns }: DataTableProps) {
    const [sortCol, setSortCol] = useState<string | null>(null);
    const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
    const [page, setPage] = useState(0);
    const pageSize = 15;

    const sortedData = useMemo(() => {
        if (!sortCol) return data;
        return [...data].sort((a, b) => {
            const aVal = a[sortCol];
            const bVal = b[sortCol];
            if (aVal === bVal) return 0;
            if (aVal === null || aVal === undefined) return 1;
            if (bVal === null || bVal === undefined) return -1;

            const aNum = Number(aVal);
            const bNum = Number(bVal);
            if (!isNaN(aNum) && !isNaN(bNum)) {
                return sortDir === "asc" ? aNum - bNum : bNum - aNum;
            }

            const aStr = String(aVal);
            const bStr = String(bVal);
            return sortDir === "asc" ? aStr.localeCompare(bStr) : bStr.localeCompare(aStr);
        });
    }, [data, sortCol, sortDir]);

    const pagedData = sortedData.slice(page * pageSize, (page + 1) * pageSize);
    const totalPages = Math.ceil(data.length / pageSize);

    const handleSort = (col: string) => {
        if (sortCol === col) {
            setSortDir((d) => (d === "asc" ? "desc" : "asc"));
        } else {
            setSortCol(col);
            setSortDir("asc");
        }
        // Reset to first page when sort changes
        setPage(0);
    };

    return (
        <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-2xl overflow-hidden"
            style={{
                background: "var(--bg-secondary)",
                border: "1px solid var(--border-primary)",
            }}
        >
            {/* Header */}
            <div
                className="px-5 py-4 flex items-center justify-between border-b"
                style={{ borderColor: "var(--border-primary)" }}
            >
                <div className="flex items-center gap-2.5">
                    <div
                        className="p-2 rounded-lg"
                        style={{ background: "var(--accent-subtle)" }}
                        aria-hidden="true"
                    >
                        <Table2 size={16} style={{ color: "var(--accent)" }} />
                    </div>
                    <div>
                        <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                            Data Preview
                        </h3>
                        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                            {data.length.toLocaleString()} rows × {columns.length} columns
                        </p>
                    </div>
                </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
                <table className="w-full text-sm" aria-label="Dataset preview">
                    <thead>
                        <tr style={{ borderBottom: "1px solid var(--border-primary)" }}>
                            {columns.map((col) => {
                                const isActive = sortCol === col;
                                // aria-sort communicates sort direction to screen readers
                                const ariaSort = isActive
                                    ? (sortDir === "asc" ? "ascending" : "descending")
                                    : "none";

                                return (
                                    <th
                                        key={col}
                                        onClick={() => handleSort(col)}
                                        className="px-4 py-3 text-left cursor-pointer select-none whitespace-nowrap"
                                        aria-sort={ariaSort as "ascending" | "descending" | "none"}
                                        style={{
                                            background: "var(--bg-tertiary)",
                                            color: isActive ? "var(--accent-hover)" : "var(--text-secondary)",
                                        }}
                                    >
                                        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider">
                                            {getTypeIcon(data[0]?.[col])}
                                            <span>{col}</span>
                                            {/* Show distinct up/down arrows when sorted for clarity.
                                                Previously ArrowUpDown was rotated, which is ambiguous. */}
                                            {isActive ? (
                                                sortDir === "asc"
                                                    ? <ArrowUp size={11} aria-hidden="true" />
                                                    : <ArrowDown size={11} aria-hidden="true" />
                                            ) : (
                                                <ArrowUpDown size={10} style={{ opacity: 0.3 }} aria-hidden="true" />
                                            )}
                                        </div>
                                    </th>
                                );
                            })}
                        </tr>
                    </thead>
                    <tbody role="rowgroup">
                        {pagedData.map((row, rowIdx) => (
                            <tr
                                key={rowIdx}
                                className="transition-colors"
                                style={{ borderBottom: "1px solid var(--border-subtle)" }}
                                onMouseEnter={(e) =>
                                    (e.currentTarget.style.background = "var(--bg-tertiary)")
                                }
                                onMouseLeave={(e) =>
                                    (e.currentTarget.style.background = "transparent")
                                }
                            >
                                {columns.map((col) => (
                                    <td
                                        key={col}
                                        className="px-4 py-2.5 text-xs whitespace-nowrap"
                                        style={{ color: "var(--text-secondary)" }}
                                    >
                                        {row[col] === null || row[col] === undefined ? (
                                            <span
                                                style={{ color: "var(--text-muted)", fontStyle: "italic" }}
                                                aria-label="null value"
                                            >
                                                null
                                            </span>
                                        ) : (
                                            String(row[col])
                                        )}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
                <div
                    className="px-5 py-3 flex items-center justify-between border-t"
                    style={{ borderColor: "var(--border-primary)" }}
                    role="navigation"
                    aria-label="Table pagination"
                >
                    <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                        Page {page + 1} of {totalPages}
                    </p>
                    <div className="flex gap-1.5">
                        <button
                            onClick={() => setPage((p) => Math.max(0, p - 1))}
                            disabled={page === 0}
                            className="px-3 py-1 rounded-md text-xs font-medium transition-colors disabled:opacity-30"
                            aria-label="Previous page"
                            style={{
                                background: "var(--bg-surface)",
                                color: "var(--text-secondary)",
                                border: "1px solid var(--border-primary)",
                            }}
                        >
                            Prev
                        </button>
                        <button
                            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                            disabled={page === totalPages - 1}
                            className="px-3 py-1 rounded-md text-xs font-medium transition-colors disabled:opacity-30"
                            aria-label="Next page"
                            style={{
                                background: "var(--bg-surface)",
                                color: "var(--text-secondary)",
                                border: "1px solid var(--border-primary)",
                            }}
                        >
                            Next
                        </button>
                    </div>
                </div>
            )}
        </motion.div>
    );
}
