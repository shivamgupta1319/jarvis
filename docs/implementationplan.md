# Implementation Plan

## Phase 1: Foundation (UI & Basic Bridge)
- Initialize Tauri application with React and TypeScript.
- Set up basic UI layout for Jarvis overlay.
- Establish IPC/WebSocket communication between Tauri and a local Node.js server.

## Phase 2: Voice Infrastructure
- Integrate local Whisper for STT (streaming audio from Tauri to Node).
- Integrate local TTS (Kokoro/Piper) for returning audio to Tauri.
- Achieve basic conversational loop without agentic tools.

## Phase 3: Agentic Loop & Tools Registry
- Set up LangChain/LangGraph in Node.js.
- Define core tools: `execute_shell`, `run_gemini_cli`, `open_browser`.
- Implement the loop: Listen -> Plan -> Act -> Speak.
- Integrate OpenRouter/Gemini API for tool calling and reasoning.

## Phase 4: Security & Polish
- Implement "Tool Guard" to block dangerous commands (`rm -rf`, etc.).
- Add user confirmation prompts in the UI for sensitive actions.
- Optimize latency and UI animations.
