import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface MediaProbeResult {
  duration: number;
  width: number;
  height: number;
  fps: number;
  codec: string;
  bitrate: number;
  audioStreams: number;
  subtitleStreams: number;
  aspectRatio: string;
  fileSize: number;
  rawStreams: unknown[];
}

export interface DetectedScene {
  index: number;
  startTime: number;
  endTime: number;
  duration: number;
  confidence: number;
  thumbnailPath: string;
  observation: string;
  motionEstimate: 'low' | 'moderate' | 'high';
}

export interface VideoAnalysisOutput {
  duration: number;
  sceneCount: number;
  shotCount: number;
  avgBrightness: number;
  integratedLufs: number;
  silenceRegions: Array<{ start: number; end: number; duration: number }>;
  scenes: DetectedScene[];
  shots: Array<{ id: string; sceneIndex: number; startTime: number; endTime: number; pacing: string }>;
  contactSheetPath: string;
  warnings: string[];
  summaryText: string;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

function computeAspectRatio(w: number, h: number): string {
  if (!w || !h) return 'unknown';
  const g = gcd(w, h);
  const rw = Math.round(w / g);
  const rh = Math.round(h / g);
  if (rw === 16 && rh === 9) return '16:9';
  if (rw === 9 && rh === 16) return '9:16';
  if (rw === 1 && rh === 1) return '1:1';
  if (rw === 4 && rh === 3) return '4:3';
  return `${rw}:${rh}`;
}

function parseFps(rateStr?: string): number {
  if (!rateStr) return 0;
  const parts = rateStr.split('/');
  if (parts.length === 2) {
    const num = Number.parseFloat(parts[0]);
    const den = Number.parseFloat(parts[1]);
    if (den > 0) return Number((num / den).toFixed(2));
  }
  const val = Number.parseFloat(rateStr);
  return Number.isFinite(val) ? Number(val.toFixed(2)) : 0;
}

export async function probeMedia(filePath: string): Promise<MediaProbeResult> {
  const stat = fs.statSync(filePath);
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      { timeout: 15000 }
    );
    const parsed = JSON.parse(stdout || '{}');
    const streams: Array<Record<string, unknown>> = Array.isArray(parsed.streams) ? parsed.streams : [];
    const format: Record<string, unknown> = parsed.format || {};

    const videoStream = streams.find((s) => s.codec_type === 'video');
    const audioStreams = streams.filter((s) => s.codec_type === 'audio').length;
    const subtitleStreams = streams.filter((s) => s.codec_type === 'subtitle').length;

    const width = Number(videoStream?.width || 0);
    const height = Number(videoStream?.height || 0);
    const fps = parseFps(String(videoStream?.r_frame_rate || videoStream?.avg_frame_rate || '0'));
    const duration = Number.parseFloat(String(format.duration || videoStream?.duration || '0')) || 0;
    const bitrate = Number.parseInt(String(format.bit_rate || videoStream?.bit_rate || '0'), 10) || 0;
    const codec = String(videoStream?.codec_name || streams[0]?.codec_name || 'unknown');

    return {
      duration: Number(duration.toFixed(2)),
      width,
      height,
      fps,
      codec,
      bitrate,
      audioStreams,
      subtitleStreams,
      aspectRatio: width && height ? computeAspectRatio(width, height) : 'audio',
      fileSize: stat.size,
      rawStreams: streams,
    };
  } catch {
    return {
      duration: 0,
      width: 0,
      height: 0,
      fps: 0,
      codec: 'unknown',
      bitrate: 0,
      audioStreams: 0,
      subtitleStreams: 0,
      aspectRatio: 'unknown',
      fileSize: stat.size,
      rawStreams: [],
    };
  }
}

export async function generateThumbnail(
  filePath: string,
  outPath: string,
  timestampSec = 0.5,
  mediaType: 'video' | 'image' | 'audio' = 'video'
): Promise<boolean> {
  if (mediaType === 'audio') return false;
  try {
    const args =
      mediaType === 'image'
        ? ['-y', '-i', filePath, '-vf', 'scale=480:-2', '-frames:v', '1', outPath]
        : [
            '-y',
            '-ss',
            String(Math.max(0, timestampSec)),
            '-i',
            filePath,
            '-vf',
            'scale=480:-2',
            '-frames:v',
            '1',
            outPath,
          ];
    await execFileAsync('ffmpeg', args, { timeout: 15000 });
    return fs.existsSync(outPath);
  } catch {
    return false;
  }
}

export async function generateContactSheet(
  videoPath: string,
  outPath: string,
  duration: number
): Promise<boolean> {
  try {
    const interval = Math.max(0.5, duration / 6);
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        videoPath,
        '-vf',
        `fps=1/${interval.toFixed(2)},scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:(ow-iw)/2:(oh-ih)/2,tile=3x2`,
        '-frames:v',
        '1',
        outPath,
      ],
      { timeout: 25000 }
    );
    return fs.existsSync(outPath);
  } catch {
    return false;
  }
}

export async function analyzeVideo(
  videoPath: string,
  outDir: string,
  assetId: string
): Promise<VideoAnalysisOutput> {
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }
  const probe = await probeMedia(videoPath);
  const duration = Math.max(0.5, probe.duration || 4);
  const warnings: string[] = [];

  // 1. Scene detection using FFmpeg select + showinfo
  const sceneTimestamps: number[] = [0];
  try {
    const { stderr } = await execFileAsync(
      'ffmpeg',
      ['-i', videoPath, '-vf', "select='gt(scene,0.22)',showinfo", '-f', 'null', '-'],
      { timeout: 30000, maxBuffer: 4 * 1024 * 1024 }
    );
    const ptsMatches = stderr.matchAll(/pts_time:([0-9.]+)/g);
    for (const m of ptsMatches) {
      const t = Number.parseFloat(m[1]);
      if (Number.isFinite(t) && t > 0.4 && t < duration - 0.3) {
        if (t - sceneTimestamps[sceneTimestamps.length - 1] >= 0.7) {
          sceneTimestamps.push(Number(t.toFixed(2)));
        }
      }
    }
  } catch {
    warnings.push('FFmpeg scene filter did not emit cut points; falling back to uniform chapter segments.');
  }

  // Ensure at least 2 visual intervals for single-shot clips
  if (sceneTimestamps.length === 1 && duration >= 2.5) {
    const step = Number((duration / Math.min(4, Math.max(2, Math.floor(duration / 2)))).toFixed(2));
    for (let t = step; t < duration - 0.4; t += step) {
      sceneTimestamps.push(Number(t.toFixed(2)));
    }
    warnings.push('No hard cut exceeded scene threshold 0.22; timeline divided into estimated visual segments.');
  }

  // 2. Brightness & signal stats estimate
  let avgBrightness = 0.42;
  try {
    const { stderr } = await execFileAsync(
      'ffmpeg',
      ['-i', videoPath, '-vf', 'fps=2,signalstats,metadata=print:file=-', '-f', 'null', '-'],
      { timeout: 20000, maxBuffer: 4 * 1024 * 1024 }
    );
    const yMatches = [...stderr.matchAll(/lavfi\.signalstats\.YAVG=([0-9.]+)/g)];
    if (yMatches.length > 0) {
      const sum = yMatches.reduce((acc, m) => acc + Number.parseFloat(m[1]), 0);
      avgBrightness = Number((sum / yMatches.length / 255).toFixed(3));
    }
  } catch {
    warnings.push('Could not extract frame luma statistics; brightness reported as estimate.');
  }

  // 3. Audio loudness & silence detection (if audio stream present)
  let integratedLufs = -23.0;
  const silenceRegions: Array<{ start: number; end: number; duration: number }> = [];
  if (probe.audioStreams > 0) {
    try {
      const { stderr } = await execFileAsync(
        'ffmpeg',
        ['-i', videoPath, '-af', 'silencedetect=noise=-35dB:d=0.4,ebur128=framelog=quiet', '-f', 'null', '-'],
        { timeout: 25000, maxBuffer: 4 * 1024 * 1024 }
      );
      const lufsMatch = stderr.match(/I:\s*(-?[0-9.]+)\s*LUFS/);
      if (lufsMatch) {
        integratedLufs = Number.parseFloat(lufsMatch[1]);
      }
      const starts = [...stderr.matchAll(/silence_start:\s*([0-9.]+)/g)].map((m) => Number.parseFloat(m[1]));
      const ends = [...stderr.matchAll(/silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/g)];
      for (let i = 0; i < ends.length; i++) {
        silenceRegions.push({
          start: starts[i] ?? 0,
          end: Number.parseFloat(ends[i][1]),
          duration: Number.parseFloat(ends[i][2]),
        });
      }
    } catch {
      warnings.push('Audio loudness/silence pass encountered an FFmpeg filter warning.');
    }
  } else {
    warnings.push('Source asset contains no audio stream; loudness and speech-region estimates omitted.');
  }

  // 4. Extract representative thumbnails per scene and build shots
  const scenes: DetectedScene[] = [];
  const shots: Array<{ id: string; sceneIndex: number; startTime: number; endTime: number; pacing: string }> = [];

  for (let i = 0; i < sceneTimestamps.length; i++) {
    const startTime = sceneTimestamps[i];
    const endTime = i + 1 < sceneTimestamps.length ? sceneTimestamps[i + 1] : duration;
    const segDur = Number(Math.max(0.2, endTime - startTime).toFixed(2));
    const midPoint = Number((startTime + segDur * 0.45).toFixed(2));
    const thumbFile = path.join(outDir, `${assetId}_scene_${i + 1}.jpg`);
    await generateThumbnail(videoPath, thumbFile, midPoint, 'video');

    const motionEstimate: 'low' | 'moderate' | 'high' =
      segDur < 2.0 ? 'high' : segDur < 4.5 ? 'moderate' : 'low';
    const confidence = sceneTimestamps.length > 1 && warnings.length === 0 ? 0.86 : 0.64;

    scenes.push({
      index: i + 1,
      startTime,
      endTime: Number(endTime.toFixed(2)),
      duration: segDur,
      confidence,
      thumbnailPath: fs.existsSync(thumbFile) ? thumbFile : '',
      observation: `Estimated scene ${i + 1} (${probe.width}x${probe.height}, brightness ${Math.round(avgBrightness * 100)}%). Visual subject classification requires an optional local vision model.`,
      motionEstimate,
    });

    shots.push({
      id: `shot_${i + 1}`,
      sceneIndex: i + 1,
      startTime,
      endTime: Number(endTime.toFixed(2)),
      pacing: segDur < 2.2 ? 'fast-cut' : segDur < 5.0 ? 'medium' : 'deliberate',
    });
  }

  // 5. Contact sheet
  const contactSheetPath = path.join(outDir, `${assetId}_contact_sheet.jpg`);
  await generateContactSheet(videoPath, contactSheetPath, duration);

  const summaryText = [
    `Video Intelligence Report — ${path.basename(videoPath)}`,
    `Resolution: ${probe.width}x${probe.height} (${probe.aspectRatio}) · ${probe.fps} FPS · Codec: ${probe.codec}`,
    `Duration: ${duration.toFixed(2)}s · Detected Scenes: ${scenes.length} · Avg Luma: ${Math.round(avgBrightness * 100)}%`,
    probe.audioStreams > 0
      ? `Audio: ${probe.audioStreams} stream(s) · Integrated Loudness: ${integratedLufs.toFixed(1)} LUFS · Silence regions: ${silenceRegions.length}`
      : 'Audio: None',
    warnings.length > 0 ? `Notes: ${warnings.join(' | ')}` : 'Notes: Clean FFmpeg visual + audio pass.',
  ].join('\n');

  return {
    duration,
    sceneCount: scenes.length,
    shotCount: shots.length,
    avgBrightness,
    integratedLufs,
    silenceRegions,
    scenes,
    shots,
    contactSheetPath: fs.existsSync(contactSheetPath) ? contactSheetPath : '',
    warnings,
    summaryText,
  };
}

export async function createVideoFromImages(
  imagePaths: string[],
  outPath: string,
  options: {
    width?: number;
    height?: number;
    fps?: number;
    secondsPerImage?: number;
    withAudioBed?: boolean;
    kineticZoom?: boolean;
  } = {}
): Promise<void> {
  const validImages = imagePaths.filter((p) => fs.existsSync(p));
  if (validImages.length === 0) {
    throw new Error('No valid source images available for video synthesis');
  }
  const width = options.width ?? 1280;
  const height = options.height ?? 720;
  const fps = options.fps ?? 24;
  const secs = options.secondsPerImage ?? 2.5;
  const framesPerClip = Math.max(12, Math.round(secs * fps));
  const useZoom = options.kineticZoom !== false;

  const inputs: string[] = [];
  const filters: string[] = [];
  for (let i = 0; i < validImages.length; i++) {
    if (useZoom) {
      // Feed single still frame into zoompan; zoompan outputs exact framesPerClip frames
      inputs.push('-i', validImages[i]);
      filters.push(
        `[${i}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},zoompan=z='min(zoom+0.001,1.1)':d=${framesPerClip}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=${fps},setsar=1[v${i}]`
      );
    } else {
      inputs.push('-loop', '1', '-t', String(secs), '-i', validImages[i]);
      filters.push(
        `[${i}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=${fps},setsar=1[v${i}]`
      );
    }
  }

  const totalDur = validImages.length * secs;
  const concatInputs = validImages.map((_, i) => `[v${i}]`).join('');
  let filterComplex = `${filters.join(';')};${concatInputs}concat=n=${validImages.length}:v=1:a=0[vout]`;

  const args: string[] = ['-y', ...inputs];
  if (options.withAudioBed !== false) {
    args.push('-f', 'lavfi', '-t', String(totalDur), '-i', 'sine=frequency=220:sample_rate=44100');
    const audioIdx = validImages.length;
    filterComplex += `;[${audioIdx}:a]volume=0.06,afade=t=in:st=0:d=0.4,afade=t=out:st=${Math.max(0, totalDur - 0.5).toFixed(2)}:d=0.5[aout]`;
    args.push('-filter_complex', filterComplex, '-map', '[vout]', '-map', '[aout]');
    args.push('-c:a', 'aac', '-b:a', '128k');
  } else {
    args.push('-filter_complex', filterComplex, '-map', '[vout]');
  }

  const tmpOutPath = `${outPath}.tmp.mp4`;
  args.push('-c:v', 'libx264', '-crf', '24', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', tmpOutPath);
  await execFileAsync('ffmpeg', args, { timeout: 60000 });
  fs.renameSync(tmpOutPath, outPath);
}

export async function synthesizeLocalAudio(
  outPath: string,
  options: {
    text: string;
    durationSec?: number;
    voiceBackend?: 'auto' | 'espeak-ng' | 'piper' | 'tone-bed';
    speed?: number;
  }
): Promise<{ engineUsed: string; warning?: string }> {
  const dur = Math.max(1.5, Math.min(30, options.durationSec ?? Math.max(2, options.text.split(/\s+/).length * 0.45)));

  // Try espeak-ng if requested or auto and available
  if (options.voiceBackend === 'espeak-ng' || options.voiceBackend === 'auto') {
    try {
      await execFileAsync('which', ['espeak-ng'], { timeout: 1500 });
      const speedWpm = Math.round(165 * (options.speed ?? 1.0));
      await execFileAsync(
        'espeak-ng',
        ['-s', String(speedWpm), '-w', outPath, options.text.slice(0, 1000)],
        { timeout: 15000 }
      );
      if (fs.existsSync(outPath)) {
        return { engineUsed: 'espeak-ng' };
      }
    } catch {
      if (options.voiceBackend === 'espeak-ng') {
        throw new Error('espeak-ng is not installed on this system');
      }
    }
  }

  // Honest fallback: clean ambient cue audio track via FFmpeg (not fake speech)
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-f',
      'lavfi',
      '-t',
      String(dur.toFixed(2)),
      '-i',
      'sine=frequency=261.63:sample_rate=44100',
      '-af',
      `volume=0.14,afade=t=in:st=0:d=0.25,afade=t=out:st=${Math.max(0.2, dur - 0.3).toFixed(2)}:d=0.3`,
      outPath,
    ],
    { timeout: 15000 }
  );

  return {
    engineUsed: 'ffmpeg-cue-bed',
    warning:
      'Neither Piper TTS nor eSpeak NG is installed locally. Generated a timed cue-track audio placeholder rather than spoken voice; install Piper TTS or eSpeak NG for local speech synthesis.',
  };
}

export interface TimelineClipRenderInput {
  filePath: string;
  mediaType: 'video' | 'image' | 'audio';
  trimStartSec: number;
  durationSec: number;
  volume: number;
  speed: number;
}

export interface RenderJobOptions {
  clips: TimelineClipRenderInput[];
  outPath: string;
  width: number;
  height: number;
  fps: number;
  codec: 'h264' | 'h265' | 'vp9' | 'prores';
  crf: number;
  assSubtitlePath?: string;
  onProgress?: (pct: number, message: string) => void;
  signal?: AbortSignal;
}

export async function renderTimelineToVideo(opts: RenderJobOptions): Promise<void> {
  const validClips = opts.clips.filter((c) => c.mediaType !== 'audio' && fs.existsSync(c.filePath));
  if (validClips.length === 0) {
    throw new Error('Timeline has no valid visual clips to render');
  }

  const totalDurationSec = validClips.reduce((acc, c) => acc + Math.max(0.5, c.durationSec / (c.speed || 1)), 0);
  const args: string[] = ['-y'];
  const vFilters: string[] = [];
  const aFilters: string[] = [];

  for (let i = 0; i < validClips.length; i++) {
    const clip = validClips[i];
    const effectiveDur = Math.max(0.5, clip.durationSec / (clip.speed || 1));
    if (clip.mediaType === 'image') {
      args.push('-loop', '1', '-t', String(effectiveDur.toFixed(2)), '-i', clip.filePath);
    } else {
      args.push('-ss', String(Math.max(0, clip.trimStartSec).toFixed(2)), '-t', String(clip.durationSec.toFixed(2)), '-i', clip.filePath);
    }

    const setpts = clip.speed && clip.speed !== 1 ? `,setpts=${(1 / clip.speed).toFixed(3)}*PTS` : '';
    vFilters.push(
      `[${i}:v]scale=${opts.width}:${opts.height}:force_original_aspect_ratio=decrease,pad=${opts.width}:${opts.height}:(ow-iw)/2:(oh-ih)/2,fps=${opts.fps},setsar=1${setpts}[v${i}]`
    );

    // Safe silent audio fallback per visual clip via anullsrc if clip has no audio, or probe check
    const probe = await probeMedia(clip.filePath);
    if (probe.audioStreams > 0 && clip.mediaType === 'video') {
      const tempo = clip.speed >= 0.5 && clip.speed <= 2.0 && clip.speed !== 1 ? `,atempo=${clip.speed.toFixed(2)}` : '';
      aFilters.push(`[${i}:a]volume=${clip.volume.toFixed(2)}${tempo}[a${i}]`);
    } else {
      // Generate matching silence for image or silent video clip
      vFilters.push(`anullsrc=channel_layout=stereo:sample_rate=44100:duration=${effectiveDur.toFixed(2)}[a${i}]`);
    }
  }

  const vConcat = validClips.map((_, i) => `[v${i}]`).join('');
  const aConcat = validClips.map((_, i) => `[a${i}]`).join('');

  let filterGraph = [...vFilters, ...aFilters].join(';');
  filterGraph += `;${vConcat}concat=n=${validClips.length}:v=1:a=0[vbase]`;
  filterGraph += `;${aConcat}concat=n=${validClips.length}:v=0:a=1[aout]`;

  if (opts.assSubtitlePath && fs.existsSync(opts.assSubtitlePath)) {
    const escapedAss = opts.assSubtitlePath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
    filterGraph += `;[vbase]ass='${escapedAss}'[vout]`;
  } else {
    filterGraph += `;[vbase]null[vout]`;
  }

  args.push('-filter_complex', filterGraph, '-map', '[vout]', '-map', '[aout]');

  if (opts.codec === 'h265') {
    args.push('-c:v', 'libx265', '-crf', String(opts.crf), '-preset', 'medium', '-pix_fmt', 'yuv420p');
  } else if (opts.codec === 'vp9') {
    args.push('-c:v', 'libvpx-vp9', '-crf', String(opts.crf), '-b:v', '0', '-pix_fmt', 'yuv420p');
  } else if (opts.codec === 'prores') {
    args.push('-c:v', 'prores_ks', '-profile:v', '2', '-pix_fmt', 'yuv422p10le');
  } else {
    args.push('-c:v', 'libx264', '-crf', String(opts.crf), '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart');
  }

  if (opts.codec === 'vp9') {
    args.push('-c:a', 'libopus', '-b:a', '160k');
  } else if (opts.codec === 'prores') {
    args.push('-c:a', 'pcm_s16le');
  } else {
    args.push('-c:a', 'aac', '-b:a', '192k');
  }

  args.push('-progress', 'pipe:1', '-nostats', opts.outPath);

  await runFfmpegWithProgress(args, totalDurationSec, opts.onProgress, opts.signal);
}

export async function renderShortClip(opts: {
  sourcePath: string;
  outPath: string;
  startTimeSec: number;
  durationSec: number;
  targetFormat: '9:16' | '1:1' | '16:9';
  cropXPercent: number; // 0..100 horizontal focal point
  assSubtitlePath?: string;
  onProgress?: (pct: number, msg: string) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const probe = await probeMedia(opts.sourcePath);
  const srcW = probe.width || 1920;
  const srcH = probe.height || 1080;

  let outW = 1080;
  let outH = 1920;
  if (opts.targetFormat === '1:1') {
    outW = 1080;
    outH = 1080;
  } else if (opts.targetFormat === '16:9') {
    outW = 1920;
    outH = 1080;
  }

  const targetRatio = outW / outH;
  let cropW = srcW;
  let cropH = srcH;
  if (srcW / srcH > targetRatio) {
    cropH = srcH;
    cropW = Math.round(srcH * targetRatio);
  } else {
    cropW = srcW;
    cropH = Math.round(srcW / targetRatio);
  }
  const maxOffsetX = Math.max(0, srcW - cropW);
  const offsetX = Math.round((Math.max(0, Math.min(100, opts.cropXPercent)) / 100) * maxOffsetX);
  const offsetY = Math.round(Math.max(0, srcH - cropH) / 2);

  let vf = `crop=${cropW}:${cropH}:${offsetX}:${offsetY},scale=${outW}:${outH},setsar=1`;
  if (opts.assSubtitlePath && fs.existsSync(opts.assSubtitlePath)) {
    const escapedAss = opts.assSubtitlePath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
    vf += `,ass='${escapedAss}'`;
  }

  const args = [
    '-y',
    '-ss',
    String(Math.max(0, opts.startTimeSec).toFixed(2)),
    '-t',
    String(Math.max(0.5, opts.durationSec).toFixed(2)),
    '-i',
    opts.sourcePath,
    '-vf',
    vf,
    '-c:v',
    'libx264',
    '-crf',
    '19',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-movflags',
    '+faststart',
    '-progress',
    'pipe:1',
    '-nostats',
    opts.outPath,
  ];

  await runFfmpegWithProgress(args, opts.durationSec, opts.onProgress, opts.signal);
}

function runFfmpegWithProgress(
  args: string[],
  expectedDurationSec: number,
  onProgress?: (pct: number, msg: string) => void,
  signal?: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderrBuf = '';

    const onAbort = () => {
      proc.kill('SIGTERM');
      reject(new Error('Job cancelled by user'));
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    proc.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      const timeMatch = text.match(/out_time_us=(\d+)/);
      if (timeMatch && onProgress) {
        const outSec = Number.parseInt(timeMatch[1], 10) / 1_000_000;
        const pct = Math.min(99, Math.max(2, Math.round((outSec / Math.max(0.5, expectedDurationSec)) * 100)));
        onProgress(pct, `Rendering ${outSec.toFixed(1)}s / ${expectedDurationSec.toFixed(1)}s`);
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString('utf-8');
      if (stderrBuf.length > 12000) {
        stderrBuf = stderrBuf.slice(-8000);
      }
    });

    proc.on('close', (code) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      if (code === 0) {
        onProgress?.(100, 'Completed');
        resolve();
      } else {
        reject(new Error(`FFmpeg exited with code ${code}: ${stderrBuf.slice(-400)}`));
      }
    });

    proc.on('error', (err) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      reject(err);
    });
  });
}
