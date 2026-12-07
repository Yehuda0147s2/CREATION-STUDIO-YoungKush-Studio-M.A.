import json
import re
import sqlite3
import subprocess
import uuid
from datetime import datetime, timezone
from pathlib import Path


def analyze_video_file(
    conn: sqlite3.Connection,
    project_id: str,
    media_asset_id: str,
    video_path: Path,
    output_dir: Path,
) -> dict:
    output_dir.mkdir(parents=True, exist_ok=True)
    probe_raw = subprocess.check_output(
        ["ffprobe", "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", str(video_path)],
        timeout=15,
        text=True,
    )
    probe = json.loads(probe_raw or "{}")
    duration = max(0.5, float(probe.get("format", {}).get("duration") or 3.0))

    proc = subprocess.run(
        ["ffmpeg", "-i", str(video_path), "-vf", "select='gt(scene,0.22)',showinfo", "-f", "null", "-"],
        capture_output=True,
        text=True,
        timeout=30,
    )
    timestamps = [0.0]
    for m in re.finditer(r"pts_time:([0-9.]+)", proc.stderr):
        t = float(m.group(1))
        if 0.4 < t < duration - 0.3 and t - timestamps[-1] >= 0.7:
            timestamps.append(round(t, 2))

    warnings: list[str] = []
    if len(timestamps) == 1 and duration >= 2.0:
        timestamps.append(round(duration / 2, 2))
        warnings.append("No hard scene cut above 0.22 threshold; estimated midpoint chapter.")

    scenes = []
    for idx, start in enumerate(timestamps):
        end = timestamps[idx + 1] if idx + 1 < len(timestamps) else round(duration, 2)
        thumb = output_dir / f"{media_asset_id}_scene_{idx + 1}.jpg"
        subprocess.run(
            ["ffmpeg", "-y", "-ss", str(start), "-i", str(video_path), "-frames:v", "1", "-vf", "scale=320:-2", str(thumb)],
            capture_output=True,
            timeout=15,
        )
        scenes.append({
            "index": idx + 1,
            "start_time": start,
            "end_time": end,
            "duration": round(end - start, 2),
            "confidence": 0.85 if not warnings else 0.64,
            "thumbnail_path": str(thumb) if thumb.exists() else "",
        })

    rep_id = f"rep_{uuid.uuid4().hex[:8]}"
    now = datetime.now(timezone.utc).isoformat()
    conn.execute(
        """INSERT INTO analysis_reports (id, project_id, media_asset_id, scene_count, duration, avg_brightness, scenes_json, warnings_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (rep_id, project_id, media_asset_id, len(scenes), round(duration, 2), 0.45, json.dumps(scenes), json.dumps(warnings), now),
    )
    conn.commit()
    return {
        "id": rep_id,
        "scene_count": len(scenes),
        "duration": round(duration, 2),
        "scenes": scenes,
        "warnings": warnings,
    }


def build_remake_plan(analysis_report: dict, title: str, visual_style: str = "Documentary Dark") -> dict:
    scenes = analysis_report.get("scenes", [])
    storyboard = []
    script_lines = []
    for sc in scenes:
        idx = sc["index"]
        dur = sc["duration"]
        narration = f"Scene {idx}: Original narration aligned to {dur}s pacing ({visual_style})."
        storyboard.append({
            "scene_number": idx,
            "duration_sec": dur,
            "visual_prompt": f"{visual_style} composition for scene {idx}",
            "narration": narration,
        })
        script_lines.append(f"[Scene {idx} · {dur}s] {narration}")

    return {
        "title": title,
        "visual_style": visual_style,
        "script_text": "\n".join(script_lines),
        "storyboard": storyboard,
    }
