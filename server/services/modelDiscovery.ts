import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { getDb } from '../core/db';
import { WORKSPACE_DIR } from '../core/paths';

const execFileAsync = promisify(execFile);

export interface DiscoveredProvider {
  id: string;
  name: string;
  endpoint: string;
  isLocal: boolean;
  reachable: boolean;
  authRequired: boolean;
  pricingTier: 'free-local' | 'unverified-remote';
  models: Array<{ name: string; sizeBytes?: number; license: string; note?: string }>;
  error?: string;
}

export interface ModelCatalogEntry {
  id: string;
  name: string;
  provider: string;
  category: string;
  local_path: string;
  size_bytes: number;
  min_ram_gb: number;
  license_name: string;
  is_free_local: number;
  is_installed: number;
  is_default: number;
  status: string;
  metadata_json: string;
  created_at: string;
}

const KNOWN_LOCAL_MODEL_TEMPLATES = [
  {
    name: 'whisper.cpp base.en (GGML)',
    provider: 'whisper.cpp',
    category: 'speech-recognition',
    size_bytes: 147_000_000,
    min_ram_gb: 2,
    license_name: 'MIT',
    downloadHint: 'ggerganov/whisper.cpp ggml-base.en.bin (~147 MB)',
  },
  {
    name: 'Piper TTS en_US-lessac-medium',
    provider: 'piper',
    category: 'voice-synthesis',
    size_bytes: 63_000_000,
    min_ram_gb: 1,
    license_name: 'MIT',
    downloadHint: 'rhasspy/piper-voices en_US lessac medium (~63 MB)',
  },
  {
    name: 'Stable Diffusion XL Base 1.0',
    provider: 'comfyui / diffusers',
    category: 'image-generation',
    size_bytes: 6_940_000_000,
    min_ram_gb: 12,
    license_name: 'CreativeML Open RAIL++-M',
    downloadHint: 'stabilityai/stable-diffusion-xl-base-1.0 (requires user confirmation, ~6.9 GB)',
  },
  {
    name: 'Argos Translate en->he',
    provider: 'argos-translate',
    category: 'translation',
    size_bytes: 185_000_000,
    min_ram_gb: 2,
    license_name: 'MIT / CC0',
    downloadHint: 'argospm install translate-en_he',
  },
];

function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return (
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '::1')
    );
  } catch {
    return false;
  }
}

async function probeLoopbackJson(url: string): Promise<{ ok: boolean; data?: Record<string, unknown>; error?: string }> {
  if (!isLoopbackUrl(url)) {
    return { ok: false, error: 'Blocked non-loopback probe URL for safety' };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1400);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = (await res.json()) as Record<string, unknown>;
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unreachable' };
  } finally {
    clearTimeout(timer);
  }
}

export function scanLocalModelFiles(): Array<{ name: string; path: string; sizeBytes: number }> {
  const modelsDir = path.join(WORKSPACE_DIR, 'models');
  if (!fs.existsSync(modelsDir)) return [];
  const results: Array<{ name: string; path: string; sizeBytes: number }> = [];
  const allowedModelExt = new Set(['.gguf', '.bin', '.onnx', '.safetensors', '.ckpt', '.pt', '.argosmodel']);
  for (const entry of fs.readdirSync(modelsDir, { withFileTypes: true })) {
    if (entry.isFile() && allowedModelExt.has(path.extname(entry.name).toLowerCase())) {
      const fullPath = path.join(modelsDir, entry.name);
      const stat = fs.statSync(fullPath);
      results.push({ name: entry.name, path: fullPath, sizeBytes: stat.size });
    }
  }
  return results;
}

export function ensureModelCatalogSeeded(): void {
  const db = getDb();
  const count = (db.prepare('SELECT COUNT(*) as c FROM ai_models').get() as { c: number }).c;
  if (count > 0) return;

  const now = new Date().toISOString();
  const insert = db.prepare(
    `INSERT INTO ai_models (id, name, provider, category, local_path, size_bytes, min_ram_gb, license_name, is_free_local, is_installed, is_default, status, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 0, 'not-installed', ?, ?)`
  );

  for (const tmpl of KNOWN_LOCAL_MODEL_TEMPLATES) {
    insert.run(
      randomUUID(),
      tmpl.name,
      tmpl.provider,
      tmpl.category,
      '',
      tmpl.size_bytes,
      tmpl.min_ram_gb,
      tmpl.license_name,
      JSON.stringify({ downloadHint: tmpl.downloadHint, requiresUserConfirmation: true }),
      now
    );
  }
}

export async function discoverLocalProviders(offlineMode: boolean): Promise<{
  offlineMode: boolean;
  localFiles: Array<{ name: string; path: string; sizeBytes: number }>;
  providers: DiscoveredProvider[];
  opencode: { installed: boolean; path: string; version: string; configTemplate: Record<string, unknown> };
}> {
  const ollamaUrl = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434';
  const llamaUrl = process.env.LLAMACPP_BASE_URL || 'http://127.0.0.1:8080';
  const comfyUrl = process.env.COMFYUI_BASE_URL || 'http://127.0.0.1:8188';

  const [ollamaProbe, llamaProbe, comfyProbe] = await Promise.all([
    probeLoopbackJson(`${ollamaUrl.replace(/\/$/, '')}/api/tags`),
    probeLoopbackJson(`${llamaUrl.replace(/\/$/, '')}/v1/models`),
    probeLoopbackJson(`${comfyUrl.replace(/\/$/, '')}/system_stats`),
  ]);

  let opencodeInstalled = false;
  let opencodePath = '';
  let opencodeVersion = '';
  try {
    const { stdout } = await execFileAsync('which', ['opencode'], { timeout: 1500 });
    opencodePath = stdout.trim();
    opencodeInstalled = Boolean(opencodePath);
    if (opencodeInstalled) {
      const ver = await execFileAsync(opencodePath, ['--version'], { timeout: 2000 });
      opencodeVersion = (ver.stdout || '').trim().split('\n')[0] || 'detected';
    }
  } catch {
    opencodeInstalled = false;
  }

  const ollamaModels = Array.isArray(ollamaProbe.data?.models)
    ? (ollamaProbe.data?.models as Array<Record<string, unknown>>).map((m) => ({
        name: String(m.name || 'ollama-model'),
        sizeBytes: Number(m.size || 0),
        license: 'Inspect Ollama Modelfile license',
      }))
    : [];

  const providers: DiscoveredProvider[] = [
    {
      id: 'ollama',
      name: 'Ollama (Local Runtime)',
      endpoint: ollamaUrl,
      isLocal: true,
      reachable: ollamaProbe.ok,
      authRequired: false,
      pricingTier: 'free-local',
      models: ollamaModels,
      error: ollamaProbe.ok ? undefined : 'Local Ollama daemon not running on 127.0.0.1:11434',
    },
    {
      id: 'llamacpp',
      name: 'llama.cpp Server (GGUF)',
      endpoint: llamaUrl,
      isLocal: true,
      reachable: llamaProbe.ok,
      authRequired: false,
      pricingTier: 'free-local',
      models: Array.isArray(llamaProbe.data?.data)
        ? (llamaProbe.data?.data as Array<Record<string, unknown>>).map((m) => ({
            name: String(m.id || 'gguf-model'),
            license: 'Check GGUF repository weights license',
          }))
        : [],
      error: llamaProbe.ok ? undefined : 'llama-server not running on 127.0.0.1:8080',
    },
    {
      id: 'comfyui',
      name: 'ComfyUI (Local Image/Video Workflows)',
      endpoint: comfyUrl,
      isLocal: true,
      reachable: comfyProbe.ok,
      authRequired: false,
      pricingTier: 'free-local',
      models: [],
      error: comfyProbe.ok ? undefined : 'ComfyUI API not running on 127.0.0.1:8188',
    },
  ];

  const opencodeTemplate = {
    $schema: 'https://opencode.ai/config.json',
    provider: {
      ollama: {
        npm: '@ai-sdk/openai-compatible',
        name: 'Ollama Local',
        options: { baseURL: `${ollamaUrl.replace(/\/$/, '')}/v1` },
      },
    },
    offline_mode: offlineMode,
    studio_workspace: WORKSPACE_DIR,
  };

  return {
    offlineMode,
    localFiles: scanLocalModelFiles(),
    providers,
    opencode: {
      installed: opencodeInstalled,
      path: opencodePath,
      version: opencodeVersion,
      configTemplate: opencodeTemplate,
    },
  };
}
