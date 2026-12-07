import os
from pathlib import Path
from dataclasses import dataclass


@dataclass(frozen=True)
class StudioConfig:
    root_dir: Path
    workspace_dir: Path
    exports_dir: Path
    db_path: Path
    host: str = "127.0.0.1"
    port: int = 8000
    offline_mode: bool = False
    auth_token: str = ""

    @classmethod
    def from_env(cls, base_dir: Path | None = None) -> "StudioConfig":
        root = (base_dir or Path(__file__).resolve().parent).resolve()
        ws = root / "workspace"
        exp = root / "exports"
        for sub in ("projects", "media", "assets", "models", "cache", "temporary", "analysis", "subtitles", "backups"):
            (ws / sub).mkdir(parents=True, exist_ok=True)
        for sub in ("video", "audio", "images", "subtitles", "shorts"):
            (exp / sub).mkdir(parents=True, exist_ok=True)
        return cls(
            root_dir=root,
            workspace_dir=ws,
            exports_dir=exp,
            db_path=ws / "creation_studio.db",
            host=os.environ.get("CREATION_STUDIO_HOST", "127.0.0.1"),
            port=int(os.environ.get("CREATION_STUDIO_PORT", "8000")),
            offline_mode=os.environ.get("CREATION_STUDIO_OFFLINE", "false").lower() == "true",
            auth_token=os.environ.get("CREATION_STUDIO_AUTH_TOKEN", ""),
        )
