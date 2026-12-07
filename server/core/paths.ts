import fs from 'node:fs';
import path from 'node:path';

export const ROOT_DIR = process.cwd();
export const WORKSPACE_DIR = path.resolve(ROOT_DIR, 'workspace');
export const EXPORTS_DIR = path.resolve(ROOT_DIR, 'exports');

export const WORKSPACE_SUBDIRS = [
  'projects',
  'media',
  'assets',
  'models',
  'cache',
  'temporary',
  'analysis',
  'subtitles',
  'backups',
] as const;

export const EXPORT_SUBDIRS = [
  'video',
  'audio',
  'images',
  'subtitles',
  'shorts',
] as const;

export const ALLOWED_MEDIA_EXTENSIONS = new Set([
  '.mp4',
  '.mkv',
  '.mov',
  '.avi',
  '.webm',
  '.mpeg',
  '.mpg',
  '.mp3',
  '.wav',
  '.flac',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

export function ensureStudioDirectories(): void {
  if (!fs.existsSync(WORKSPACE_DIR)) {
    fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
  }
  for (const sub of WORKSPACE_SUBDIRS) {
    const dir = path.join(WORKSPACE_DIR, sub);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  if (!fs.existsSync(EXPORTS_DIR)) {
    fs.mkdirSync(EXPORTS_DIR, { recursive: true });
  }
  for (const sub of EXPORT_SUBDIRS) {
    const dir = path.join(EXPORTS_DIR, sub);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName || 'file');
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return cleaned.length > 0 ? cleaned.slice(0, 180) : 'media_file';
}

export function resolveSafePath(baseDir: string, untrustedRelative: string): string {
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, untrustedRelative);
  if (resolved !== normalizedBase && !resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error(`Path traversal blocked: ${untrustedRelative}`);
  }
  return resolved;
}

export function getDirectorySizeBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += getDirectorySizeBytes(fullPath);
    } else if (entry.isFile()) {
      try {
        total += fs.statSync(fullPath).size;
      } catch {
        // Ignore transient temp files
      }
    }
  }
  return total;
}

export function classifyMediaType(extOrMime: string): 'video' | 'audio' | 'image' | 'unknown' {
  const lower = extOrMime.toLowerCase();
  if (
    lower.includes('video') ||
    ['.mp4', '.mkv', '.mov', '.avi', '.webm', '.mpeg', '.mpg'].includes(lower)
  ) {
    return 'video';
  }
  if (lower.includes('audio') || ['.mp3', '.wav', '.flac'].includes(lower)) {
    return 'audio';
  }
  if (lower.includes('image') || ['.png', '.jpg', '.jpeg', '.webp'].includes(lower)) {
    return 'image';
  }
  return 'unknown';
}

export function toPublicWorkspaceUrl(absPath: string): string {
  const resolved = path.resolve(absPath);
  if (resolved.startsWith(WORKSPACE_DIR + path.sep)) {
    const rel = path.relative(WORKSPACE_DIR, resolved).split(path.sep).join('/');
    return `/studio-files/workspace/${rel}`;
  }
  if (resolved.startsWith(EXPORTS_DIR + path.sep)) {
    const rel = path.relative(EXPORTS_DIR, resolved).split(path.sep).join('/');
    return `/studio-files/exports/${rel}`;
  }
  return '';
}
