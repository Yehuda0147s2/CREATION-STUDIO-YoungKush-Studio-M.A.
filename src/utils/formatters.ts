export function formatTimecode(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const hours = Math.floor(safe / 3600000);
  const mins = Math.floor((safe % 3600000) / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export function formatSeconds(sec: number): string {
  return formatTimecode(Math.round((sec || 0) * 1000));
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatBitrate(bps: number): string {
  if (!bps || bps <= 0) return '—';
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(2)} Mbps`;
  return `${Math.round(bps / 1000)} kbps`;
}

export function detectBidiDir(text: string): 'rtl' | 'ltr' {
  if (/[\u0590-\u05FF\u0600-\u06FF]/.test(text)) {
    return 'rtl';
  }
  return 'ltr';
}

export function computeTimelineDurationMs(
  tracks: Array<{ clips: Array<{ startMs: number; durationMs: number }> }>
): number {
  let maxEnd = 0;
  for (const t of tracks) {
    for (const c of t.clips) {
      const end = (c.startMs || 0) + (c.durationMs || 0);
      if (end > maxEnd) maxEnd = end;
    }
  }
  return maxEnd;
}
