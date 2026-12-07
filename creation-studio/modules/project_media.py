import json
import sqlite3
import subprocess
import uuid
from datetime import datetime, timezone
from pathlib import Path
from core.security import sanitize_filename, validate_media_extension


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class ProjectManager:
    def __init__(self, conn: sqlite3.Connection):
        self.conn = conn

    def create(self, name: str, description: str = "", width: int = 1920, height: int = 1080, fps: int = 30) -> dict:
        pid = f"proj_{uuid.uuid4().hex[:8]}"
        now = utc_now()
        self.conn.execute(
            """INSERT INTO projects (id, name, description, status, target_fps, target_width, target_height, created_at, updated_at)
               VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?)""",
            (pid, name.strip(), description.strip(), fps, width, height, now, now),
        )
        self.conn.commit()
        return self.get(pid)

    def get(self, project_id: str) -> dict | None:
        row = self.conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        return dict(row) if row else None

    def list_all(self) -> list[dict]:
        rows = self.conn.execute("SELECT * FROM projects ORDER BY updated_at DESC").fetchall()
        return [dict(r) for r in rows]

    def delete(self, project_id: str) -> None:
        self.conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
        self.conn.commit()


def probe_media_file(file_path: Path) -> dict:
    cmd = [
        "ffprobe", "-v", "quiet", "-print_format", "json",
        "-show_format", "-show_streams", str(file_path),
    ]
    out = subprocess.check_output(cmd, timeout=15, text=True)
    data = json.loads(out or "{}")
    streams = data.get("streams", [])
    fmt = data.get("format", {})
    vstream = next((s for s in streams if s.get("codec_type") == "video"), {})
    fps_raw = str(vstream.get("r_frame_rate") or "0/1")
    num, _, den = fps_raw.partition("/")
    fps = round(float(num) / float(den), 2) if den and float(den) > 0 else 0.0
    return {
        "duration": round(float(fmt.get("duration") or vstream.get("duration") or 0), 2),
        "width": int(vstream.get("width") or 0),
        "height": int(vstream.get("height") or 0),
        "fps": fps,
        "codec": str(vstream.get("codec_name") or (streams[0].get("codec_name") if streams else "unknown")),
        "file_size": file_path.stat().st_size,
    }


def register_media_file(conn: sqlite3.Connection, project_id: str, file_path: Path) -> dict:
    ext = validate_media_extension(file_path.name)
    media_type = "video" if ext in {".mp4", ".mkv", ".mov", ".avi", ".webm", ".mpeg", ".mpg"} else (
        "audio" if ext in {".mp3", ".wav", ".flac"} else "image"
    )
    meta = probe_media_file(file_path)
    mid = uuid.uuid4().hex
    now = utc_now()
    conn.execute(
        """INSERT INTO media_assets (id, project_id, filename, file_path, media_type, duration, width, height, fps, codec, file_size, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (mid, project_id, sanitize_filename(file_path.name), str(file_path), media_type,
         meta["duration"], meta["width"], meta["height"], meta["fps"], meta["codec"], meta["file_size"], now),
    )
    conn.commit()
    return dict(conn.execute("SELECT * FROM media_assets WHERE id = ?", (mid,)).fetchone())
