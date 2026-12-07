# CREATION STUDIO — YoungKush Studio M.A.

Open-source, locally operated AI video production, intelligence, recreation, subtitle, timeline editing, Shorts, rendering, and automation platform.

## Core Principles

- **Local-First & Zero Watermarks**: All video processing, scene analysis, subtitle rendering, and timeline exports run locally via FFmpeg/FFprobe and optional local AI runtimes without cloud subscriptions or export watermarks.
- **No Silent Cloud Fallbacks**: Optional AI models (Ollama, llama.cpp, ComfyUI, whisper.cpp, Piper TTS, Argos Translate, OpenCode) are discovered locally and never silently rerouted to paid APIs.
- **Non-Destructive Media Handling**: Source media files in `workspace/media/` are never overwritten during editing or rendering.

## Quick Start (Web Studio on Port 3000)

```bash
npm install
npm run dev
```

## Quick Start (Python Standalone CLI / API)

```bash
python3 creation-studio/scripts/check_environment.py
python3 -m unittest discover -s creation-studio/tests -v
```
