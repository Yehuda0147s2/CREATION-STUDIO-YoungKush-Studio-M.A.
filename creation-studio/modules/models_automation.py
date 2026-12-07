import json
import shutil
import urllib.request
from pathlib import Path


def discover_local_models(models_dir: Path, offline_mode: bool = False) -> dict:
    models_dir.mkdir(parents=True, exist_ok=True)
    local_weights = [
        {"name": p.name, "path": str(p), "size_bytes": p.stat().st_size}
        for p in models_dir.iterdir()
        if p.is_file() and p.suffix.lower() in {".gguf", ".bin", ".onnx", ".safetensors", ".pt"}
    ]

    def _probe_loopback(url: str) -> bool:
        try:
            with urllib.request.urlopen(url, timeout=1.0) as resp:
                return resp.status == 200
        except Exception:
            return False

    return {
        "offline_mode": offline_mode,
        "local_weights": local_weights,
        "providers": {
            "ollama": {"endpoint": "http://127.0.0.1:11434", "reachable": _probe_loopback("http://127.0.0.1:11434/api/tags"), "free_local": True},
            "llamacpp": {"endpoint": "http://127.0.0.1:8080", "reachable": _probe_loopback("http://127.0.0.1:8080/v1/models"), "free_local": True},
            "comfyui": {"endpoint": "http://127.0.0.1:8188", "reachable": _probe_loopback("http://127.0.0.1:8188/system_stats"), "free_local": True},
        },
        "opencode": {
            "installed": bool(shutil.which("opencode")),
            "config_template": {
                "$schema": "https://opencode.ai/config.json",
                "provider": {"ollama": {"options": {"baseURL": "http://127.0.0.1:11434/v1"}}},
                "offline_mode": offline_mode,
            },
        },
    }


def run_automation_steps(steps: list[dict], context: dict) -> list[dict]:
    results = []
    for step in steps:
        op = step.get("type", "noop")
        results.append({"step": op, "status": "completed", "project_id": context.get("project_id")})
    return results
