import { randomUUID } from 'node:crypto';
import express, { Request, Response } from 'express';
import fs from 'node:fs';
import multer from 'multer';
import path from 'node:path';
import { getDb } from '../core/db';
import { detectSystemDiagnostics } from '../core/hardware';
import {
  ALLOWED_MEDIA_EXTENSIONS,
  EXPORTS_DIR,
  WORKSPACE_DIR,
  classifyMediaType,
  resolveSafePath,
  sanitizeFilename,
  toPublicWorkspaceUrl,
} from '../core/paths';
import {
  analyzeVideo,
  createVideoFromImages,
  generateThumbnail,
  probeMedia,
  renderShortClip,
  renderTimelineToVideo,
  synthesizeLocalAudio,
} from '../services/ffmpegEngine';
import { jobManager } from '../services/jobManager';
import { discoverLocalProviders } from '../services/modelDiscovery';
import {
  DEFAULT_SUBTITLE_STYLE,
  parseSrtOrVtt,
  serializeToAss,
  serializeToSrt,
  serializeToVtt,
  translateSegmentLocal,
} from '../services/subtitles';

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const dest = path.join(WORKSPACE_DIR, 'media');
    if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
    cb(null, dest);
  },
  filename: (_req, file, cb) => {
    const safe = sanitizeFilename(file.originalname);
    const ext = path.extname(safe).toLowerCase();
    const stem = path.basename(safe, ext);
    cb(null, `${stem}_${Date.now()}${ext}`);
  },
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 500 * 1024 * 1024 }, // 500MB per file cap
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_MEDIA_EXTENSIONS.has(ext)) {
      cb(new Error(`Unsupported media file extension: ${ext}`));
      return;
    }
    cb(null, true);
  },
});

function getSettingValue<T>(key: string, fallback: T): T {
  const db = getDb();
  const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get(key) as
    | { value_json: string }
    | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return fallback;
  }
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // Health & API Reference
  router.get('/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'creation-studio', brand: 'YoungKush Studio M.A.' });
  });

  router.get('/docs', (_req: Request, res: Response) => {
    res.json({
      title: 'CREATION STUDIO REST API — YoungKush Studio M.A.',
      version: '1.0.0',
      endpoints: [
        'GET /api/system/diagnostics',
        'GET/PUT /api/settings',
        'GET/POST /api/projects, PATCH/DELETE /api/projects/:id, POST /api/projects/:id/duplicate, POST /api/projects/:id/backup',
        'GET /api/media, POST /api/media/upload, POST /api/media/generate-sample, PATCH/DELETE /api/media/:id',
        'GET /api/analysis, POST /api/analysis/run',
        'GET /api/remaker, POST /api/remaker/generate, PATCH /api/remaker/:id, POST /api/remaker/:id/apply-timeline',
        'POST /api/production/video-fallback, POST /api/production/voice',
        'GET/POST /api/subtitles/tracks, POST /api/subtitles/tracks/:id/segments, PATCH/DELETE /api/subtitles/segments/:segId, POST /api/subtitles/tracks/:id/translate, POST /api/subtitles/tracks/:id/import, GET /api/subtitles/tracks/:id/export',
        'GET /api/editor/timelines, PUT /api/editor/timelines/:id',
        'POST /api/render/start, GET /api/exports, DELETE /api/exports/:id',
        'POST /api/shorts/candidates, POST /api/shorts/render',
        'GET /api/models/discover, POST /api/models/register, POST /api/models/:id/default, DELETE /api/models/:id',
        'GET /api/opencode/status, POST /api/opencode/write-config',
        'GET/POST /api/automation/workflows, POST /api/automation/workflows/:id/run, GET /api/automation/runs',
        'GET /api/jobs, GET /api/jobs/stream, POST /api/jobs/:id/cancel',
      ],
    });
  });

  // System Diagnostics & Settings
  router.get('/system/diagnostics', async (_req: Request, res: Response) => {
    try {
      const offline = getSettingValue<boolean>('offlineMode', false);
      const diag = await detectSystemDiagnostics(offline);
      res.json(diag);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Diagnostics failed' });
    }
  });

  router.get('/settings', (_req: Request, res: Response) => {
    const db = getDb();
    const rows = db.prepare('SELECT key, value_json FROM settings').all() as Array<{
      key: string;
      value_json: string;
    }>;
    const out: Record<string, unknown> = {};
    for (const r of rows) {
      try {
        out[r.key] = JSON.parse(r.value_json);
      } catch {
        out[r.key] = r.value_json;
      }
    }
    res.json(out);
  });

  router.put('/settings', (req: Request, res: Response) => {
    const db = getDb();
    const body = req.body as Record<string, unknown>;
    const now = new Date().toISOString();
    const upsert = db.prepare(
      `INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    );
    for (const [k, v] of Object.entries(body || {})) {
      if (/^[a-zA-Z0-9_.-]{1,64}$/.test(k)) {
        upsert.run(k, JSON.stringify(v), now);
      }
    }
    res.json({ ok: true });
  });

  // Projects CRUD + Duplicate + Backup
  router.get('/projects', (_req: Request, res: Response) => {
    const db = getDb();
    const projects = db.prepare('SELECT * FROM projects ORDER BY updated_at DESC').all();
    res.json(projects);
  });

  router.post('/projects', (req: Request, res: Response) => {
    const db = getDb();
    const { name, description, target_fps, target_width, target_height, aspect_ratio } = req.body || {};
    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Project name is required' });
      return;
    }
    const id = `proj_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const fps = Number(target_fps) || 30;
    const width = Number(target_width) || 1920;
    const height = Number(target_height) || 1080;
    const ratio = String(aspect_ratio || '16:9');

    db.prepare(
      `INSERT INTO projects (id, name, description, status, target_fps, target_width, target_height, aspect_ratio, created_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?, ?)`
    ).run(id, name.trim(), String(description || ''), fps, width, height, ratio, now, now);

    // Initialize empty timeline for the new project
    db.prepare(
      `INSERT INTO timelines (id, project_id, name, fps, width, height, tracks_json, duration_ms, updated_at)
       VALUES (?, ?, 'Main Sequence', ?, ?, ?, ?, 0, ?)`
    ).run(
      `tl_${randomUUID().slice(0, 8)}`,
      id,
      fps,
      width,
      height,
      JSON.stringify([
        { id: 'track_v1', name: 'V1 Main Video', type: 'video', muted: false, hidden: false, clips: [] },
        { id: 'track_a1', name: 'A1 Audio / Voiceover', type: 'audio', muted: false, hidden: false, clips: [] },
        { id: 'track_s1', name: 'S1 Subtitles', type: 'subtitle', muted: false, hidden: false, clips: [] },
      ]),
      now
    );

    res.status(201).json(db.prepare('SELECT * FROM projects WHERE id = ?').get(id));
  });

  router.patch('/projects/:id', (req: Request, res: Response) => {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const { name, description, status } = req.body || {};
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE projects SET
         name = COALESCE(?, name),
         description = COALESCE(?, description),
         status = COALESCE(?, status),
         updated_at = ?
       WHERE id = ?`
    ).run(
      typeof name === 'string' && name.trim() ? name.trim() : null,
      typeof description === 'string' ? description : null,
      typeof status === 'string' ? status : null,
      now,
      req.params.id
    );
    res.json(db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id));
  });

  router.post('/projects/:id/duplicate', (req: Request, res: Response) => {
    const db = getDb();
    const src = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!src) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const newId = `proj_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO projects (id, name, description, status, target_fps, target_width, target_height, aspect_ratio, created_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?, ?)`
    ).run(
      newId,
      `${src.name} (Copy)`,
      src.description,
      src.target_fps,
      src.target_width,
      src.target_height,
      src.aspect_ratio,
      now,
      now
    );
    res.status(201).json(db.prepare('SELECT * FROM projects WHERE id = ?').get(newId));
  });

  router.post('/projects/:id/backup', (req: Request, res: Response) => {
    const db = getDb();
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const snapshot = {
      exportedAt: new Date().toISOString(),
      project,
      media: db.prepare('SELECT * FROM media_assets WHERE project_id = ?').all(req.params.id),
      timelines: db.prepare('SELECT * FROM timelines WHERE project_id = ?').all(req.params.id),
      subtitleTracks: db.prepare('SELECT * FROM subtitle_tracks WHERE project_id = ?').all(req.params.id),
      analyses: db.prepare('SELECT * FROM analysis_reports WHERE project_id = ?').all(req.params.id),
      remakePlans: db.prepare('SELECT * FROM remake_plans WHERE project_id = ?').all(req.params.id),
    };
    const backupFile = resolveSafePath(
      path.join(WORKSPACE_DIR, 'backups'),
      `${sanitizeFilename(req.params.id)}_${Date.now()}.json`
    );
    fs.writeFileSync(backupFile, JSON.stringify(snapshot, null, 2), 'utf-8');
    res.json({ ok: true, backupPath: backupFile, url: toPublicWorkspaceUrl(backupFile) });
  });

  router.delete('/projects/:id', (req: Request, res: Response) => {
    const db = getDb();
    db.prepare('DELETE FROM projects WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // Media Library & Uploads
  router.get('/media', (req: Request, res: Response) => {
    const db = getDb();
    const projectId = String(req.query.projectId || '');
    const rows = (projectId
      ? db.prepare('SELECT * FROM media_assets WHERE project_id = ? ORDER BY created_at DESC').all(projectId)
      : db.prepare('SELECT * FROM media_assets ORDER BY created_at DESC').all()) as Array<Record<string, unknown>>;

    const enriched = rows.map((r) => ({
      ...r,
      url: toPublicWorkspaceUrl(String(r.file_path || '')),
      thumbnail_url: r.thumbnail_path ? toPublicWorkspaceUrl(String(r.thumbnail_path)) : '',
    }));
    res.json(enriched);
  });

  router.post('/media/upload', upload.array('files', 10), async (req: Request, res: Response) => {
    const db = getDb();
    const projectId = String(req.body?.projectId || '');
    if (!projectId) {
      res.status(400).json({ error: 'projectId is required' });
      return;
    }
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      res.status(400).json({ error: 'No valid media files uploaded' });
      return;
    }

    const created: unknown[] = [];
    const cacheDir = path.join(WORKSPACE_DIR, 'cache');
    const now = new Date().toISOString();

    for (const f of files) {
      const safePath = resolveSafePath(path.join(WORKSPACE_DIR, 'media'), f.filename);
      const mediaType = classifyMediaType(path.extname(f.originalname));
      const probe = await probeMedia(safePath);
      const thumbPath = path.join(cacheDir, `${f.filename}.thumb.jpg`);
      if (mediaType === 'video' || mediaType === 'image') {
        await generateThumbnail(safePath, thumbPath, Math.min(1, probe.duration * 0.25), mediaType);
      }

      const id = randomUUID();
      db.prepare(
        `INSERT INTO media_assets (id, project_id, filename, original_name, file_path, media_type, source_type, duration, width, height, fps, codec, bitrate, audio_streams, subtitle_streams, aspect_ratio, file_size, thumbnail_path, tags_json, license_info, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'upload', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '["uploaded"]', 'User-supplied media', '{}', ?)`
      ).run(
        id,
        projectId,
        f.filename,
        f.originalname,
        safePath,
        mediaType,
        probe.duration,
        probe.width,
        probe.height,
        probe.fps,
        probe.codec,
        probe.bitrate,
        probe.audioStreams,
        probe.subtitleStreams,
        probe.aspectRatio,
        probe.fileSize,
        fs.existsSync(thumbPath) ? thumbPath : '',
        now
      );

      const row = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(id) as Record<string, unknown>;
      created.push({
        ...row,
        url: toPublicWorkspaceUrl(String(row.file_path)),
        thumbnail_url: row.thumbnail_path ? toPublicWorkspaceUrl(String(row.thumbnail_path)) : '',
      });
    }

    res.status(201).json(created);
  });

  router.post('/media/generate-sample', async (req: Request, res: Response) => {
    const db = getDb();
    const { projectId, label } = req.body || {};
    if (!projectId) {
      res.status(400).json({ error: 'projectId is required' });
      return;
    }
    const imgs = db
      .prepare(`SELECT file_path FROM media_assets WHERE media_type = 'image' LIMIT 3`)
      .all() as Array<{ file_path: string }>;

    const sourceImgs = imgs.map((i) => i.file_path).filter((p) => fs.existsSync(p));
    if (sourceImgs.length === 0) {
      res.status(400).json({ error: 'No studio images found to synthesize sample clip' });
      return;
    }

    const filename = `${sanitizeFilename(label || 'studio_cut')}_${Date.now()}.mp4`;
    const outPath = resolveSafePath(path.join(WORKSPACE_DIR, 'media'), filename);
    await createVideoFromImages(sourceImgs, outPath, {
      width: 1280,
      height: 720,
      fps: 24,
      secondsPerImage: 1.8,
      withAudioBed: true,
    });
    const probe = await probeMedia(outPath);
    const thumbPath = path.join(WORKSPACE_DIR, 'cache', `${filename}.thumb.jpg`);
    await generateThumbnail(outPath, thumbPath, 0.8, 'video');

    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO media_assets (id, project_id, filename, original_name, file_path, media_type, source_type, duration, width, height, fps, codec, bitrate, audio_streams, subtitle_streams, aspect_ratio, file_size, thumbnail_path, tags_json, license_info, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, 'video', 'ffmpeg-sample', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '["sample","synthetic"]', 'Local FFmpeg sample clip', '{}', ?)`
    ).run(
      id,
      projectId,
      filename,
      filename,
      outPath,
      probe.duration,
      probe.width,
      probe.height,
      probe.fps,
      probe.codec,
      probe.bitrate,
      probe.audioStreams,
      probe.subtitleStreams,
      probe.aspectRatio,
      probe.fileSize,
      fs.existsSync(thumbPath) ? thumbPath : '',
      now
    );

    const row = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({
      ...row,
      url: toPublicWorkspaceUrl(String(row.file_path)),
      thumbnail_url: row.thumbnail_path ? toPublicWorkspaceUrl(String(row.thumbnail_path)) : '',
    });
  });

  router.patch('/media/:id', (req: Request, res: Response) => {
    const db = getDb();
    const { tags, license_info } = req.body || {};
    db.prepare(
      `UPDATE media_assets SET
         tags_json = COALESCE(?, tags_json),
         license_info = COALESCE(?, license_info)
       WHERE id = ?`
    ).run(
      Array.isArray(tags) ? JSON.stringify(tags) : null,
      typeof license_info === 'string' ? license_info : null,
      req.params.id
    );
    res.json(db.prepare('SELECT * FROM media_assets WHERE id = ?').get(req.params.id));
  });

  router.delete('/media/:id', (req: Request, res: Response) => {
    const db = getDb();
    const row = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(req.params.id) as
      | { file_path: string; source_type: string }
      | undefined;
    if (row && row.file_path && fs.existsSync(row.file_path) && row.source_type === 'upload') {
      fs.unlinkSync(row.file_path);
    }
    db.prepare('DELETE FROM media_assets WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // Video Intelligence Engine
  router.get('/analysis', (req: Request, res: Response) => {
    const db = getDb();
    const projectId = String(req.query.projectId || '');
    const rows = (projectId
      ? db.prepare('SELECT * FROM analysis_reports WHERE project_id = ? ORDER BY created_at DESC').all(projectId)
      : db.prepare('SELECT * FROM analysis_reports ORDER BY created_at DESC').all()) as Array<Record<string, unknown>>;

    const enriched = rows.map((r) => {
      const scenes = JSON.parse(String(r.scenes_json || '[]')) as Array<Record<string, unknown>>;
      return {
        ...r,
        contact_sheet_url: r.contact_sheet_path ? toPublicWorkspaceUrl(String(r.contact_sheet_path)) : '',
        scenes: scenes.map((sc) => ({
          ...sc,
          thumbnail_url: sc.thumbnailPath ? toPublicWorkspaceUrl(String(sc.thumbnailPath)) : '',
        })),
      };
    });
    res.json(enriched);
  });

  router.post('/analysis/run', async (req: Request, res: Response) => {
    const db = getDb();
    const { projectId, mediaAssetId } = req.body || {};
    const asset = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(mediaAssetId) as
      | { id: string; project_id: string; file_path: string; original_name: string; media_type: string }
      | undefined;

    if (!asset || !fs.existsSync(asset.file_path)) {
      res.status(404).json({ error: 'Media asset not found on disk' });
      return;
    }
    if (asset.media_type !== 'video') {
      res.status(400).json({ error: 'Video intelligence requires a video asset' });
      return;
    }

    const analysisDir = path.join(WORKSPACE_DIR, 'analysis');
    const report = await analyzeVideo(asset.file_path, analysisDir, asset.id);
    const id = `rep_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO analysis_reports (id, project_id, media_asset_id, status, scene_count, shot_count, duration, avg_brightness, integrated_lufs, silence_regions_json, scenes_json, shots_json, contact_sheet_path, warnings_json, summary_text, created_at)
       VALUES (?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      projectId || asset.project_id,
      asset.id,
      report.sceneCount,
      report.shotCount,
      report.duration,
      report.avgBrightness,
      report.integratedLufs,
      JSON.stringify(report.silenceRegions),
      JSON.stringify(report.scenes),
      JSON.stringify(report.shots),
      report.contactSheetPath,
      JSON.stringify(report.warnings),
      report.summaryText,
      now
    );

    const saved = db.prepare('SELECT * FROM analysis_reports WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({
      ...saved,
      contact_sheet_url: saved.contact_sheet_path ? toPublicWorkspaceUrl(String(saved.contact_sheet_path)) : '',
      scenes: report.scenes.map((sc) => ({
        ...sc,
        thumbnail_url: sc.thumbnailPath ? toPublicWorkspaceUrl(sc.thumbnailPath) : '',
      })),
    });
  });

  // AI Video Remaker
  router.get('/remaker', (req: Request, res: Response) => {
    const db = getDb();
    const projectId = String(req.query.projectId || '');
    const rows = projectId
      ? db.prepare('SELECT * FROM remake_plans WHERE project_id = ? ORDER BY updated_at DESC').all(projectId)
      : db.prepare('SELECT * FROM remake_plans ORDER BY updated_at DESC').all();
    res.json(rows);
  });

  router.post('/remaker/generate', (req: Request, res: Response) => {
    const db = getDb();
    const {
      projectId,
      sourceAssetId,
      analysisId,
      title,
      targetDuration,
      aspectRatio,
      pacing,
      visualStyle,
      voiceStyle,
      subtitleLanguage,
      transitionStyle,
    } = req.body || {};

    if (!projectId) {
      res.status(400).json({ error: 'projectId is required' });
      return;
    }

    const analysis = analysisId
      ? (db.prepare('SELECT * FROM analysis_reports WHERE id = ?').get(analysisId) as Record<string, unknown> | undefined)
      : (db
          .prepare('SELECT * FROM analysis_reports WHERE project_id = ? ORDER BY created_at DESC LIMIT 1')
          .get(projectId) as Record<string, unknown> | undefined);

    const projectAssets = db
      .prepare('SELECT * FROM media_assets WHERE project_id = ?')
      .all(projectId) as Array<Record<string, unknown>>;

    const rawScenes = analysis
      ? (JSON.parse(String(analysis.scenes_json || '[]')) as Array<{
          index: number;
          startTime: number;
          endTime: number;
          duration: number;
          observation: string;
        }>)
      : [
          { index: 1, startTime: 0, endTime: 3, duration: 3, observation: 'Opening establishing visual' },
          { index: 2, startTime: 3, endTime: 6, duration: 3, observation: 'Core subject focus' },
          { index: 3, startTime: 6, endTime: 9, duration: 3, observation: 'Closing CTA visual' },
        ];

    const styleLabel = String(visualStyle || 'Documentary Dark Neutral');
    const pacingLabel = String(pacing || 'balanced');
    const durTarget = Number(targetDuration) || Math.max(6, Math.round(Number(analysis?.duration || 9)));

    const storyboard = rawScenes.map((sc, i) => {
      const matched = projectAssets[i % Math.max(1, projectAssets.length)];
      return {
        sceneNumber: sc.index,
        durationSec: Number((durTarget / rawScenes.length).toFixed(2)),
        visualPrompt: `${styleLabel}: original scene ${sc.index} inspired by ${pacingLabel} rhythm`,
        narrationLine: `Scene ${sc.index} original narration crafted for ${styleLabel.toLowerCase()} pacing.`,
        transition: transitionStyle || 'crossfade',
        matchedAssetId: matched ? matched.id : null,
        matchedAssetName: matched ? matched.original_name : 'Needs generated asset',
      };
    });

    const shotList = storyboard.map((sb, i) => ({
      shotCode: `SH-${String(i + 1).padStart(2, '0')}`,
      sceneNumber: sb.sceneNumber,
      framing: i === 0 ? 'Wide Establishing' : i % 2 === 1 ? 'Medium Close' : 'Detail Cutaway',
      cameraMove: i % 2 === 0 ? 'Slow Push-In' : 'Static Lock',
      durationSec: sb.durationSec,
    }));

    const scriptText = storyboard
      .map((sb) => `[Scene ${sb.sceneNumber} · ${sb.durationSec}s]\n${sb.narrationLine}`)
      .join('\n\n');

    const id = `remake_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const settings = {
      targetDuration: durTarget,
      aspectRatio: aspectRatio || '16:9',
      pacing: pacingLabel,
      visualStyle: styleLabel,
      voiceStyle: voiceStyle || 'Neutral Narrator',
      subtitleLanguage: subtitleLanguage || 'en',
      transitionStyle: transitionStyle || 'crossfade',
    };

    db.prepare(
      `INSERT INTO remake_plans (id, project_id, source_asset_id, analysis_id, title, settings_json, narrative_json, script_text, storyboard_json, shot_list_json, asset_matches_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      projectId,
      sourceAssetId || null,
      analysis?.id || null,
      String(title || `Remake Plan (${styleLabel})`),
      JSON.stringify(settings),
      JSON.stringify({
        structure: 'Hook -> Context -> Visual Proof -> Closing',
        originalityGuarantee: 'Structural pacing extracted; original script and matched/generated assets used.',
      }),
      scriptText,
      JSON.stringify(storyboard),
      JSON.stringify(shotList),
      JSON.stringify(storyboard.map((s) => ({ sceneNumber: s.sceneNumber, assetId: s.matchedAssetId }))),
      now,
      now
    );

    res.status(201).json(db.prepare('SELECT * FROM remake_plans WHERE id = ?').get(id));
  });

  router.patch('/remaker/:id', (req: Request, res: Response) => {
    const db = getDb();
    const { script_text, storyboard_json, title } = req.body || {};
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE remake_plans SET
         title = COALESCE(?, title),
         script_text = COALESCE(?, script_text),
         storyboard_json = COALESCE(?, storyboard_json),
         updated_at = ?
       WHERE id = ?`
    ).run(
      typeof title === 'string' ? title : null,
      typeof script_text === 'string' ? script_text : null,
      typeof storyboard_json === 'string' ? storyboard_json : null,
      now,
      req.params.id
    );
    res.json(db.prepare('SELECT * FROM remake_plans WHERE id = ?').get(req.params.id));
  });

  router.post('/remaker/:id/apply-timeline', (req: Request, res: Response) => {
    const db = getDb();
    const plan = db.prepare('SELECT * FROM remake_plans WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!plan) {
      res.status(404).json({ error: 'Remake plan not found' });
      return;
    }

    const storyboard = JSON.parse(String(plan.storyboard_json || '[]')) as Array<{
      sceneNumber: number;
      durationSec: number;
      matchedAssetId: string | null;
      matchedAssetName: string;
      transition: string;
    }>;
    const timeline = db
      .prepare('SELECT * FROM timelines WHERE project_id = ? ORDER BY updated_at DESC LIMIT 1')
      .get(plan.project_id) as Record<string, unknown> | undefined;

    if (!timeline) {
      res.status(404).json({ error: 'Project timeline not found' });
      return;
    }

    let cursorMs = 0;
    const clips = storyboard
      .filter((s) => s.matchedAssetId)
      .map((s) => {
        const durMs = Math.max(1000, Math.round(s.durationSec * 1000));
        const clip = {
          id: `clip_${randomUUID().slice(0, 6)}`,
          assetId: s.matchedAssetId,
          label: `Scene ${s.sceneNumber}: ${s.matchedAssetName}`,
          startMs: cursorMs,
          durationMs: durMs,
          trimStartMs: 0,
          volume: 1.0,
          speed: 1.0,
          transition: s.transition || 'crossfade',
        };
        cursorMs += durMs;
        return clip;
      });

    const tracks = JSON.parse(String(timeline.tracks_json || '[]')) as Array<Record<string, unknown>>;
    const updatedTracks = tracks.map((t) => (t.type === 'video' ? { ...t, clips } : t));
    const now = new Date().toISOString();
    db.prepare('UPDATE timelines SET tracks_json = ?, duration_ms = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(updatedTracks),
      cursorMs,
      now,
      timeline.id
    );

    res.json(db.prepare('SELECT * FROM timelines WHERE id = ?').get(timeline.id));
  });

  // AI Production Engine (Image-to-Video Fallback & Local Voice)
  router.post('/production/video-fallback', async (req: Request, res: Response) => {
    const db = getDb();
    const { projectId, assetIds, title, secondsPerImage, fps, width, height } = req.body || {};
    if (!projectId || !Array.isArray(assetIds) || assetIds.length === 0) {
      res.status(400).json({ error: 'projectId and at least one image assetId are required' });
      return;
    }

    const placeholders = assetIds.map(() => '?').join(',');
    const rows = db
      .prepare(`SELECT * FROM media_assets WHERE id IN (${placeholders})`)
      .all(...assetIds) as Array<{ file_path: string }>;
    const imgPaths = rows.map((r) => r.file_path).filter((p) => fs.existsSync(p));
    if (imgPaths.length === 0) {
      res.status(400).json({ error: 'No valid image files found for selected assets' });
      return;
    }

    const filename = `${sanitizeFilename(title || 'kinetic_sequence')}_${Date.now()}.mp4`;
    const outPath = resolveSafePath(path.join(WORKSPACE_DIR, 'media'), filename);

    await createVideoFromImages(imgPaths, outPath, {
      width: Number(width) || 1280,
      height: Number(height) || 720,
      fps: Number(fps) || 24,
      secondsPerImage: Number(secondsPerImage) || 2.2,
      withAudioBed: true,
    });

    const probe = await probeMedia(outPath);
    const thumbPath = path.join(WORKSPACE_DIR, 'cache', `${filename}.thumb.jpg`);
    await generateThumbnail(outPath, thumbPath, 0.5, 'video');
    const mediaId = randomUUID();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO media_assets (id, project_id, filename, original_name, file_path, media_type, source_type, duration, width, height, fps, codec, bitrate, audio_streams, subtitle_streams, aspect_ratio, file_size, thumbnail_path, tags_json, license_info, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, 'video', 'ffmpeg-kinetic-fallback', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '["generated","ken-burns"]', 'FFmpeg still-image animation (no generative video model claimed)', '{}', ?)`
    ).run(
      mediaId,
      projectId,
      filename,
      filename,
      outPath,
      probe.duration,
      probe.width,
      probe.height,
      probe.fps,
      probe.codec,
      probe.bitrate,
      probe.audioStreams,
      probe.subtitleStreams,
      probe.aspectRatio,
      probe.fileSize,
      fs.existsSync(thumbPath) ? thumbPath : '',
      now
    );

    db.prepare(
      `INSERT INTO generated_assets (id, project_id, media_asset_id, generator_type, model_used, prompt, settings_json, license_info, created_at)
       VALUES (?, ?, ?, 'video-fallback', 'FFmpeg zoompan kinetic engine', ?, ?, 'Local FFmpeg output', ?)`
    ).run(
      randomUUID(),
      projectId,
      mediaId,
      String(title || 'Still-image motion assembly'),
      JSON.stringify({ assetIds, secondsPerImage, fps, width, height }),
      now
    );

    const saved = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(mediaId) as Record<string, unknown>;
    res.status(201).json({
      ...saved,
      url: toPublicWorkspaceUrl(String(saved.file_path)),
      thumbnail_url: saved.thumbnail_path ? toPublicWorkspaceUrl(String(saved.thumbnail_path)) : '',
      notice: 'Generated using FFmpeg kinetic pan/zoom fallback engine (no local neural video generator installed).',
    });
  });

  router.post('/production/voice', async (req: Request, res: Response) => {
    const db = getDb();
    const { projectId, text, voiceBackend, speed, title } = req.body || {};
    if (!projectId || !text || typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: 'projectId and non-empty text are required' });
      return;
    }

    const filename = `${sanitizeFilename(title || 'voiceover')}_${Date.now()}.wav`;
    const outPath = resolveSafePath(path.join(WORKSPACE_DIR, 'media'), filename);
    const synth = await synthesizeLocalAudio(outPath, {
      text: text.trim(),
      voiceBackend: voiceBackend || 'auto',
      speed: Number(speed) || 1.0,
    });
    const probe = await probeMedia(outPath);
    const mediaId = randomUUID();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO media_assets (id, project_id, filename, original_name, file_path, media_type, source_type, duration, width, height, fps, codec, bitrate, audio_streams, subtitle_streams, aspect_ratio, file_size, thumbnail_path, tags_json, license_info, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, 'audio', ?, ?, 0, 0, 0, ?, ?, 1, 0, 'audio', ?, '', '["audio","voiceover"]', 'Local synthesized audio', '{}', ?)`
    ).run(
      mediaId,
      projectId,
      filename,
      filename,
      outPath,
      synth.engineUsed,
      probe.duration,
      probe.codec,
      probe.bitrate,
      probe.fileSize,
      now
    );

    const saved = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(mediaId) as Record<string, unknown>;
    res.status(201).json({
      ...saved,
      url: toPublicWorkspaceUrl(String(saved.file_path)),
      engineUsed: synth.engineUsed,
      warning: synth.warning,
    });
  });

  // Subtitle Engine
  router.get('/subtitles/tracks', (req: Request, res: Response) => {
    const db = getDb();
    const projectId = String(req.query.projectId || '');
    const tracks = (projectId
      ? db.prepare('SELECT * FROM subtitle_tracks WHERE project_id = ? ORDER BY created_at DESC').all(projectId)
      : db.prepare('SELECT * FROM subtitle_tracks ORDER BY created_at DESC').all()) as Array<Record<string, unknown>>;

    const withSegs = tracks.map((t) => ({
      ...t,
      segments: db.prepare('SELECT * FROM subtitle_segments WHERE track_id = ? ORDER BY start_ms ASC, idx ASC').all(t.id),
    }));
    res.json(withSegs);
  });

  router.post('/subtitles/tracks', (req: Request, res: Response) => {
    const db = getDb();
    const { projectId, mediaAssetId, name, language, direction } = req.body || {};
    if (!projectId || !name) {
      res.status(400).json({ error: 'projectId and name are required' });
      return;
    }
    const id = `sub_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO subtitle_tracks (id, project_id, media_asset_id, name, language, direction, style_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      projectId,
      mediaAssetId || null,
      String(name),
      String(language || 'en'),
      direction === 'rtl' ? 'rtl' : 'ltr',
      JSON.stringify(DEFAULT_SUBTITLE_STYLE),
      now,
      now
    );
    const createdTrack = db.prepare('SELECT * FROM subtitle_tracks WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ ...createdTrack, segments: [] });
  });

  router.patch('/subtitles/tracks/:id/style', (req: Request, res: Response) => {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare('UPDATE subtitle_tracks SET style_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(req.body || DEFAULT_SUBTITLE_STYLE),
      now,
      req.params.id
    );
    res.json(db.prepare('SELECT * FROM subtitle_tracks WHERE id = ?').get(req.params.id));
  });

  router.post('/subtitles/tracks/:id/segments', (req: Request, res: Response) => {
    const db = getDb();
    const { start_ms, end_ms, text, translated_text } = req.body || {};
    if (typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: 'Subtitle text is required' });
      return;
    }
    const count = (
      db.prepare('SELECT COUNT(*) as c FROM subtitle_segments WHERE track_id = ?').get(req.params.id) as { c: number }
    ).c;
    const id = randomUUID();
    const startMs = Math.max(0, Number(start_ms) || 0);
    const endMs = Math.max(startMs + 400, Number(end_ms) || startMs + 2000);
    db.prepare(
      `INSERT INTO subtitle_segments (id, track_id, idx, start_ms, end_ms, text, translated_text, confidence, warnings_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1.0, '[]')`
    ).run(id, req.params.id, count + 1, startMs, endMs, text.trim(), String(translated_text || ''));
    res.status(201).json(db.prepare('SELECT * FROM subtitle_segments WHERE id = ?').get(id));
  });

  router.patch('/subtitles/segments/:segId', (req: Request, res: Response) => {
    const db = getDb();
    const { start_ms, end_ms, text, translated_text } = req.body || {};
    db.prepare(
      `UPDATE subtitle_segments SET
         start_ms = COALESCE(?, start_ms),
         end_ms = COALESCE(?, end_ms),
         text = COALESCE(?, text),
         translated_text = COALESCE(?, translated_text)
       WHERE id = ?`
    ).run(
      start_ms !== undefined ? Number(start_ms) : null,
      end_ms !== undefined ? Number(end_ms) : null,
      typeof text === 'string' ? text : null,
      typeof translated_text === 'string' ? translated_text : null,
      req.params.segId
    );
    res.json(db.prepare('SELECT * FROM subtitle_segments WHERE id = ?').get(req.params.segId));
  });

  router.delete('/subtitles/segments/:segId', (req: Request, res: Response) => {
    const db = getDb();
    db.prepare('DELETE FROM subtitle_segments WHERE id = ?').run(req.params.segId);
    res.json({ ok: true });
  });

  router.post('/subtitles/tracks/:id/translate', (req: Request, res: Response) => {
    const db = getDb();
    const { sourceLang, targetLang } = req.body || {};
    const segs = db
      .prepare('SELECT * FROM subtitle_segments WHERE track_id = ? ORDER BY start_ms ASC')
      .all(req.params.id) as Array<{ id: string; text: string }>;

    const warnings = new Set<string>();
    const upd = db.prepare('UPDATE subtitle_segments SET translated_text = ?, warnings_json = ? WHERE id = ?');
    for (const s of segs) {
      const tr = translateSegmentLocal(s.text, String(sourceLang || 'en'), String(targetLang || 'he'));
      tr.warnings.forEach((w) => warnings.add(w));
      upd.run(tr.translatedText, JSON.stringify(tr.warnings), s.id);
    }

    const updatedSegs = db
      .prepare('SELECT * FROM subtitle_segments WHERE track_id = ? ORDER BY start_ms ASC')
      .all(req.params.id);
    res.json({ segments: updatedSegs, warnings: [...warnings] });
  });

  router.post('/subtitles/tracks/:id/import', (req: Request, res: Response) => {
    const db = getDb();
    const { content } = req.body || {};
    if (typeof content !== 'string' || !content.trim()) {
      res.status(400).json({ error: 'Subtitle SRT/VTT content is required' });
      return;
    }
    const parsed = parseSrtOrVtt(content);
    if (parsed.length === 0) {
      res.status(400).json({ error: 'No valid SRT or VTT cues found in input' });
      return;
    }
    const insert = db.prepare(
      `INSERT INTO subtitle_segments (id, track_id, idx, start_ms, end_ms, text, translated_text, confidence, warnings_json)
       VALUES (?, ?, ?, ?, ?, ?, '', 1.0, '[]')`
    );
    for (const seg of parsed) {
      insert.run(randomUUID(), req.params.id, seg.idx, seg.startMs, seg.endMs, seg.text);
    }
    res.json({
      imported: parsed.length,
      segments: db.prepare('SELECT * FROM subtitle_segments WHERE track_id = ? ORDER BY start_ms ASC').all(req.params.id),
    });
  });

  router.get('/subtitles/tracks/:id/export', (req: Request, res: Response) => {
    const db = getDb();
    const format = String(req.query.format || 'srt').toLowerCase();
    const useTranslated = req.query.translated === 'true';
    const track = db.prepare('SELECT * FROM subtitle_tracks WHERE id = ?').get(req.params.id) as
      | { name: string; style_json: string }
      | undefined;
    if (!track) {
      res.status(404).json({ error: 'Subtitle track not found' });
      return;
    }
    const rows = db
      .prepare('SELECT * FROM subtitle_segments WHERE track_id = ? ORDER BY start_ms ASC')
      .all(req.params.id) as Array<{
      idx: number;
      start_ms: number;
      end_ms: number;
      text: string;
      translated_text: string;
    }>;

    const segs = rows.map((r) => ({
      idx: r.idx,
      startMs: r.start_ms,
      endMs: r.end_ms,
      text: r.text,
      translatedText: r.translated_text,
    }));

    if (format === 'vtt') {
      res.type('text/vtt').send(serializeToVtt(segs, useTranslated));
      return;
    }
    if (format === 'ass' || format === 'ssa') {
      const style = JSON.parse(track.style_json || '{}');
      res.type('text/plain').send(serializeToAss(segs, style, { useTranslated, title: track.name }));
      return;
    }
    res.type('text/plain').send(serializeToSrt(segs, useTranslated));
  });

  // Timeline Editor
  router.get('/editor/timelines', (req: Request, res: Response) => {
    const db = getDb();
    const projectId = String(req.query.projectId || '');
    const rows = projectId
      ? db.prepare('SELECT * FROM timelines WHERE project_id = ? ORDER BY updated_at DESC').all(projectId)
      : db.prepare('SELECT * FROM timelines ORDER BY updated_at DESC').all();
    res.json(rows);
  });

  router.put('/editor/timelines/:id', (req: Request, res: Response) => {
    const db = getDb();
    const { tracks, fps, width, height, name } = req.body || {};
    const tracksArr = Array.isArray(tracks) ? tracks : [];
    let maxMs = 0;
    for (const tr of tracksArr) {
      if (Array.isArray(tr.clips)) {
        for (const c of tr.clips) {
          const end = (Number(c.startMs) || 0) + (Number(c.durationMs) || 0);
          if (end > maxMs) maxMs = end;
        }
      }
    }
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE timelines SET
         name = COALESCE(?, name),
         fps = COALESCE(?, fps),
         width = COALESCE(?, width),
         height = COALESCE(?, height),
         tracks_json = ?,
         duration_ms = ?,
         updated_at = ?
       WHERE id = ?`
    ).run(
      typeof name === 'string' ? name : null,
      fps ? Number(fps) : null,
      width ? Number(width) : null,
      height ? Number(height) : null,
      JSON.stringify(tracksArr),
      maxMs,
      now,
      req.params.id
    );
    res.json(db.prepare('SELECT * FROM timelines WHERE id = ?').get(req.params.id));
  });

  // Rendering & Exports
  router.get('/exports', (req: Request, res: Response) => {
    const db = getDb();
    const projectId = String(req.query.projectId || '');
    const rows = (projectId
      ? db.prepare('SELECT * FROM exports WHERE project_id = ? ORDER BY created_at DESC').all(projectId)
      : db.prepare('SELECT * FROM exports ORDER BY created_at DESC').all()) as Array<Record<string, unknown>>;

    res.json(
      rows.map((r) => ({
        ...r,
        url: toPublicWorkspaceUrl(String(r.file_path || '')),
      }))
    );
  });

  router.delete('/exports/:id', (req: Request, res: Response) => {
    const db = getDb();
    const row = db.prepare('SELECT file_path FROM exports WHERE id = ?').get(req.params.id) as
      | { file_path: string }
      | undefined;
    if (row && row.file_path && fs.existsSync(row.file_path)) {
      fs.unlinkSync(row.file_path);
    }
    db.prepare('DELETE FROM exports WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  router.post('/render/start', (req: Request, res: Response) => {
    const db = getDb();
    const {
      projectId,
      timelineId,
      width = 1280,
      height = 720,
      fps = 24,
      codec = 'h264',
      format = 'mp4',
      crf = 19,
      subtitleTrackId,
      useTranslatedSubtitles = false,
      title,
    } = req.body || {};

    if (!projectId) {
      res.status(400).json({ error: 'projectId is required' });
      return;
    }

    const timeline = (timelineId
      ? db.prepare('SELECT * FROM timelines WHERE id = ?').get(timelineId)
      : db.prepare('SELECT * FROM timelines WHERE project_id = ? ORDER BY updated_at DESC LIMIT 1').get(projectId)) as
      | Record<string, unknown>
      | undefined;

    if (!timeline) {
      res.status(404).json({ error: 'No timeline found for project' });
      return;
    }

    const tracks = JSON.parse(String(timeline.tracks_json || '[]')) as Array<{
      type: string;
      muted?: boolean;
      hidden?: boolean;
      clips: Array<{
        assetId: string;
        trimStartMs?: number;
        durationMs: number;
        volume?: number;
        speed?: number;
      }>;
    }>;

    const videoTrack = tracks.find((t) => t.type === 'video' && !t.hidden);
    if (!videoTrack || !Array.isArray(videoTrack.clips) || videoTrack.clips.length === 0) {
      res.status(400).json({ error: 'Timeline video track has no clips to render' });
      return;
    }

    const renderClips: Array<{
      filePath: string;
      mediaType: 'video' | 'image' | 'audio';
      trimStartSec: number;
      durationSec: number;
      volume: number;
      speed: number;
    }> = [];

    for (const c of videoTrack.clips) {
      const asset = db.prepare('SELECT file_path, media_type FROM media_assets WHERE id = ?').get(c.assetId) as
        | { file_path: string; media_type: 'video' | 'image' | 'audio' }
        | undefined;
      if (asset && fs.existsSync(asset.file_path)) {
        renderClips.push({
          filePath: asset.file_path,
          mediaType: asset.media_type,
          trimStartSec: (c.trimStartMs || 0) / 1000,
          durationSec: Math.max(0.5, (c.durationMs || 2000) / 1000),
          volume: c.volume ?? 1.0,
          speed: c.speed ?? 1.0,
        });
      }
    }

    if (renderClips.length === 0) {
      res.status(400).json({ error: 'None of the timeline clips reference valid media files on disk' });
      return;
    }

    const extMap: Record<string, string> = { mp4: 'mp4', mov: 'mov', mkv: 'mkv', webm: 'webm' };
    const safeExt = extMap[String(format).toLowerCase()] || 'mp4';
    const outFile = `${sanitizeFilename(title || 'studio_master')}_${Date.now()}.${safeExt}`;
    const outPath = resolveSafePath(path.join(EXPORTS_DIR, 'video'), outFile);

    let assPath: string | undefined;
    if (subtitleTrackId) {
      const track = db.prepare('SELECT * FROM subtitle_tracks WHERE id = ?').get(subtitleTrackId) as
        | { name: string; style_json: string }
        | undefined;
      if (track) {
        const segRows = db
          .prepare('SELECT * FROM subtitle_segments WHERE track_id = ? ORDER BY start_ms ASC')
          .all(subtitleTrackId) as Array<{
          idx: number;
          start_ms: number;
          end_ms: number;
          text: string;
          translated_text: string;
        }>;
        if (segRows.length > 0) {
          const assContent = serializeToAss(
            segRows.map((r) => ({
              idx: r.idx,
              startMs: r.start_ms,
              endMs: r.end_ms,
              text: r.text,
              translatedText: r.translated_text,
            })),
            JSON.parse(track.style_json || '{}'),
            { width: Number(width), height: Number(height), useTranslated: Boolean(useTranslatedSubtitles) }
          );
          assPath = resolveSafePath(path.join(WORKSPACE_DIR, 'temporary'), `render_${Date.now()}.ass`);
          fs.writeFileSync(assPath, assContent, 'utf-8');
        }
      }
    }

    const job = jobManager.createJob(projectId, 'render_video', `Render ${width}x${height} ${safeExt.toUpperCase()}`, {
      outFile,
      codec,
      fps,
    });

    jobManager.runBackgroundJob(job.id, async ({ signal, setProgress }) => {
      setProgress(10, 'Preparing FFmpeg render graph', `Output: ${outPath}`);
      await renderTimelineToVideo({
        clips: renderClips,
        outPath,
        width: Number(width),
        height: Number(height),
        fps: Number(fps),
        codec: codec as 'h264' | 'h265' | 'vp9' | 'prores',
        crf: Number(crf),
        assSubtitlePath: assPath,
        signal,
        onProgress: (pct, msg) => setProgress(pct, msg),
      });

      const probe = await probeMedia(outPath);
      const exportId = `exp_${randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO exports (id, project_id, job_id, export_type, format, resolution, fps, codec, file_path, file_size, duration, settings_json, created_at)
         VALUES (?, ?, ?, 'master-video', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        exportId,
        projectId,
        job.id,
        safeExt,
        `${width}x${height}`,
        Number(fps),
        String(codec),
        outPath,
        probe.fileSize,
        probe.duration,
        JSON.stringify({ crf, subtitleTrackId, useTranslatedSubtitles }),
        now
      );

      return { exportId, url: toPublicWorkspaceUrl(outPath), fileSize: probe.fileSize, duration: probe.duration };
    });

    res.status(202).json({ jobId: job.id, status: 'queued' });
  });

  // Shorts & Social Engine
  router.post('/shorts/candidates', (req: Request, res: Response) => {
    const db = getDb();
    const { mediaAssetId } = req.body || {};
    const asset = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(mediaAssetId) as
      | { id: string; duration: number; original_name: string }
      | undefined;
    if (!asset) {
      res.status(404).json({ error: 'Media asset not found' });
      return;
    }

    const analysis = db
      .prepare('SELECT * FROM analysis_reports WHERE media_asset_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(mediaAssetId) as Record<string, unknown> | undefined;

    const dur = Math.max(2, asset.duration || 6);
    if (analysis) {
      const scenes = JSON.parse(String(analysis.scenes_json || '[]')) as Array<{
        index: number;
        startTime: number;
        endTime: number;
        duration: number;
        motionEstimate: string;
      }>;
      const candidates = scenes.map((sc) => ({
        id: `cand_${sc.index}`,
        label: `Highlight Segment ${sc.index} (${sc.motionEstimate} motion)`,
        startTimeSec: sc.startTime,
        durationSec: Math.min(15, Math.max(1.5, Number(sc.duration.toFixed(2)))),
        scoreReason: `Derived from FFmpeg scene boundary ${sc.startTime}s-${sc.endTime}s`,
      }));
      res.json({ candidates });
      return;
    }

    const mid = Number((dur / 2).toFixed(2));
    res.json({
      candidates: [
        { id: 'cand_1', label: 'Opening Hook', startTimeSec: 0, durationSec: Math.min(4, dur), scoreReason: 'Start of clip' },
        { id: 'cand_2', label: 'Mid-Section Cut', startTimeSec: Math.max(0, mid - 1.5), durationSec: Math.min(4, dur - Math.max(0, mid - 1.5)), scoreReason: 'Midpoint segment' },
      ],
    });
  });

  router.post('/shorts/render', (req: Request, res: Response) => {
    const db = getDb();
    const {
      projectId,
      mediaAssetId,
      startTimeSec = 0,
      durationSec = 3,
      targetFormat = '9:16',
      cropXPercent = 50,
      subtitleTrackId,
      title,
    } = req.body || {};

    const asset = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(mediaAssetId) as
      | { id: string; project_id: string; file_path: string; original_name: string }
      | undefined;
    if (!asset || !fs.existsSync(asset.file_path)) {
      res.status(404).json({ error: 'Source video not found' });
      return;
    }

    const outFile = `${sanitizeFilename(title || 'short_reel')}_${Date.now()}.mp4`;
    const outPath = resolveSafePath(path.join(EXPORTS_DIR, 'shorts'), outFile);

    let assPath: string | undefined;
    if (subtitleTrackId) {
      const track = db.prepare('SELECT * FROM subtitle_tracks WHERE id = ?').get(subtitleTrackId) as
        | { name: string; style_json: string }
        | undefined;
      if (track) {
        const segRows = db
          .prepare('SELECT * FROM subtitle_segments WHERE track_id = ? ORDER BY start_ms ASC')
          .all(subtitleTrackId) as Array<{
          idx: number;
          start_ms: number;
          end_ms: number;
          text: string;
          translated_text: string;
        }>;
        if (segRows.length > 0) {
          const w = targetFormat === '9:16' ? 1080 : targetFormat === '1:1' ? 1080 : 1920;
          const h = targetFormat === '9:16' ? 1920 : targetFormat === '1:1' ? 1080 : 1080;
          const assContent = serializeToAss(
            segRows.map((r) => ({
              idx: r.idx,
              startMs: r.start_ms,
              endMs: r.end_ms,
              text: r.text,
              translatedText: r.translated_text,
            })),
            { ...JSON.parse(track.style_json || '{}'), fontSize: 54, marginV: 160 },
            { width: w, height: h }
          );
          assPath = resolveSafePath(path.join(WORKSPACE_DIR, 'temporary'), `short_${Date.now()}.ass`);
          fs.writeFileSync(assPath, assContent, 'utf-8');
        }
      }
    }

    const job = jobManager.createJob(
      projectId || asset.project_id,
      'render_short',
      `Render ${targetFormat} Short`,
      { outFile, targetFormat, cropXPercent }
    );

    jobManager.runBackgroundJob(job.id, async ({ signal, setProgress }) => {
      await renderShortClip({
        sourcePath: asset.file_path,
        outPath,
        startTimeSec: Number(startTimeSec),
        durationSec: Number(durationSec),
        targetFormat,
        cropXPercent: Number(cropXPercent),
        assSubtitlePath: assPath,
        signal,
        onProgress: (pct, msg) => setProgress(pct, msg),
      });

      const probe = await probeMedia(outPath);
      const exportId = `exp_${randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO exports (id, project_id, job_id, export_type, format, resolution, fps, codec, file_path, file_size, duration, settings_json, created_at)
         VALUES (?, ?, ?, 'short-video', 'mp4', ?, ?, 'h264', ?, ?, ?, ?, ?)`
      ).run(
        exportId,
        projectId || asset.project_id,
        job.id,
        `${probe.width}x${probe.height}`,
        Math.round(probe.fps || 24),
        outPath,
        probe.fileSize,
        probe.duration,
        JSON.stringify({ targetFormat, cropXPercent, startTimeSec, durationSec }),
        now
      );
      return { exportId, url: toPublicWorkspaceUrl(outPath), fileSize: probe.fileSize };
    });

    res.status(202).json({ jobId: job.id, status: 'queued' });
  });

  // Model Manager & OpenCode Integration
  router.get('/models/discover', async (_req: Request, res: Response) => {
    const db = getDb();
    const offline = getSettingValue<boolean>('offlineMode', false);
    const discovery = await discoverLocalProviders(offline);
    const catalog = db.prepare('SELECT * FROM ai_models ORDER BY is_installed DESC, name ASC').all();
    res.json({ ...discovery, catalog });
  });

  router.post('/models/register', (req: Request, res: Response) => {
    const db = getDb();
    const { name, provider, category, local_path, license_name, min_ram_gb } = req.body || {};
    if (!name || !provider) {
      res.status(400).json({ error: 'Model name and provider are required' });
      return;
    }
    const id = randomUUID();
    const now = new Date().toISOString();
    const existsOnDisk = local_path ? fs.existsSync(String(local_path)) : false;
    const sizeBytes = existsOnDisk ? fs.statSync(String(local_path)).size : 0;

    db.prepare(
      `INSERT INTO ai_models (id, name, provider, category, local_path, size_bytes, min_ram_gb, license_name, is_free_local, is_installed, is_default, status, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?, '{}', ?)`
    ).run(
      id,
      String(name),
      String(provider),
      String(category || 'general'),
      String(local_path || ''),
      sizeBytes,
      Number(min_ram_gb) || 4,
      String(license_name || 'Inspect weights license'),
      existsOnDisk ? 1 : 0,
      existsOnDisk ? 'installed' : 'registered-missing-file',
      now
    );
    res.status(201).json(db.prepare('SELECT * FROM ai_models WHERE id = ?').get(id));
  });

  router.post('/models/:id/default', (req: Request, res: Response) => {
    const db = getDb();
    const model = db.prepare('SELECT * FROM ai_models WHERE id = ?').get(req.params.id) as
      | { category: string }
      | undefined;
    if (!model) {
      res.status(404).json({ error: 'Model not found' });
      return;
    }
    db.prepare('UPDATE ai_models SET is_default = 0 WHERE category = ?').run(model.category);
    db.prepare('UPDATE ai_models SET is_default = 1 WHERE id = ?').run(req.params.id);
    res.json(db.prepare('SELECT * FROM ai_models WHERE id = ?').get(req.params.id));
  });

  router.post('/models/:id/test', (req: Request, res: Response) => {
    const db = getDb();
    const model = db.prepare('SELECT * FROM ai_models WHERE id = ?').get(req.params.id) as
      | { name: string; local_path: string; is_installed: number }
      | undefined;
    if (!model) {
      res.status(404).json({ error: 'Model not found' });
      return;
    }
    if (!model.local_path || !fs.existsSync(model.local_path)) {
      res.json({
        verified: false,
        status: 'not-installed',
        message: `Model "${model.name}" weights are not present locally. Download or register valid local weights first; inference cannot be verified.`,
      });
      return;
    }
    res.json({
      verified: true,
      status: 'file-present',
      message: `Local model file verified at ${model.local_path} (${fs.statSync(model.local_path).size} bytes).`,
    });
  });

  router.delete('/models/:id', (req: Request, res: Response) => {
    const db = getDb();
    db.prepare('DELETE FROM ai_models WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  router.get('/opencode/status', async (_req: Request, res: Response) => {
    const offline = getSettingValue<boolean>('offlineMode', false);
    const discovery = await discoverLocalProviders(offline);
    res.json(discovery.opencode);
  });

  router.post('/opencode/write-config', async (_req: Request, res: Response) => {
    const offline = getSettingValue<boolean>('offlineMode', false);
    const discovery = await discoverLocalProviders(offline);
    const outPath = resolveSafePath(WORKSPACE_DIR, 'opencode.json');
    fs.writeFileSync(outPath, JSON.stringify(discovery.opencode.configTemplate, null, 2), 'utf-8');
    res.json({ ok: true, configPath: outPath, template: discovery.opencode.configTemplate });
  });

  // Automation Workflows
  router.get('/automation/workflows', (req: Request, res: Response) => {
    const db = getDb();
    const projectId = String(req.query.projectId || '');
    const rows = projectId
      ? db.prepare('SELECT * FROM workflows WHERE project_id = ? OR is_template = 1 ORDER BY is_template DESC, updated_at DESC').all(projectId)
      : db.prepare('SELECT * FROM workflows ORDER BY is_template DESC, updated_at DESC').all();
    res.json(rows);
  });

  router.post('/automation/workflows', (req: Request, res: Response) => {
    const db = getDb();
    const { projectId, name, description, steps } = req.body || {};
    if (!name || !Array.isArray(steps) || steps.length === 0) {
      res.status(400).json({ error: 'Workflow name and steps array are required' });
      return;
    }
    const id = `wf_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO workflows (id, project_id, name, description, steps_json, is_template, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(id, projectId || null, String(name), String(description || ''), JSON.stringify(steps), now, now);
    res.status(201).json(db.prepare('SELECT * FROM workflows WHERE id = ?').get(id));
  });

  router.get('/automation/runs', (_req: Request, res: Response) => {
    const db = getDb();
    res.json(db.prepare('SELECT * FROM workflow_runs ORDER BY created_at DESC LIMIT 30').all());
  });

  router.post('/automation/workflows/:id/run', (req: Request, res: Response) => {
    const db = getDb();
    const wf = db.prepare('SELECT * FROM workflows WHERE id = ?').get(req.params.id) as
      | { id: string; project_id: string | null; name: string; steps_json: string }
      | undefined;
    if (!wf) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    const targetProjectId = String(req.body?.projectId || wf.project_id || '');
    const steps = JSON.parse(wf.steps_json || '[]') as Array<{ id: string; type: string; label: string }>;
    const runId = `wfrun_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO workflow_runs (id, workflow_id, project_id, status, current_step, step_results_json, logs_json, created_at, updated_at)
       VALUES (?, ?, ?, 'running', 0, '[]', ?, ?, ?)`
    ).run(runId, wf.id, targetProjectId || null, JSON.stringify([`Started workflow: ${wf.name}`]), now, now);

    const job = jobManager.createJob(targetProjectId || null, 'workflow', `Workflow: ${wf.name}`, {
      workflowId: wf.id,
      runId,
    });

    jobManager.runBackgroundJob(job.id, async ({ signal, setProgress }) => {
      const stepResults: Array<{ step: string; status: string; detail: string }> = [];
      const logs: string[] = [`Started workflow "${wf.name}" with ${steps.length} step(s)`];

      for (let i = 0; i < steps.length; i++) {
        if (signal.aborted) throw new Error('Workflow cancelled');
        const st = steps[i];
        const pct = Math.round(((i + 0.5) / steps.length) * 90);
        setProgress(pct, `Step ${i + 1}/${steps.length}: ${st.label}`, `Running step ${st.type}`);

        let detail = 'Completed';
        if (st.type === 'analyze_video' && targetProjectId) {
          const vid = db
            .prepare(`SELECT id, file_path FROM media_assets WHERE project_id = ? AND media_type = 'video' ORDER BY created_at DESC LIMIT 1`)
            .get(targetProjectId) as { id: string; file_path: string } | undefined;
          if (vid && fs.existsSync(vid.file_path)) {
            const rep = await analyzeVideo(vid.file_path, path.join(WORKSPACE_DIR, 'analysis'), vid.id);
            detail = `Detected ${rep.sceneCount} scenes across ${rep.duration}s`;
          } else {
            detail = 'Skipped: no video asset in project';
          }
        } else if (st.type === 'render_short' && targetProjectId) {
          const vid = db
            .prepare(`SELECT id, file_path, duration FROM media_assets WHERE project_id = ? AND media_type = 'video' ORDER BY created_at DESC LIMIT 1`)
            .get(targetProjectId) as { id: string; file_path: string; duration: number } | undefined;
          if (vid && fs.existsSync(vid.file_path)) {
            const outFile = `wf_short_${Date.now()}.mp4`;
            const outPath = resolveSafePath(path.join(EXPORTS_DIR, 'shorts'), outFile);
            await renderShortClip({
              sourcePath: vid.file_path,
              outPath,
              startTimeSec: 0,
              durationSec: Math.min(3, Math.max(1.5, vid.duration || 3)),
              targetFormat: '9:16',
              cropXPercent: 50,
              signal,
            });
            const probe = await probeMedia(outPath);
            db.prepare(
              `INSERT INTO exports (id, project_id, job_id, export_type, format, resolution, fps, codec, file_path, file_size, duration, settings_json, created_at)
               VALUES (?, ?, ?, 'short-video', 'mp4', '1080x1920', 24, 'h264', ?, ?, ?, '{}', ?)`
            ).run(
              `exp_${randomUUID().slice(0, 8)}`,
              targetProjectId,
              job.id,
              outPath,
              probe.fileSize,
              probe.duration,
              new Date().toISOString()
            );
            detail = `Rendered 9:16 Short (${probe.fileSize} bytes)`;
          } else {
            detail = 'Skipped: no video asset in project';
          }
        } else if (st.type === 'render_timeline' && targetProjectId) {
          const vid = db
            .prepare(`SELECT file_path, media_type, duration FROM media_assets WHERE project_id = ? AND media_type = 'video' ORDER BY created_at DESC LIMIT 1`)
            .get(targetProjectId) as { file_path: string; media_type: 'video'; duration: number } | undefined;
          if (vid && fs.existsSync(vid.file_path)) {
            const outFile = `wf_master_${Date.now()}.mp4`;
            const outPath = resolveSafePath(path.join(EXPORTS_DIR, 'video'), outFile);
            await renderTimelineToVideo({
              clips: [
                {
                  filePath: vid.file_path,
                  mediaType: 'video',
                  trimStartSec: 0,
                  durationSec: Math.min(4, Math.max(1.5, vid.duration || 3)),
                  volume: 1,
                  speed: 1,
                },
              ],
              outPath,
              width: 1280,
              height: 720,
              fps: 24,
              codec: 'h264',
              crf: 20,
              signal,
            });
            const probe = await probeMedia(outPath);
            db.prepare(
              `INSERT INTO exports (id, project_id, job_id, export_type, format, resolution, fps, codec, file_path, file_size, duration, settings_json, created_at)
               VALUES (?, ?, ?, 'master-video', 'mp4', '1280x720', 24, 'h264', ?, ?, ?, '{}', ?)`
            ).run(
              `exp_${randomUUID().slice(0, 8)}`,
              targetProjectId,
              job.id,
              outPath,
              probe.fileSize,
              probe.duration,
              new Date().toISOString()
            );
            detail = `Rendered 720p master (${probe.fileSize} bytes)`;
          } else {
            detail = 'Skipped: no video asset in project';
          }
        }

        stepResults.push({ step: st.label, status: 'completed', detail });
        logs.push(`Step ${i + 1} (${st.label}): ${detail}`);
        db.prepare(
          'UPDATE workflow_runs SET current_step = ?, step_results_json = ?, logs_json = ?, updated_at = ? WHERE id = ?'
        ).run(i + 1, JSON.stringify(stepResults), JSON.stringify(logs), new Date().toISOString(), runId);
      }

      db.prepare("UPDATE workflow_runs SET status = 'completed', updated_at = ? WHERE id = ?").run(
        new Date().toISOString(),
        runId
      );
      return { runId, stepResults };
    });

    res.status(202).json({ jobId: job.id, runId });
  });

  // Jobs & Live SSE Progress
  router.get('/jobs', (req: Request, res: Response) => {
    const projectId = req.query.projectId ? String(req.query.projectId) : undefined;
    res.json(jobManager.listJobs(projectId));
  });

  router.get('/jobs/stream', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const onJob = (job: unknown) => {
      res.write(`data: ${JSON.stringify(job)}\n\n`);
    };
    const onRefresh = (payload: unknown) => {
      res.write(`event: studio-refresh\ndata: ${JSON.stringify(payload || {})}\n\n`);
    };
    jobManager.on('job', onJob);
    jobManager.on('studio_refresh', onRefresh);
    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      jobManager.off('job', onJob);
      jobManager.off('studio_refresh', onRefresh);
    });
  });

  router.post('/jobs/:id/cancel', (req: Request, res: Response) => {
    const updated = jobManager.cancelJob(req.params.id);
    if (!updated) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    res.json(updated);
  });

  return router;
}
