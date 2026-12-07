import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import { EXPORTS_DIR, WORKSPACE_DIR, getDirectorySizeBytes } from './paths';

const execFileAsync = promisify(execFile);

export type HardwareProfile = 'low-resource' | 'standard' | 'high-performance';

export interface ToolStatus {
  name: string;
  category: 'video' | 'ai-runtime' | 'audio' | 'subtitles' | 'dev';
  available: boolean;
  path: string;
  version: string;
  note: string;
}

export interface SystemDiagnostics {
  platform: string;
  arch: string;
  hostname: string;
  cpuModel: string;
  cpuCores: number;
  totalRamGb: number;
  freeRamGb: number;
  workspaceBytes: number;
  exportsBytes: number;
  gpuDetected: boolean;
  gpuName: string;
  gpuVramMb: number;
  hardwareProfile: HardwareProfile;
  ffmpegEncoders: string[];
  tools: ToolStatus[];
  offlineMode: boolean;
}

async function checkBinary(
  cmd: string,
  versionArgs: string[] = ['--version']
): Promise<{ available: boolean; path: string; version: string }> {
  try {
    const { stdout: whichOut } = await execFileAsync('which', [cmd], { timeout: 2500 });
    const binPath = whichOut.trim().split('\n')[0] || '';
    if (!binPath) return { available: false, path: '', version: '' };

    try {
      const { stdout, stderr } = await execFileAsync(binPath, versionArgs, { timeout: 3000 });
      const firstLine = (stdout || stderr || '').trim().split('\n')[0] || 'detected';
      return { available: true, path: binPath, version: firstLine.slice(0, 96) };
    } catch {
      return { available: true, path: binPath, version: 'installed' };
    }
  } catch {
    return { available: false, path: '', version: '' };
  }
}

async function detectGpu(): Promise<{ detected: boolean; name: string; vramMb: number }> {
  try {
    const { stdout } = await execFileAsync(
      'nvidia-smi',
      ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'],
      { timeout: 2500 }
    );
    const line = stdout.trim().split('\n')[0];
    if (line) {
      const [name, vramStr] = line.split(',').map((s) => s.trim());
      return {
        detected: true,
        name: name || 'NVIDIA GPU',
        vramMb: Number.parseInt(vramStr || '0', 10) || 0,
      };
    }
  } catch {
    // No NVIDIA GPU detected
  }
  return { detected: false, name: 'None (CPU Mode)', vramMb: 0 };
}

async function detectFfmpegEncoders(): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync('ffmpeg', ['-hide_banner', '-encoders'], {
      timeout: 3000,
    });
    const wanted = ['libx264', 'libx265', 'libvpx-vp9', 'libaom-av1', 'prores_ks', 'aac', 'h264_nvenc', 'hevc_nvenc'];
    return wanted.filter((enc) => stdout.includes(enc));
  } catch {
    return [];
  }
}

export async function detectSystemDiagnostics(offlineMode = false): Promise<SystemDiagnostics> {
  const cpus = os.cpus();
  const totalRamGb = Number((os.totalmem() / 1024 ** 3).toFixed(2));
  const freeRamGb = Number((os.freemem() / 1024 ** 3).toFixed(2));

  const [
    gpu,
    encoders,
    ffmpegBin,
    ffprobeBin,
    piperBin,
    espeakBin,
    whisperBin,
    fasterWhisperBin,
    ollamaBin,
    llamaBin,
    comfyBin,
    opencodeBin,
    tesseractBin,
    gitBin,
  ] = await Promise.all([
    detectGpu(),
    detectFfmpegEncoders(),
    checkBinary('ffmpeg', ['-version']),
    checkBinary('ffprobe', ['-version']),
    checkBinary('piper', ['--help']),
    checkBinary('espeak-ng', ['--version']),
    checkBinary('whisper-cli', ['--help']),
    checkBinary('faster-whisper', ['--help']),
    checkBinary('ollama', ['--version']),
    checkBinary('llama-server', ['--version']),
    checkBinary('comfy', ['--version']),
    checkBinary('opencode', ['--version']),
    checkBinary('tesseract', ['--version']),
    checkBinary('git', ['--version']),
  ]);

  let hardwareProfile: HardwareProfile = 'low-resource';
  if (gpu.detected && gpu.vramMb >= 6000 && totalRamGb >= 16) {
    hardwareProfile = 'high-performance';
  } else if (cpus.length >= 4 && totalRamGb >= 6) {
    hardwareProfile = 'standard';
  }

  const tools: ToolStatus[] = [
    {
      name: 'FFmpeg',
      category: 'video',
      ...ffmpegBin,
      note: ffmpegBin.available
        ? 'Active video, filter, audio & libass subtitle rendering engine'
        : 'Install ffmpeg for video rendering and analysis',
    },
    {
      name: 'FFprobe',
      category: 'video',
      ...ffprobeBin,
      note: ffprobeBin.available
        ? 'Active media stream inspection engine'
        : 'Install ffprobe for metadata probing',
    },
    {
      name: 'Piper TTS',
      category: 'audio',
      ...piperBin,
      note: piperBin.available
        ? 'Local neural TTS ready'
        : 'Optional local neural TTS (install piper binary & voice ONNX)',
    },
    {
      name: 'eSpeak NG',
      category: 'audio',
      ...espeakBin,
      note: espeakBin.available
        ? 'Lightweight local speech synthesis ready'
        : 'Optional lightweight TTS fallback (apt install espeak-ng)',
    },
    {
      name: 'whisper.cpp',
      category: 'subtitles',
      ...whisperBin,
      note: whisperBin.available
        ? 'Local speech recognition ready'
        : 'Optional local transcription (install whisper-cli + GGML weights)',
    },
    {
      name: 'faster-whisper',
      category: 'subtitles',
      ...fasterWhisperBin,
      note: fasterWhisperBin.available
        ? 'CTranslate2 Whisper transcription ready'
        : 'Optional local Whisper backend (pip install faster-whisper)',
    },
    {
      name: 'Ollama',
      category: 'ai-runtime',
      ...ollamaBin,
      note: ollamaBin.available
        ? 'Local LLM runtime binary detected'
        : 'Optional local LLM server (http://127.0.0.1:11434)',
    },
    {
      name: 'llama.cpp',
      category: 'ai-runtime',
      ...llamaBin,
      note: llamaBin.available
        ? 'llama-server local inference binary detected'
        : 'Optional GGUF server (http://127.0.0.1:8080)',
    },
    {
      name: 'ComfyUI',
      category: 'ai-runtime',
      ...comfyBin,
      note: comfyBin.available
        ? 'Local SD/SDXL node graph runner detected'
        : 'Optional local image/video workflow API (http://127.0.0.1:8188)',
    },
    {
      name: 'OpenCode',
      category: 'dev',
      ...opencodeBin,
      note: opencodeBin.available
        ? 'OpenCode CLI ready for workspace automation'
        : 'Optional developer assistant CLI (not required to run studio)',
    },
    {
      name: 'Tesseract OCR',
      category: 'subtitles',
      ...tesseractBin,
      note: tesseractBin.available
        ? 'Frame subtitle OCR available'
        : 'Optional OCR for extracting hardcoded subtitles',
    },
    {
      name: 'Git',
      category: 'dev',
      ...gitBin,
      note: gitBin.available ? 'Version control available' : 'Optional developer tool',
    },
  ];

  return {
    platform: os.platform(),
    arch: os.arch(),
    hostname: os.hostname(),
    cpuModel: cpus[0]?.model || 'Unknown CPU',
    cpuCores: cpus.length,
    totalRamGb,
    freeRamGb,
    workspaceBytes: getDirectorySizeBytes(WORKSPACE_DIR),
    exportsBytes: getDirectorySizeBytes(EXPORTS_DIR),
    gpuDetected: gpu.detected,
    gpuName: gpu.name,
    gpuVramMb: gpu.vramMb,
    hardwareProfile,
    ffmpegEncoders: encoders,
    tools,
    offlineMode,
  };
}
