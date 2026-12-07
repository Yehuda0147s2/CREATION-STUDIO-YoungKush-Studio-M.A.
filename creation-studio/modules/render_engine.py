import subprocess
from pathlib import Path


def generate_synthetic_mp4(out_path: Path, duration_sec: float = 3.0, width: int = 1280, height: int = 720) -> Path:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            "ffmpeg", "-y",
            "-f", "lavfi", "-i", f"testsrc2=size={width}x{height}:rate=24:duration={duration_sec}",
            "-f", "lavfi", "-i", f"sine=frequency=220:sample_rate=44100:duration={duration_sec}",
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k",
            str(out_path),
        ],
        check=True,
        capture_output=True,
        timeout=30,
    )
    return out_path


def render_with_subtitles(
    source_video: Path,
    ass_path: Path,
    out_path: Path,
    width: int = 1280,
    height: int = 720,
) -> Path:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    escaped_ass = str(ass_path).replace("\\", "/").replace(":", "\\:").replace("'", "\\'")
    vf = f"scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,ass='{escaped_ass}'"
    subprocess.run(
        [
            "ffmpeg", "-y", "-i", str(source_video),
            "-vf", vf,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k",
            str(out_path),
        ],
        check=True,
        capture_output=True,
        timeout=45,
    )
    return out_path


def render_vertical_short(source_video: Path, out_path: Path, start_sec: float = 0.0, duration_sec: float = 2.5) -> Path:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    vf = "crop=ih*9/16:ih:(iw-ih*9/16)/2:0,scale=1080:1920,setsar=1"
    subprocess.run(
        [
            "ffmpeg", "-y", "-ss", str(start_sec), "-t", str(duration_sec), "-i", str(source_video),
            "-vf", vf,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k",
            str(out_path),
        ],
        check=True,
        capture_output=True,
        timeout=45,
    )
    return out_path
