"use client";

import { useState, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
    MessageSquare,
    LayoutDashboard,
    Settings,
    Plus,
    Table2,
    Trash2,
    ChevronLeft,
    Sparkles,
    Clock,
} from "lucide-react";
import type { ChatSession } from "./ChatInterface";

type ActiveView = "chat" | "dashboard" | "data";

interface SidebarProps {
    sessions: ChatSession[];
    activeSessionId: string | null;
    activeView: ActiveView;
    onNewChat: () => void;
    onSelectSession: (id: string) => void;
    onDeleteSession: (id: string) => void;
    onViewChange: (view: ActiveView) => void;
    onOpenSettings: () => void;
}

function formatRelativeTime(ts: number): string {
    const diff = Date.now() - ts;
    const mins = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    if (mins < 1) return "Just now";
    if (mins < 60) return `${mins}m ago`;
    if (hours < 24) return `${hours}h ago`;
    return `${days}d ago`;
}

const NAV_ITEMS = [
    { id: "chat" as ActiveView, icon: MessageSquare, label: "Chat" },
    { id: "dashboard" as ActiveView, icon: LayoutDashboard, label: "Dashboard" },
    { id: "data" as ActiveView, icon: Table2, label: "Data" },
];

export function Sidebar({
    sessions,
    activeSessionId,
    activeView,
    onNewChat,
    onSelectSession,
    onDeleteSession,
    onViewChange,
    onOpenSettings,
}: SidebarProps) {
    const [collapsed, setCollapsed] = useState(false);
    const [focusedSession, setFocusedSession] = useState<string | null>(null);
    const [hoveredSession, setHoveredSession] = useState<string | null>(null);

    const sortedSessions = useMemo(
        () => [...sessions].sort((a, b) => b.createdAt - a.createdAt),
        [sessions]
    );

    const showDelete = (id: string) => hoveredSession === id || focusedSession === id;

    return (
        <motion.aside
            animate={{ width: collapsed ? 68 : 260 }}
            transition={{ duration: 0.25, ease: "easeInOut" }}
            className="relative flex flex-col h-full z-20 overflow-hidden flex-shrink-0"
            aria-label="Application sidebar"
            style={{
                background: "var(--sidebar-bg)",
                borderRight: "1px solid var(--sidebar-border)",
            }}
        >
            {/* Top Section: Logo + Collapse */}
            <div
                className="flex items-center justify-between px-3 pt-4 pb-3 border-b"
                style={{ borderColor: "var(--sidebar-border)" }}
            >
                <div className="flex items-center gap-2.5 overflow-hidden">
                    <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 animate-pulse-glow"
                        style={{ background: "var(--sidebar-accent)" }}
                        aria-hidden="true"
                    >
                        <Sparkles size={17} color="#fff" />
                    </div>
                    <AnimatePresence>
                        {!collapsed && (
                            <motion.span
                                initial={{ opacity: 0, x: -8 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: -8 }}
                                className="text-sm font-bold whitespace-nowrap"
                                style={{ color: "var(--sidebar-text)" }}
                            >
                                DataViz AI
                            </motion.span>
                        )}
                    </AnimatePresence>
                </div>
                <button
                    onClick={() => setCollapsed((c) => !c)}
                    className="p-1.5 rounded-lg transition-colors flex-shrink-0"
                    style={{ color: "var(--sidebar-text-secondary)" }}
                    aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                    onMouseEnter={(e) => (e.currentTarget.style.color = "var(--sidebar-text)")}
                    onMouseLeave={(e) => (e.currentTarget.style.color = "var(--sidebar-text-secondary)")}
                >
                    <motion.div animate={{ rotate: collapsed ? 180 : 0 }} transition={{ duration: 0.2 }} aria-hidden="true">
                        <ChevronLeft size={16} />
                    </motion.div>
                </button>
            </div>

            {/* New Chat Button */}
            <div className="px-3 pt-3 pb-1">
                <button
                    onClick={onNewChat}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-semibold text-sm transition-all"
                    aria-label="Start new chat"
                    style={{
                        background: "var(--sidebar-accent-subtle)",
                        color: "var(--sidebar-accent-text)",
                        border: "1px solid rgba(201, 100, 66, 0.22)",
                    }}
                    onMouseEnter={(e) => {
                        e.currentTarget.style.background = "var(--sidebar-accent)";
                        e.currentTarget.style.color = "#fff";
                        e.currentTarget.style.borderColor = "var(--sidebar-accent)";
                    }}
                    onMouseLeave={(e) => {
                        e.currentTarget.style.background = "var(--sidebar-accent-subtle)";
                        e.currentTarget.style.color = "var(--sidebar-accent-text)";
                        e.currentTarget.style.borderColor = "rgba(201, 100, 66, 0.22)";
                    }}
                >
                    <Plus size={16} className="flex-shrink-0" aria-hidden="true" />
                    <AnimatePresence>
                        {!collapsed && (
                            <motion.span
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="whitespace-nowrap overflow-hidden"
                            >
                                New Chat
                            </motion.span>
                        )}
                    </AnimatePresence>
                </button>
            </div>

            {/* View Navigation */}
            <div className="px-3 pt-3 pb-1">
                <AnimatePresence>
                    {!collapsed && (
                        <motion.p
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="text-[10px] font-bold uppercase tracking-widest mb-2 px-1"
                            style={{ color: "var(--sidebar-text-muted)" }}
                            aria-hidden="true"
                        >
                            Navigation
                        </motion.p>
                    )}
                </AnimatePresence>
                <nav aria-label="Main navigation">
                    <ul className="flex flex-col gap-1 list-none">
                        {NAV_ITEMS.map(({ id, icon: Icon, label }) => {
                            const isActive = activeView === id;
                            return (
                                <li key={id}>
                                    <button
                                        onClick={() => onViewChange(id)}
                                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-all relative group"
                                        aria-current={isActive ? "page" : undefined}
                                        aria-label={collapsed ? label : undefined}
                                        title={label}
                                        style={{
                                            background: isActive ? "var(--sidebar-accent-subtle)" : "transparent",
                                            color: isActive ? "var(--sidebar-accent-text)" : "var(--sidebar-text-secondary)",
                                        }}
                                        onMouseEnter={(e) => {
                                            if (!isActive) e.currentTarget.style.background = "var(--sidebar-hover)";
                                            if (!isActive) e.currentTarget.style.color = "var(--sidebar-text)";
                                        }}
                                        onMouseLeave={(e) => {
                                            if (!isActive) e.currentTarget.style.background = "transparent";
                                            if (!isActive) e.currentTarget.style.color = "var(--sidebar-text-secondary)";
                                        }}
                                    >
                                        {isActive && (
                                            <motion.div
                                                layoutId="nav-indicator"
                                                className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 rounded-full"
                                                style={{ background: "var(--sidebar-accent)" }}
                                                aria-hidden="true"
                                            />
                                        )}
                                        <Icon size={17} className="flex-shrink-0" aria-hidden="true" />
                                        <AnimatePresence>
                                            {!collapsed && (
                                                <motion.span
                                                    initial={{ opacity: 0 }}
                                                    animate={{ opacity: 1 }}
                                                    exit={{ opacity: 0 }}
                                                    className="whitespace-nowrap overflow-hidden"
                                                >
                                                    {label}
                                                </motion.span>
                                            )}
                                        </AnimatePresence>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </nav>
            </div>

            {/* Chat History */}
            {!collapsed && (
                <div className="flex-1 overflow-hidden flex flex-col min-h-0 px-3 pt-4">
                    <div className="flex items-center gap-1.5 mb-2 px-1">
                        <Clock size={11} style={{ color: "var(--sidebar-text-muted)" }} aria-hidden="true" />
                        <p
                            className="text-[10px] font-bold uppercase tracking-widest"
                            style={{ color: "var(--sidebar-text-muted)" }}
                        >
                            History
                        </p>
                    </div>
                    <nav aria-label="Chat history">
                        <ul className="flex-1 overflow-y-auto flex flex-col gap-0.5 pr-0.5 list-none">
                            {sortedSessions.length === 0 && (
                                <li>
                                    <p className="text-xs px-1 py-2" style={{ color: "var(--sidebar-text-muted)" }}>
                                        No conversations yet.
                                    </p>
                                </li>
                            )}
                            {sortedSessions.map((session) => {
                                const isActive = session.id === activeSessionId;
                                const userMsgCount = session.messages.filter((m) => m.role === "user").length;
                                return (
                                    <li
                                        key={session.id}
                                        className="relative group"
                                        onMouseEnter={() => setHoveredSession(session.id)}
                                        onMouseLeave={() => setHoveredSession(null)}
                                    >
                                        <button
                                            onClick={() => {
                                                onSelectSession(session.id);
                                                onViewChange("chat");
                                            }}
                                            onFocus={() => setFocusedSession(session.id)}
                                            onBlur={() => setFocusedSession(null)}
                                            className="w-full text-left px-3 py-2.5 rounded-xl transition-all"
                                            aria-current={isActive ? "true" : undefined}
                                            aria-label={`${session.title}, ${userMsgCount} messages, ${formatRelativeTime(session.createdAt)}`}
                                            style={{
                                                background: isActive ? "var(--sidebar-surface)" : "transparent",
                                                border: isActive ? "1px solid var(--sidebar-border)" : "1px solid transparent",
                                            }}
                                        >
                                            <p
                                                className="text-xs font-medium truncate pr-5"
                                                style={{ color: isActive ? "var(--sidebar-text)" : "var(--sidebar-text-secondary)" }}
                                            >
                                                {session.title}
                                            </p>
                                            <p className="text-[10px] mt-0.5" style={{ color: "var(--sidebar-text-muted)" }}>
                                                {formatRelativeTime(session.createdAt)} · {userMsgCount} messages
                                            </p>
                                        </button>
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onDeleteSession(session.id);
                                            }}
                                            onFocus={() => setFocusedSession(session.id)}
                                            onBlur={() => setFocusedSession(null)}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-md transition-all"
                                            aria-label={`Delete chat: ${session.title}`}
                                            style={{
                                                color: "var(--sidebar-text-muted)",
                                                background: "var(--sidebar-surface)",
                                                opacity: showDelete(session.id) ? 1 : 0,
                                                pointerEvents: showDelete(session.id) ? "auto" : "none",
                                            }}
                                            onMouseEnter={(e) => (e.currentTarget.style.color = "var(--error)")}
                                            onMouseLeave={(e) => (e.currentTarget.style.color = "var(--sidebar-text-muted)")}
                                            tabIndex={showDelete(session.id) ? 0 : -1}
                                        >
                                            <Trash2 size={12} aria-hidden="true" />
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </nav>
                </div>
            )}

            {/* Bottom: Settings */}
            <div
                className="px-3 py-3 border-t mt-auto"
                style={{ borderColor: "var(--sidebar-border)" }}
            >
                <button
                    onClick={onOpenSettings}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-all"
                    aria-label="Open settings"
                    style={{ color: "var(--sidebar-text-secondary)" }}
                    onMouseEnter={(e) => {
                        e.currentTarget.style.background = "var(--sidebar-hover)";
                        e.currentTarget.style.color = "var(--sidebar-text)";
                    }}
                    onMouseLeave={(e) => {
                        e.currentTarget.style.background = "transparent";
                        e.currentTarget.style.color = "var(--sidebar-text-secondary)";
                    }}
                >
                    <Settings size={17} className="flex-shrink-0" aria-hidden="true" />
                    <AnimatePresence>
                        {!collapsed && (
                            <motion.span
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="whitespace-nowrap"
                            >
                                Settings
                            </motion.span>
                        )}
                    </AnimatePresence>
                </button>
            </div>
        </motion.aside>
    );
}
