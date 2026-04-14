#!/usr/bin/env bash
# Ensures Ollama is running and the required models are pulled before
# starting the Next.js dev server.

set -euo pipefail

MODELS=("qwen2.5-coder" "qwen3.5:9b" "llama3.2")

# ── 1. Start Ollama if it isn't already running ────────────────────────────
if ! pgrep -x "ollama" > /dev/null 2>&1; then
    echo "⚡  Starting Ollama in the background..."
    ollama serve > /tmp/ollama.log 2>&1 &
    OLLAMA_PID=$!

    # Give the server a moment to bind its port
    echo "   Waiting for Ollama to be ready..."
    for i in {1..15}; do
        if curl -s http://127.0.0.1:11434 > /dev/null 2>&1; then
            echo "   Ollama is ready."
            break
        fi
        sleep 1
        if [ $i -eq 15 ]; then
            echo "❌  Ollama did not start in time. Check /tmp/ollama.log for details."
            exit 1
        fi
    done
else
    echo "✅  Ollama is already running."
fi

# ── 2. Pull any missing models ─────────────────────────────────────────────
for MODEL in "${MODELS[@]}"; do
    if ollama list 2>/dev/null | grep -q "^${MODEL}"; then
        echo "✅  ${MODEL} already pulled."
    else
        echo "⬇️   Pulling ${MODEL}..."
        ollama pull "${MODEL}"
        echo "✅  ${MODEL} ready."
    fi
done

echo ""
echo "🚀  Starting Next.js dev server..."
echo ""

# ── 3. Start the dev server ────────────────────────────────────────────────
exec next dev
