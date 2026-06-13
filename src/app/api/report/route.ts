import { NextRequest } from "next/server";

const DEFAULT_OLLAMA_URL = process.env.OLLAMA_URL || "http://127.0.0.1:11434/api/chat";
const DEFAULT_OLLAMA_MODEL = process.env.OLLAMA_MODEL || "qwen2.5-coder";

function isAllowedOllamaUrl(url: string): boolean {
    try {
        const { hostname, protocol } = new URL(url);
        if (protocol !== "http:" && protocol !== "https:") return false;
        return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
    } catch {
        return false;
    }
}

export async function POST(req: NextRequest) {
    try {
        const { contextData, dataRows, chartCount, model, ollamaUrl } = await req.json();

        const resolvedModel = (typeof model === "string" && model.trim()) ? model.trim() : DEFAULT_OLLAMA_MODEL;
        const rawUrl = typeof ollamaUrl === "string" ? ollamaUrl.trim() : "";
        const resolvedUrl = rawUrl && isAllowedOllamaUrl(rawUrl)
            ? `${rawUrl.replace(/\/$/, "")}/api/chat`
            : DEFAULT_OLLAMA_URL;

        const systemPrompt = `You are a senior data analyst. Produce a concise, insightful analytical report in markdown.

DATASET CONTEXT:
${contextData || "No dataset loaded."}

${dataRows ? `SAMPLE DATA (first rows):
${dataRows}` : ""}

Number of charts generated: ${chartCount ?? 0}

Write a report with EXACTLY these sections (use ## for headers):

## Executive Summary
2-3 sentence overview of what the dataset represents and the most important takeaway.

## Key Metrics
Bullet list of the most important numbers/statistics you can derive from the data (counts, sums, averages, min/max, date ranges, unique values, etc.).

## Trends & Patterns
Describe notable patterns, correlations, or trends visible in the data (temporal trends, category distributions, outliers in magnitude, etc.).

## Anomalies & Outliers
Highlight anything that looks unusual, missing, or worth investigating.

## Recommendations
3-5 actionable suggestions: what to visualize next, what data to collect, decisions the data supports.

Be specific to the actual data — never use placeholder text. Use exact column names and real values.`;

        const response = await fetch(resolvedUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                model: resolvedModel,
                messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: "Generate the analytical report now." },
                ],
                stream: true,
            }),
        });

        if (!response.ok) {
            const errorText = await response.text().catch(() => response.statusText);
            throw new Error(`Ollama API error (${response.status}): ${errorText}`);
        }

        const stream = new ReadableStream({
            async start(controller) {
                const reader = response.body?.getReader();
                if (!reader) { controller.close(); return; }
                const decoder = new TextDecoder();
                let buffer = "";

                try {
                    while (true) {
                        const { done, value } = await reader.read();
                        if (done) break;

                        buffer += decoder.decode(value, { stream: true });
                        const lines = buffer.split("\n");
                        buffer = lines.pop() || "";

                        for (const line of lines) {
                            const trimmed = line.trim();
                            if (!trimmed) continue;
                            try {
                                const data = JSON.parse(trimmed);
                                if (data.message?.content) {
                                    controller.enqueue(new TextEncoder().encode(data.message.content));
                                }
                            } catch { /* partial chunk */ }
                        }
                    }

                    if (buffer.trim()) {
                        try {
                            const data = JSON.parse(buffer.trim());
                            if (data.message?.content) {
                                controller.enqueue(new TextEncoder().encode(data.message.content));
                            }
                        } catch { /* ignore */ }
                    }
                } finally {
                    reader.releaseLock();
                    controller.close();
                }
            },
        });

        return new Response(stream, {
            headers: {
                "Content-Type": "text/plain; charset=utf-8",
                "Cache-Control": "no-cache",
            },
        });
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : "Unknown error";
        console.error("Report API Error:", message);
        return new Response(JSON.stringify({ error: message }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
        });
    }
}
