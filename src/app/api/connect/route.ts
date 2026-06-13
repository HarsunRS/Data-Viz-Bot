import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const { type } = body;

        if (type === "sheets") return handleSheets(body.url as string);
        if (type === "airtable") return handleAirtable(body.token, body.baseId, body.tableName);
        if (type === "sql") return handleSql(body.connectionString, body.query);

        return NextResponse.json({ error: "Unknown connector type" }, { status: 400 });
    } catch (e) {
        console.error("Connector error:", (e as Error).message);
        return NextResponse.json({ error: "An unexpected error occurred." }, { status: 500 });
    }
}

// ─── Google Sheets ─────────────────────────────────────────────────────────────
//
// The /export?format=csv URL requires cookies for "Anyone with link" sheets —
// server-side fetches without cookies get silently redirected to a sign-in
// page (HTTP 200 HTML). The /gviz/tq?tqx=out:csv endpoint is the Google
// Visualization API and works without authentication for viewer-level access.

async function handleSheets(url: string) {
    if (!url?.trim()) {
        return NextResponse.json({ error: "Google Sheets URL is required." }, { status: 400 });
    }

    const idMatch = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (!idMatch) {
        return NextResponse.json(
            { error: "Invalid Google Sheets URL. Copy the URL from your browser address bar." },
            { status: 400 }
        );
    }
    const sheetId = idMatch[1];

    const gidMatch = url.match(/[#&?]gid=(\d+)/);
    const gid = gidMatch ? gidMatch[1] : "0";

    // Primary: gviz/tq works for "Anyone with the link can view" without auth
    const gvizUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&gid=${gid}`;
    // Fallback: export URL (works for fully published sheets)
    const exportUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`;

    let csv: string | null = null;

    for (const fetchUrl of [gvizUrl, exportUrl]) {
        let res: Response;
        try {
            res = await fetch(fetchUrl, {
                redirect: "follow",
                headers: { "User-Agent": "Mozilla/5.0" },
            });
        } catch {
            continue;
        }

        if (!res.ok) continue;

        const contentType = res.headers.get("content-type") ?? "";
        // Reject HTML bodies — means we hit a sign-in redirect page
        if (contentType.includes("text/html")) continue;

        const text = await res.text();
        // Sanity-check: if the body starts with "<" it's HTML regardless of content-type
        if (text.trimStart().startsWith("<")) continue;

        csv = text;
        break;
    }

    if (csv === null) {
        return NextResponse.json(
            {
                error:
                    "Could not fetch the spreadsheet. Make sure it is shared as " +
                    '"Anyone with the link can view" (not just restricted to your account). ' +
                    "Alternatively, use File → Share → Publish to web → CSV to get a public URL.",
            },
            { status: 400 }
        );
    }

    const { rows, columns } = parseCsv(csv);
    if (rows.length === 0) {
        return NextResponse.json({ error: "Spreadsheet appears to be empty." }, { status: 400 });
    }

    return NextResponse.json({
        rows,
        columns,
        sourceName: `Google Sheet (${sheetId.slice(0, 8)}…)`,
    });
}

// ─── Airtable ──────────────────────────────────────────────────────────────────

async function handleAirtable(token: string, baseId: string, tableName: string) {
    if (!token || !baseId || !tableName) {
        return NextResponse.json(
            { error: "Personal Access Token, Base ID, and Table Name are all required." },
            { status: 400 }
        );
    }

    const MAX_ROWS = 5000;
    const rows: Record<string, unknown>[] = [];
    let offset: string | undefined;

    do {
        const url = offset
            ? `https://api.airtable.com/v0/${baseId}/${encodeURIComponent(tableName)}?offset=${offset}`
            : `https://api.airtable.com/v0/${baseId}/${encodeURIComponent(tableName)}`;

        let res: Response;
        try {
            res = await fetch(url, {
                headers: { Authorization: `Bearer ${token}` },
            });
        } catch {
            return NextResponse.json(
                { error: "Could not reach Airtable. Check your internet connection." },
                { status: 502 }
            );
        }

        if (!res.ok) {
            const err = await res.json().catch(() => ({})) as { error?: { message?: string } };
            return NextResponse.json(
                { error: err.error?.message || `Airtable error: ${res.statusText}` },
                { status: 400 }
            );
        }

        const data = await res.json() as { records: { fields: Record<string, unknown> }[]; offset?: string };
        for (const record of data.records ?? []) {
            rows.push(record.fields);
            if (rows.length >= MAX_ROWS) break;
        }
        offset = rows.length < MAX_ROWS ? data.offset : undefined;
    } while (offset);

    if (rows.length === 0) {
        return NextResponse.json({ error: "Table appears to be empty." }, { status: 400 });
    }

    const columns = Object.keys(rows[0]);
    return NextResponse.json({ rows, columns, sourceName: `Airtable: ${tableName}` });
}

// ─── PostgreSQL ────────────────────────────────────────────────────────────────

async function handleSql(connectionString: string, query: string) {
    if (!connectionString?.trim() || !query?.trim()) {
        return NextResponse.json(
            { error: "Connection string and query are both required." },
            { status: 400 }
        );
    }

    // Strip SQL comments before validation so they can't be used to hide keywords
    const stripped = query
        .replace(/--[^\n]*/g, " ")
        .replace(/\/\*[\s\S]*?\*\//g, " ")
        .trim();
    const normalised = stripped.toUpperCase().replace(/\s+/g, " ");

    if (!normalised.startsWith("SELECT") && !normalised.startsWith("WITH")) {
        return NextResponse.json(
            { error: "Only SELECT (or WITH …) queries are allowed." },
            { status: 400 }
        );
    }

    // Reject multi-statement queries and dangerous operations
    if (/;/.test(stripped)) {
        return NextResponse.json(
            { error: "Only single-statement queries are allowed." },
            { status: 400 }
        );
    }
    const DANGEROUS_PATTERN = /\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE|REPLACE|EXEC(?:UTE)?|GRANT|REVOKE|COPY|PG_READ_FILE|PG_WRITE_FILE|PG_EXEC|LOAD_FILE)\b/;
    if (DANGEROUS_PATTERN.test(normalised)) {
        return NextResponse.json(
            { error: "Query contains disallowed SQL operations." },
            { status: 400 }
        );
    }

    const { Client } = await import("pg");
    const client = new Client({ connectionString });

    try {
        await client.connect();
        const result = await client.query(query);
        const columns = result.fields.map((f) => f.name);
        return NextResponse.json({
            rows: result.rows,
            columns,
            sourceName: "SQL Query",
        });
    } catch (e) {
        const msg = (e as Error).message ?? "";
        console.error("SQL query error:", msg);
        const userMsg = /connect|ECONNREFUSED|auth|password|ssl/i.test(msg)
            ? "Database connection failed. Check your connection string."
            : "Query failed — check your SQL syntax and column/table names.";
        return NextResponse.json({ error: userMsg }, { status: 400 });
    } finally {
        await client.end().catch(() => null);
    }
}

// ─── CSV parser ────────────────────────────────────────────────────────────────

function parseCsv(text: string): { rows: Record<string, unknown>[]; columns: string[] } {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return { rows: [], columns: [] };

    const columns = parseCsvLine(lines[0]);
    const rows: Record<string, unknown>[] = [];

    for (let i = 1; i < lines.length; i++) {
        const values = parseCsvLine(lines[i]);
        const row: Record<string, unknown> = {};
        columns.forEach((col, j) => {
            const val = values[j] ?? "";
            const num = Number(val);
            row[col] = val !== "" && !isNaN(num) ? num : val;
        });
        rows.push(row);
    }

    return { rows, columns };
}

function parseCsvLine(line: string): string[] {
    const result: string[] = [];
    let current = "";
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
            else inQuotes = !inQuotes;
        } else if (ch === "," && !inQuotes) {
            result.push(current.trim());
            current = "";
        } else {
            current += ch;
        }
    }
    result.push(current.trim());
    return result;
}
