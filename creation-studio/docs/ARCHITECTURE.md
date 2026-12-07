# CREATION STUDIO — Architecture Overview

1. **Web Studio Runtime (`server.ts` + `server/` + `src/`)**: Express + Vite React SPA on port 3000 backed by SQLite (`better-sqlite3`), FFmpeg/FFprobe subprocess pipelines (`execFile` / `spawn` with argument arrays), and Server-Sent Events (`/api/jobs/stream`).
2. **Python Engine (`creation-studio/`)**: Modular Python 3.11+ core (`core/`, `modules/`, `scripts/`, `tests/`) using zero-dependency stdlib SQLite + FFmpeg/FFprobe bridges with optional FastAPI/ML upgrades.
3. **Graceful Optional AI**: Ollama, llama.cpp, ComfyUI, whisper.cpp, Piper TTS, eSpeak NG, Argos Translate, and OpenCode are discovered locally without silently falling back to paid cloud APIs.
