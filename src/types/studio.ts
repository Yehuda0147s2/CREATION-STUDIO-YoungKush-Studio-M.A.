export type WorkspaceTab =
  | 'projects'
  | 'media'
  | 'analysis'
  | 'remaker'
  | 'production'
  | 'subtitles'
  | 'editor'
  | 'shorts'
  | 'exports'
  | 'automation'
  | 'models'
  | 'settings';

export interface Project {
  id: string;
  name: string;
  description: string;
  status: string;
  target_fps: number;
  target_width: number;
  target_height: number;
  aspect_ratio: string;
  created_at: string;
  updated_at: string;
}

export interface MediaAsset {
  id: string;
  project_id: string;
  filename: string;
  original_name: string;
  file_path: string;
  media_type: 'video' | 'audio' | 'image' | 'unknown';
  source_type: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  codec: string;
  bitrate: number;
  audio_streams: number;
  subtitle_streams: number;
  aspect_ratio: string;
  file_size: number;
  thumbnail_path: string;
  tags_json: string;
  license_info: string;
  created_at: string;
  url: string;
  thumbnail_url: string;
}

export interface AnalyzedScene {
  index: number;
  startTime: number;
  endTime: number;
  duration: number;
  confidence: number;
  thumbnail_url?: string;
  observation: string;
  motionEstimate: 'low' | 'moderate' | 'high';
}

export interface AnalysisReport {
  id: string;
  project_id: string;
  media_asset_id: string;
  status: string;
  scene_count: number;
  shot_count: number;
  duration: number;
  avg_brightness: number;
  integrated_lufs: number;
  silence_regions_json: string;
  scenes_json: string;
  shots_json: string;
  contact_sheet_url: string;
  warnings_json: string;
  summary_text: string;
  created_at: string;
  scenes: AnalyzedScene[];
}

export interface RemakePlan {
  id: string;
  project_id: string;
  source_asset_id: string | null;
  analysis_id: string | null;
  title: string;
  settings_json: string;
  narrative_json: string;
  script_text: string;
  storyboard_json: string;
  shot_list_json: string;
  asset_matches_json: string;
  created_at: string;
  updated_at: string;
}

export interface SubtitleSegment {
  id: string;
  track_id: string;
  idx: number;
  start_ms: number;
  end_ms: number;
  text: string;
  translated_text: string;
  confidence: number;
  warnings_json: string;
}

export interface SubtitleTrack {
  id: string;
  project_id: string;
  media_asset_id: string | null;
  name: string;
  language: string;
  direction: 'ltr' | 'rtl';
  style_json: string;
  created_at: string;
  updated_at: string;
  segments: SubtitleSegment[];
}

export interface TimelineClip {
  id: string;
  assetId: string;
  label: string;
  startMs: number;
  durationMs: number;
  trimStartMs: number;
  volume: number;
  speed: number;
  transition?: string;
}

export interface TimelineTrack {
  id: string;
  name: string;
  type: 'video' | 'audio' | 'subtitle';
  muted: boolean;
  hidden: boolean;
  clips: TimelineClip[];
}

export interface Timeline {
  id: string;
  project_id: string;
  name: string;
  fps: number;
  width: number;
  height: number;
  tracks_json: string;
  duration_ms: number;
  updated_at: string;
}

export interface StudioJob {
  id: string;
  project_id: string | null;
  job_type: string;
  title: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  step_label: string;
  result_json: string;
  logs_json: string;
  error_message: string;
  created_at: string;
  updated_at: string;
}

export interface ExportRecord {
  id: string;
  project_id: string;
  job_id: string | null;
  export_type: string;
  format: string;
  resolution: string;
  fps: number;
  codec: string;
  file_path: string;
  file_size: number;
  duration: number;
  created_at: string;
  url: string;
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
  hardwareProfile: 'low-resource' | 'standard' | 'high-performance';
  ffmpegEncoders: string[];
  tools: Array<{
    name: string;
    category: string;
    available: boolean;
    path: string;
    version: string;
    note: string;
  }>;
  offlineMode: boolean;
}

export interface ModelDiscoveryResponse {
  offlineMode: boolean;
  localFiles: Array<{ name: string; path: string; sizeBytes: number }>;
  providers: Array<{
    id: string;
    name: string;
    endpoint: string;
    isLocal: boolean;
    reachable: boolean;
    authRequired: boolean;
    pricingTier: string;
    models: Array<{ name: string; sizeBytes?: number; license: string }>;
    error?: string;
  }>;
  opencode: {
    installed: boolean;
    path: string;
    version: string;
    configTemplate: Record<string, unknown>;
  };
  catalog: Array<{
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
  }>;
}

export interface WorkflowItem {
  id: string;
  project_id: string | null;
  name: string;
  description: string;
  steps_json: string;
  is_template: number;
  created_at: string;
  updated_at: string;
}

export interface WorkflowRun {
  id: string;
  workflow_id: string;
  project_id: string | null;
  status: string;
  current_step: number;
  step_results_json: string;
  logs_json: string;
  created_at: string;
}
