import os
import re
from pathlib import Path
from core.logger import MediaValidationError, PathTraversalError

ALLOWED_EXTENSIONS = {
    ".mp4", ".mkv", ".mov", ".avi", ".webm", ".mpeg", ".mpg",
    ".mp3", ".wav", ".flac", ".png", ".jpg", ".jpeg", ".webp",
}


def sanitize_filename(name: str) -> str:
    base = Path(name or "asset").name
    cleaned = re.sub(r"[^a-zA-Z0-9._-]", "_", base).lstrip(".")
    return cleaned[:180] if cleaned else "asset"


def resolve_safe_path(base_dir: Path, untrusted_rel: str) -> Path:
    base_resolved = base_dir.resolve()
    target = (base_resolved / untrusted_rel).resolve()
    if target != base_resolved and not str(target).startswith(str(base_resolved) + os.sep):
        raise PathTraversalError(f"Blocked path escape: {untrusted_rel}")
    return target


def validate_media_extension(filename: str) -> str:
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise MediaValidationError(f"Unsupported extension: {ext}")
    return ext
