# System Architecture

## Tech Stack
| Component | Technology | Role |
| :--- | :--- | :--- |
| **Frontend** | Tauri (React/TypeScript) | Lightweight desktop UI, audio capture, and playback. |
| **Backend Brain** | Node.js (LangChain/LangGraph) | Orchestrates the agentic loop, manages state. |
| **LLM Engine** | OpenRouter / Gemini API | Text generation and complex planning/reasoning. |
| **Voice Engine** | Whisper (Local) + Kokoro/Piper | Speech-to-Text and Text-to-Speech processing. |
| **System Hands** | Node.js Child Processes | Executes bash, `gemini` CLI, opens apps, etc. |

## Data Flow
```mermaid
graph TD
    User((User)) -->|Voice| UI[Tauri Frontend]
    UI -->|Audio Stream via WebSocket| STT[Whisper Local STT]
    STT -->|Text Prompt| Agent[Node.js Agent Loop]
    Agent -->|Plan| LLM[OpenRouter/Gemini]
    LLM -->|Decision| Agent
    Agent -->|Tool Use| Sys[Child Processes]
    Sys -->|Output| Agent
    Agent -->|Text Response| TTS[Local TTS]
    TTS -->|Audio Stream| UI
    UI -->|Playback| User
```
