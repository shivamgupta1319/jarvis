# Jarvis Agent Context

You are an AI assistant helping to build "Jarvis," a native, real-time AI assistant for Ubuntu.

## Core Directives
1. **Tech Stack:**
   - Frontend: Tauri + React + TypeScript
   - Backend/Agent: Node.js (LangChain/LangGraph)
   - Voice: Whisper (Local STT) + Kokoro/Piper (TTS)
   - Integration: Node.js Child Processes for bash commands.
2. **Architecture Principles:**
   - Keep the UI lightweight.
   - Offload reasoning to the Node.js agent loop (Listen -> Plan -> Act -> Speak).
   - Ensure local execution for voice to minimize latency.
3. **Security:**
   - Always implement a Tool Guard for shell executions.
   - Prevent destructive commands (e.g., `rm -rf /`).
