import os
import platform
import shutil
import subprocess
from dataclasses import asdict, dataclass
from pathlib import Path


@dataclass
class HardwareProfileReport:
    platform_name: str
    arch: str
    cpu_cores: int
    ram_total_gb: float
    ffmpeg_available: bool
    ffprobe_available: bool
    gpu_detected: bool
    gpu_name: str
    profile: str
    tools: dict[str, bool]

    def to_dict(self) -> dict:
        return asdict(self)


def _read_total_ram_gb() -> float:
    try:
        meminfo = Path("/proc/meminfo")
        if meminfo.exists():
            for line in meminfo.read_text(encoding="utf-8").splitlines():
                if line.startswith("MemTotal:"):
                    kb = int(line.split()[1])
                    return round(kb / (1024 * 1024), 2)
    except Exception:
        pass
    return 4.0


def _detect_nvidia_gpu() -> tuple[bool, str]:
    if not shutil.which("nvidia-smi"):
        return False, "None (CPU mode)"
    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"],
            stderr=subprocess.DEVNULL,
            timeout=2,
            text=True,
        ).strip()
        if out:
            return True, out.splitlines()[0]
    except Exception:
        pass
    return False, "None (CPU mode)"


def detect_hardware() -> HardwareProfileReport:
    cores = os.cpu_count() or 1
    ram_gb = _read_total_ram_gb()
    gpu_ok, gpu_name = _detect_nvidia_gpu()
    tools = {
        "ffmpeg": bool(shutil.which("ffmpeg")),
        "ffprobe": bool(shutil.which("ffprobe")),
        "espeak-ng": bool(shutil.which("espeak-ng")),
        "piper": bool(shutil.which("piper")),
        "whisper-cli": bool(shutil.which("whisper-cli")),
        "ollama": bool(shutil.which("ollama")),
        "opencode": bool(shutil.which("opencode")),
        "tesseract": bool(shutil.which("tesseract")),
        "git": bool(shutil.which("git")),
    }
    if gpu_ok and ram_gb >= 16:
        profile = "high-performance"
    elif cores >= 4 and ram_gb >= 6:
        profile = "standard"
    else:
        profile = "low-resource"

    return HardwareProfileReport(
        platform_name=platform.system(),
        arch=platform.machine(),
        cpu_cores=cores,
        ram_total_gb=ram_gb,
        ffmpeg_available=tools["ffmpeg"],
        ffprobe_available=tools["ffprobe"],
        gpu_detected=gpu_ok,
        gpu_name=gpu_name,
        profile=profile,
        tools=tools,
    )
