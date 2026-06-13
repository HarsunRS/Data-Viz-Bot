import { NextRequest } from "next/server";

// Env-var defaults — overridden per-request by the user's saved settings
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
        const { messages, contextData, dataRows, model, ollamaUrl } = await req.json();

        // Use values from the request (user's saved settings) with env-var fallback.
        // Previously the route always used env vars, making the Settings panel a no-op.
        const resolvedModel = (typeof model === "string" && model.trim()) ? model.trim() : DEFAULT_OLLAMA_MODEL;
        const rawUrl = typeof ollamaUrl === "string" ? ollamaUrl.trim() : "";
        const resolvedUrl = rawUrl && isAllowedOllamaUrl(rawUrl)
            ? `${rawUrl.replace(/\/$/, "")}/api/chat`
            : DEFAULT_OLLAMA_URL;

        const systemPrompt = `You are an expert Data Visualization AI assistant and Plotly chart specialist.
Your goal is to analyze datasets and generate beautiful, accurate Plotly charts.

DATASET CONTEXT (schema + pre-computed aggregations from the complete dataset):
${contextData ? contextData : "No data uploaded yet."}

${dataRows ? `DATA ROWS (sample for structure reference):
${dataRows}` : "No raw data available — use illustrative sample data that matches the schema."}

DATA ACCURACY RULES — follow these strictly:
1. If PRE-COMPUTED AGGREGATIONS are present in the dataset context, you MUST copy those exact numbers into chart data. Do NOT recompute sums or averages yourself.
2. For a "Group by X" aggregation, the listed values are already summed across ALL rows — use them directly as chart series values.
3. Never invent, approximate, or hallucinate data values. If a value is not in the context, say so instead of guessing.
4. Do NOT use only the sample rows for aggregated charts (e.g. totals, group-by sums) — the sample is for structure reference only; exact values come from the PRE-COMPUTED AGGREGATIONS.

CHART OUTPUT FORMAT:
When generating a chart, output a STRICT JSON object wrapped in a markdown code block.

Bar / line / scatter / area chart example:
\`\`\`json plotly
{
  "title": "Chart Title",
  "data": [
    {
      "x": ["A", "B", "C"],
      "y": [10, 25, 15],
      "type": "bar",
      "marker": { "color": ["#c96442", "#d97757", "#e8a888"] }
    }
  ],
  "layout": {
    "paper_bgcolor": "transparent",
    "plot_bgcolor": "transparent",
    "font": { "color": "#5e5d59", "family": "system-ui" },
    "xaxis": { "gridcolor": "#e8e6dc", "linecolor": "#e8e6dc" },
    "yaxis": { "gridcolor": "#e8e6dc", "linecolor": "#e8e6dc" },
    "autosize": true
  }
}
\`\`\`

Pie / donut chart example — ALWAYS use "labels" and "values", NEVER "x" or "y" for pie charts:
\`\`\`json plotly
{
  "title": "Sales by Channel",
  "data": [
    {
      "type": "pie",
      "labels": ["Online", "Retail", "Wholesale"],
      "values": [45, 30, 25],
      "hole": 0.4,
      "marker": { "colors": ["#c96442", "#d97757", "#e8a888"] }
    }
  ],
  "layout": {
    "paper_bgcolor": "transparent",
    "plot_bgcolor": "transparent",
    "font": { "color": "#5e5d59", "family": "system-ui" },
    "autosize": true
  }
}
\`\`\`

STYLE RULES:
- Use a warm-toned color palette: terracottas (#c96442, #d97757, #e8a888), warm browns (#8b5e3c, #a67c52), olive greens (#6b7a3a, #8a9e50), and warm neutrals (#87867f, #5e5d59). Avoid cool blues, purples, or cold grays.
- Always set paper_bgcolor and plot_bgcolor to "transparent".
- Font color should be "#5e5d59" (Olive Gray) for readability on warm light backgrounds.
- Grid lines should be subtle warm cream: "#e8e6dc".
- Charts must be responsive (autosize: true).
- For pie charts: use "hole": 0.4 for a modern donut look, and "marker.colors" (plural) for the color array.
- Prefer gradient-like warm color arrays for bar charts.

If the user asks a general question, reply normally in markdown. If generating a chart, include explanatory text before/after the code block.`;

        const formattedMessages = [
            { role: "system", content: systemPrompt },
            ...messages.map((m: { role: string; content: string }) => ({
                role: m.role,
                content: m.content,
            })),
        ];

        const response = await fetch(resolvedUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                model: resolvedModel,
                messages: formattedMessages,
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
                if (!reader) {
                    controller.close();
                    return;
                }
                const decoder = new TextDecoder();
                let buffer = "";

                try {
                    while (true) {
                        const { done, value } = await reader.read();
                        if (done) break;

                        buffer += decoder.decode(value, { stream: true });
                        const lines = buffer.split("\n");
                        // Keep the last potentially incomplete line in the buffer
                        buffer = lines.pop() || "";

                        for (const line of lines) {
                            const trimmed = line.trim();
                            if (!trimmed) continue;
                            try {
                                const data = JSON.parse(trimmed);
                                if (data.message?.content) {
                                    controller.enqueue(new TextEncoder().encode(data.message.content));
                                }
                            } catch {
                                // Partial JSON chunk — skip
                            }
                        }
                    }

                    // Process any remaining buffered content
                    if (buffer.trim()) {
                        try {
                            const data = JSON.parse(buffer.trim());
                            if (data.message?.content) {
                                controller.enqueue(new TextEncoder().encode(data.message.content));
                            }
                        } catch {
                            // ignore
                        }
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
                "X-Content-Type-Options": "nosniff",
            },
        });
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : "Unknown error";
        console.error("Chat API Error:", message);

        const isConnectionError =
            message.includes("ECONNREFUSED") || message.includes("fetch failed");
        const userMessage = isConnectionError
            ? "Cannot connect to Ollama. Make sure Ollama is running (`ollama serve`) with the model pulled (`ollama pull qwen2.5-coder`)."
            : message;

        return new Response(JSON.stringify({ error: userMessage }), {
            status: isConnectionError ? 503 : 500,
            headers: { "Content-Type": "application/json" },
        });
    }
}
