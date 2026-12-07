# Security & Reliability

- **No Shell Interpolation**: All FFmpeg, FFprobe, and local binary invocations use `execFile` / `spawn` / `subprocess.run(..., shell=False)` with explicit argument lists.
- **Path Traversal Confinement**: All file reads/writes normalize paths and enforce `resolved.startswith(base + sep)`.
- **Untrusted Media & Extension Allowlist**: Uploads enforce extension allowlisting, filename sanitization, and 500 MB size caps; originals are never overwritten.
- **Loopback-Only AI Probing**: Local AI runtime discovery restricts HTTP probes to loopback addresses (`127.0.0.1` / `localhost`).
- **Optional Remote Auth**: Set `CREATION_STUDIO_AUTH_TOKEN` to require `Authorization: Bearer <token>` on `/api/*`.
