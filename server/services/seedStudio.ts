import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../core/db';
import { ROOT_DIR, WORKSPACE_DIR } from '../core/paths';
import { analyzeVideo, createVideoFromImages, generateThumbnail, probeMedia } from './ffmpegEngine';
import { jobManager } from './jobManager';
import { ensureModelCatalogSeeded } from './modelDiscovery';
import { DEFAULT_SUBTITLE_STYLE } from './subtitles';

const SHOWCASE_PROJECT_ID = 'proj_youngkush_launch';
const REEL_ASSET_ID = 'asset_sample_reel';

function getSourceStudioImages(): string[] {
  const assetsImgDir = path.join(ROOT_DIR, 'src', 'assets', 'images');
  if (!fs.existsSync(assetsImgDir)) return [];
  return fs
    .readdirSync(assetsImgDir)
    .filter((f) => /\.(jpg|jpeg|png|webp)$/i.test(f))
    .sort()
    .map((f) => path.join(assetsImgDir, f));
}

/**
 * Runs synchronously before app.listen (<25ms, zero FFmpeg) so every project,
 * image asset, timeline sequence, bilingual subtitle track, workflow template,
 * and default setting exists before the very first HTTP request arrives.
 */
export function seedDatabaseSkeletonSync(): void {
  const db = getDb();
  ensureModelCatalogSeeded();

  const now = new Date().toISOString();
  const existingProj = db.prepare('SELECT id FROM projects WHERE id = ?').get(SHOWCASE_PROJECT_ID);
  if (!existingProj) {
    const anyProj = db.prepare('SELECT COUNT(*) as c FROM projects').get() as { c: number };
    if (anyProj.c === 0) {
      db.prepare(
        `INSERT INTO projects (id, name, description, status, target_fps, target_width, target_height, aspect_ratio, created_at, updated_at)
         VALUES (?, ?, ?, 'active', 24, 1280, 720, '16:9', ?, ?)`
      ).run(
        SHOWCASE_PROJECT_ID,
        'YoungKush Studio Showcase',
        'Production project seeded with locally rendered FFmpeg sample reels, stills, and bilingual English/Hebrew subtitle tracks.',
        now,
        now
      );
    }
  }

  const projectExists = db.prepare('SELECT id FROM projects WHERE id = ?').get(SHOWCASE_PROJECT_ID);
  if (projectExists) {
    const mediaDir = path.join(WORKSPACE_DIR, 'media');
    const foundImages = getSourceStudioImages();
    const insertedImageIds: string[] = [];

    for (const imgPath of foundImages) {
      const base = path.basename(imgPath);
      const dest = path.join(mediaDir, base);
      if (!fs.existsSync(dest)) {
        fs.copyFileSync(imgPath, dest);
      }

      const existingImg = db
        .prepare('SELECT id FROM media_assets WHERE project_id = ? AND filename = ?')
        .get(SHOWCASE_PROJECT_ID, base) as { id: string } | undefined;

      if (existingImg) {
        if (!base.includes('vertical')) insertedImageIds.push(existingImg.id);
        continue;
      }

      const imgId = `img_${base.replace(/[^a-z0-9]+/gi, '_').slice(0, 24)}`;
      const isPortrait = base.includes('vertical');
      const fileSize = fs.existsSync(dest) ? fs.statSync(dest).size : 0;

      db.prepare(
        `INSERT INTO media_assets (id, project_id, filename, original_name, file_path, media_type, source_type, duration, width, height, fps, codec, bitrate, audio_streams, subtitle_streams, aspect_ratio, file_size, thumbnail_path, tags_json, license_info, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, 'image', 'studio-asset', 0, ?, ?, 0, 'mjpeg', 0, 0, 0, ?, ?, '', ?, 'Studio generated asset (local)', '{}', ?)`
      ).run(
        imgId,
        SHOWCASE_PROJECT_ID,
        base,
        base,
        dest,
        isPortrait ? 768 : 1376,
        isPortrait ? 1376 : 768,
        isPortrait ? '9:16' : '16:9',
        fileSize,
        JSON.stringify(['b-roll', 'studio']),
        now
      );

      if (!isPortrait) insertedImageIds.push(imgId);
    }

    // Seed default timeline immediately so Render & Timeline Editor never 404 on cold boot
    const existingTl = db.prepare('SELECT id FROM timelines WHERE id = ?').get('tl_youngkush_main');
    if (!existingTl) {
      const skeletonClips = insertedImageIds.slice(0, 3).map((imgId, idx) => ({
        id: `clip_seed_${idx + 1}`,
        assetId: imgId,
        label: `Studio Scene ${idx + 1}`,
        startMs: idx * 2000,
        durationMs: 2000,
        trimStartMs: 0,
        volume: 1.0,
        speed: 1.0,
        transition: 'crossfade',
      }));

      const timelineTracks = [
        {
          id: 'track_v1',
          name: 'V1 Main Video',
          type: 'video',
          muted: false,
          hidden: false,
          clips: skeletonClips,
        },
        {
          id: 'track_a1',
          name: 'A1 Audio / Voiceover',
          type: 'audio',
          muted: false,
          hidden: false,
          clips: [],
        },
        {
          id: 'track_s1',
          name: 'S1 Subtitles',
          type: 'subtitle',
          muted: false,
          hidden: false,
          clips: [],
        },
      ];
      db.prepare(
        `INSERT INTO timelines (id, project_id, name, fps, width, height, tracks_json, duration_ms, updated_at)
         VALUES (?, ?, 'Main Edit Sequence', 24, 1280, 720, ?, ?, ?)`
      ).run(
        'tl_youngkush_main',
        SHOWCASE_PROJECT_ID,
        JSON.stringify(timelineTracks),
        Math.max(2000, skeletonClips.length * 2000),
        now
      );
    }

    // Seed bilingual EN + Hebrew RTL subtitle track immediately
    const subTrackId = 'sub_track_bilingual';
    const existingSub = db.prepare('SELECT id FROM subtitle_tracks WHERE id = ?').get(subTrackId);
    if (!existingSub) {
      db.prepare(
        `INSERT INTO subtitle_tracks (id, project_id, media_asset_id, name, language, direction, style_json, created_at, updated_at)
         VALUES (?, ?, ?, 'Main Captions (EN / HE)', 'en', 'ltr', ?, ?, ?)`
      ).run(subTrackId, SHOWCASE_PROJECT_ID, REEL_ASSET_ID, JSON.stringify(DEFAULT_SUBTITLE_STYLE), now, now);

      const segs = [
        {
          idx: 1,
          startMs: 200,
          endMs: 2000,
          text: 'Welcome to Creation Studio by YoungKush Studio M.A.',
          translatedText: 'ברוכים הבאים אל קריאיישן סטודיו מבית YoungKush Studio M.A.',
        },
        {
          idx: 2,
          startMs: 2100,
          endMs: 4000,
          text: 'Local scene breakdown and real-time FFmpeg production.',
          translatedText: 'פירוק סצנות מקומי והפקת FFmpeg בזמן אמת.',
        },
        {
          idx: 3,
          startMs: 4100,
          endMs: 5800,
          text: 'Ready to render clean 1080p masters and 9:16 Shorts.',
          translatedText: 'מוכן לרינדור מאסטר 1080p וסרטוני Shorts ביחס 9:16.',
        },
      ];
      const insertSeg = db.prepare(
        `INSERT INTO subtitle_segments (id, track_id, idx, start_ms, end_ms, text, translated_text, confidence, warnings_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0.98, '[]')`
      );
      for (const s of segs) {
        insertSeg.run(randomUUID(), subTrackId, s.idx, s.startMs, s.endMs, s.text, s.translatedText);
      }
    }
  }

  // Seed automation workflow templates
  const templates = [
    {
      id: 'wf_tmpl_full_pipeline',
      name: 'Analyze, Subtitle & Render 1080p',
      description: 'Runs FFmpeg scene intelligence, builds a bilingual subtitle pass, and exports a clean MP4 master.',
      steps: [
        { id: 's1', type: 'analyze_video', label: 'Run Video Intelligence', config: { threshold: 0.22 } },
        { id: 's2', type: 'generate_subtitles', label: 'Prepare Subtitle Track', config: { language: 'en' } },
        { id: 's3', type: 'render_timeline', label: 'Render 720p/1080p MP4 Master', config: { width: 1280, height: 720, codec: 'h264' } },
      ],
    },
    {
      id: 'wf_tmpl_shorts_factory',
      name: 'Extract & Render 9:16 Vertical Short',
      description: 'Identifies high-activity segments and crops/renders a vertical 9:16 clip ready for Reels and Shorts.',
      steps: [
        { id: 's1', type: 'analyze_video', label: 'Detect Candidate Highlights', config: {} },
        { id: 's2', type: 'render_short', label: 'Reframe & Render 9:16 Short', config: { format: '9:16', durationSec: 3 } },
      ],
    },
  ];
  for (const t of templates) {
    db.prepare(
      `INSERT OR IGNORE INTO workflows (id, project_id, name, description, steps_json, is_template, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(t.id, SHOWCASE_PROJECT_ID, t.name, t.description, JSON.stringify(t.steps), now, now);
  }

  const defaults: Record<string, unknown> = {
    offlineMode: false,
    defaultResolution: '1920x1080',
    defaultFps: 30,
    defaultCodec: 'h264',
    defaultCrf: 18,
    hardwareProfileOverride: 'auto',
    autoBackupEnabled: true,
  };
  for (const [k, v] of Object.entries(defaults)) {
    db.prepare(`INSERT OR IGNORE INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)`).run(
      k,
      JSON.stringify(v),
      now
    );
  }
}

/**
 * Asynchronous media & intelligence enrichment executed after server starts listening:
 * generates image thumbnails, creates sample_studio_reel.mp4, runs FFmpeg Video Intelligence,
 * upgrades the initial timeline clip if untouched, and notifies connected clients via SSE.
 */
export async function seedInitialStudioData(): Promise<void> {
  seedDatabaseSkeletonSync();
  const db = getDb();

  const projectExists = db.prepare('SELECT id FROM projects WHERE id = ?').get(SHOWCASE_PROJECT_ID);
  if (!projectExists) return;

  const now = new Date().toISOString();
  const mediaDir = path.join(WORKSPACE_DIR, 'media');
  const cacheDir = path.join(WORKSPACE_DIR, 'cache');
  const analysisDir = path.join(WORKSPACE_DIR, 'analysis');
  const foundImages = getSourceStudioImages();
  let changed = false;

  // 1. Generate image thumbnails and exact probed dimensions if not cached yet
  for (const imgPath of foundImages) {
    const base = path.basename(imgPath);
    const dest = path.join(mediaDir, base);
    const row = db
      .prepare('SELECT id, thumbnail_path FROM media_assets WHERE project_id = ? AND filename = ?')
      .get(SHOWCASE_PROJECT_ID, base) as { id: string; thumbnail_path: string } | undefined;
    if (!row) continue;

    const thumbPath = path.join(cacheDir, `${base}.thumb.jpg`);
    if (!row.thumbnail_path || !fs.existsSync(row.thumbnail_path)) {
      await generateThumbnail(dest, thumbPath, 0, 'image');
      if (fs.existsSync(thumbPath)) {
        const probe = await probeMedia(dest);
        db.prepare('UPDATE media_assets SET thumbnail_path = ?, width = ?, height = ?, aspect_ratio = ? WHERE id = ?').run(
          thumbPath,
          probe.width || 1280,
          probe.height || 720,
          probe.aspectRatio || '16:9',
          row.id
        );
        changed = true;
      }
    }
  }

  // 2. Ensure sample_studio_reel.mp4 exists and is valid
  const landscapeImgs = foundImages.filter((p) => !p.includes('vertical')).slice(0, 3);
  const reelPath = path.join(mediaDir, 'sample_studio_reel.mp4');

  if (landscapeImgs.length > 0) {
    let validReel = false;
    if (fs.existsSync(reelPath)) {
      const existingProbe = await probeMedia(reelPath);
      validReel = existingProbe.duration > 0.5 && existingProbe.width > 0;
    }
    if (!validReel) {
      if (fs.existsSync(reelPath)) fs.unlinkSync(reelPath);
      await createVideoFromImages(landscapeImgs, reelPath, {
        width: 1280,
        height: 720,
        fps: 24,
        secondsPerImage: 2.0,
        withAudioBed: true,
        kineticZoom: false,
      });
      changed = true;
    }

    const probe = await probeMedia(reelPath);
    const thumbPath = path.join(cacheDir, 'sample_studio_reel.thumb.jpg');
    if (!fs.existsSync(thumbPath)) {
      await generateThumbnail(reelPath, thumbPath, 1.0, 'video');
    }

    const existingReel = db.prepare('SELECT id FROM media_assets WHERE id = ?').get(REEL_ASSET_ID);
    if (!existingReel) {
      db.prepare(
        `INSERT INTO media_assets (id, project_id, filename, original_name, file_path, media_type, source_type, duration, width, height, fps, codec, bitrate, audio_streams, subtitle_streams, aspect_ratio, file_size, thumbnail_path, tags_json, license_info, metadata_json, created_at)
         VALUES (?, ?, 'sample_studio_reel.mp4', 'sample_studio_reel.mp4', ?, 'video', 'ffmpeg-sample', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Synthetic local FFmpeg sample', '{}', ?)`
      ).run(
        REEL_ASSET_ID,
        SHOWCASE_PROJECT_ID,
        reelPath,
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
        JSON.stringify(['reel', 'reference', '16:9']),
        now
      );
      changed = true;
    }

    // 3. Ensure Video Intelligence report exists
    const existingRep = db.prepare('SELECT id FROM analysis_reports WHERE id = ?').get('report_sample_reel');
    if (!existingRep) {
      const report = await analyzeVideo(reelPath, analysisDir, REEL_ASSET_ID);
      db.prepare(
        `INSERT INTO analysis_reports (id, project_id, media_asset_id, status, scene_count, shot_count, duration, avg_brightness, integrated_lufs, silence_regions_json, scenes_json, shots_json, contact_sheet_path, warnings_json, summary_text, created_at)
         VALUES (?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        'report_sample_reel',
        SHOWCASE_PROJECT_ID,
        REEL_ASSET_ID,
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
      changed = true;
    }

    // 4. Upgrade skeleton timeline to use sample_studio_reel.mp4 if user hasn't customized it
    const tl = db.prepare('SELECT tracks_json FROM timelines WHERE id = ?').get('tl_youngkush_main') as
      | { tracks_json: string }
      | undefined;
    if (tl) {
      const tracks = JSON.parse(tl.tracks_json || '[]') as Array<{
        id: string;
        type: string;
        clips: Array<{ id: string }>;
      }>;
      const vTrack = tracks.find((t) => t.type === 'video');
      const isSkeletonOnly =
        vTrack && vTrack.clips.length > 0 && vTrack.clips.every((c) => c.id.startsWith('clip_seed_'));
      if (isSkeletonOnly) {
        const upgradedTracks = tracks.map((t) =>
          t.type === 'video'
            ? {
                ...t,
                clips: [
                  {
                    id: 'clip_1',
                    assetId: REEL_ASSET_ID,
                    label: 'sample_studio_reel.mp4',
                    startMs: 0,
                    durationMs: Math.round(probe.duration * 1000),
                    trimStartMs: 0,
                    volume: 1.0,
                    speed: 1.0,
                    transition: 'crossfade',
                  },
                ],
              }
            : t
        );
        db.prepare('UPDATE timelines SET tracks_json = ?, duration_ms = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(upgradedTracks),
          Math.round(probe.duration * 1000),
          new Date().toISOString(),
          'tl_youngkush_main'
        );
        changed = true;
      }
    }
  }

  if (changed) {
    jobManager.emit('studio_refresh', { projectId: SHOWCASE_PROJECT_ID });
  }
}
