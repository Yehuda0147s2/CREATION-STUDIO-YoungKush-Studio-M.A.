import Database from 'better-sqlite3';
import path from 'node:path';
import { WORKSPACE_DIR, ensureStudioDirectories } from './paths';

let dbInstance: Database.Database | null = null;

export function getDb(customPath?: string): Database.Database {
  if (dbInstance && !customPath) return dbInstance;
  ensureStudioDirectories();
  const dbPath = customPath ?? path.join(WORKSPACE_DIR, 'creation_studio.db');
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  if (!customPath) {
    dbInstance = db;
  }
  return db;
}

export function runMigrations(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      target_fps INTEGER NOT NULL DEFAULT 30,
      target_width INTEGER NOT NULL DEFAULT 1920,
      target_height INTEGER NOT NULL DEFAULT 1080,
      aspect_ratio TEXT NOT NULL DEFAULT '16:9',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS media_assets (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      media_type TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'upload',
      duration REAL NOT NULL DEFAULT 0,
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      fps REAL NOT NULL DEFAULT 0,
      codec TEXT NOT NULL DEFAULT '',
      bitrate INTEGER NOT NULL DEFAULT 0,
      audio_streams INTEGER NOT NULL DEFAULT 0,
      subtitle_streams INTEGER NOT NULL DEFAULT 0,
      aspect_ratio TEXT NOT NULL DEFAULT '',
      file_size INTEGER NOT NULL DEFAULT 0,
      thumbnail_path TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      license_info TEXT NOT NULL DEFAULT 'User-supplied media',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS generated_assets (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      media_asset_id TEXT,
      generator_type TEXT NOT NULL,
      model_used TEXT NOT NULL,
      prompt TEXT NOT NULL DEFAULT '',
      negative_prompt TEXT NOT NULL DEFAULT '',
      seed INTEGER,
      settings_json TEXT NOT NULL DEFAULT '{}',
      license_info TEXT NOT NULL DEFAULT 'Local generated output',
      created_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS analysis_reports (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      media_asset_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed',
      scene_count INTEGER NOT NULL DEFAULT 0,
      shot_count INTEGER NOT NULL DEFAULT 0,
      duration REAL NOT NULL DEFAULT 0,
      avg_brightness REAL NOT NULL DEFAULT 0,
      integrated_lufs REAL NOT NULL DEFAULT -23,
      silence_regions_json TEXT NOT NULL DEFAULT '[]',
      scenes_json TEXT NOT NULL DEFAULT '[]',
      shots_json TEXT NOT NULL DEFAULT '[]',
      contact_sheet_path TEXT NOT NULL DEFAULT '',
      warnings_json TEXT NOT NULL DEFAULT '[]',
      summary_text TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (media_asset_id) REFERENCES media_assets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS remake_plans (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      source_asset_id TEXT,
      analysis_id TEXT,
      title TEXT NOT NULL,
      settings_json TEXT NOT NULL DEFAULT '{}',
      narrative_json TEXT NOT NULL DEFAULT '{}',
      script_text TEXT NOT NULL DEFAULT '',
      storyboard_json TEXT NOT NULL DEFAULT '[]',
      shot_list_json TEXT NOT NULL DEFAULT '[]',
      asset_matches_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS subtitle_tracks (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      media_asset_id TEXT,
      name TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'en',
      direction TEXT NOT NULL DEFAULT 'ltr',
      style_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS subtitle_segments (
      id TEXT PRIMARY KEY,
      track_id TEXT NOT NULL,
      idx INTEGER NOT NULL,
      start_ms INTEGER NOT NULL,
      end_ms INTEGER NOT NULL,
      text TEXT NOT NULL,
      translated_text TEXT NOT NULL DEFAULT '',
      confidence REAL NOT NULL DEFAULT 1.0,
      warnings_json TEXT NOT NULL DEFAULT '[]',
      FOREIGN KEY (track_id) REFERENCES subtitle_tracks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS timelines (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      fps INTEGER NOT NULL DEFAULT 30,
      width INTEGER NOT NULL DEFAULT 1920,
      height INTEGER NOT NULL DEFAULT 1080,
      tracks_json TEXT NOT NULL DEFAULT '[]',
      duration_ms INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      project_id TEXT,
      job_type TEXT NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      progress INTEGER NOT NULL DEFAULT 0,
      step_label TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      result_json TEXT NOT NULL DEFAULT '{}',
      logs_json TEXT NOT NULL DEFAULT '[]',
      error_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exports (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      job_id TEXT,
      export_type TEXT NOT NULL,
      format TEXT NOT NULL,
      resolution TEXT NOT NULL DEFAULT '',
      fps INTEGER NOT NULL DEFAULT 30,
      codec TEXT NOT NULL DEFAULT '',
      file_path TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      duration REAL NOT NULL DEFAULT 0,
      settings_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ai_models (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      provider TEXT NOT NULL,
      category TEXT NOT NULL,
      local_path TEXT NOT NULL DEFAULT '',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      min_ram_gb REAL NOT NULL DEFAULT 4,
      license_name TEXT NOT NULL DEFAULT 'Unknown',
      is_free_local INTEGER NOT NULL DEFAULT 1,
      is_installed INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'available',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workflows (
      id TEXT PRIMARY KEY,
      project_id TEXT,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      steps_json TEXT NOT NULL DEFAULT '[]',
      is_template INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workflow_runs (
      id TEXT PRIMARY KEY,
      workflow_id TEXT NOT NULL,
      project_id TEXT,
      status TEXT NOT NULL DEFAULT 'queued',
      current_step INTEGER NOT NULL DEFAULT 0,
      step_results_json TEXT NOT NULL DEFAULT '[]',
      logs_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  const applied = db
    .prepare('SELECT version FROM schema_migrations WHERE version = 1')
    .get();
  if (!applied) {
    db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
      1,
      new Date().toISOString()
    );
  }
}
