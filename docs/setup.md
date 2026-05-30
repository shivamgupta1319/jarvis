# Setup Instructions

## Prerequisites
- **OS:** Ubuntu Linux
- **Node.js:** v18+ 
- **Rust:** Latest stable (for Tauri)
- **System Dependencies:** `libwebkit2gtk-4.0-dev`, `build-essential`, `curl`, `wget`, `file`, `libssl-dev`, `libgtk-3-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`

## Installation
1. Install Rust and system dependencies required for Tauri.
2. Clone this repository.
3. Run `npm install` in the root and backend directories.
4. Set up local TTS and STT engines (instructions TBA).
5. Copy `.env.example` to `.env` and add API keys (OpenRouter, Gemini).

## Running the App
- **Development:** `npm run tauri dev`
- **Build:** `npm run tauri build`
