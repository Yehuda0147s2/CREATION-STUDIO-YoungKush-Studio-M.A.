import type {
  AnalysisReport,
  ExportRecord,
  MediaAsset,
  ModelDiscoveryResponse,
  Project,
  RemakePlan,
  StudioJob,
  SubtitleTrack,
  SystemDiagnostics,
  Timeline,
  TimelineTrack,
  WorkflowItem,
  WorkflowRun,
} from '../types/studio';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const errData = (await res.json()) as { error?: string };
      if (errData.error) msg = errData.error;
    } catch {
      // Ignore parse failure
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export const api = {
  getDiagnostics: () => request<SystemDiagnostics>('/api/system/diagnostics'),
  getSettings: () => request<Record<string, unknown>>('/api/settings'),
  updateSettings: (patch: Record<string, unknown>) =>
    request<{ ok: boolean }>('/api/settings', { method: 'PUT', body: JSON.stringify(patch) }),

  getProjects: () => request<Project[]>('/api/projects'),
  createProject: (data: {
    name: string;
    description: string;
    target_width?: number;
    target_height?: number;
    target_fps?: number;
    aspect_ratio?: string;
  }) => request<Project>('/api/projects', { method: 'POST', body: JSON.stringify(data) }),
  updateProject: (id: string, data: Partial<Project>) =>
    request<Project>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  duplicateProject: (id: string) =>
    request<Project>(`/api/projects/${id}/duplicate`, { method: 'POST' }),
  backupProject: (id: string) =>
    request<{ ok: boolean; backupPath: string; url: string }>(`/api/projects/${id}/backup`, { method: 'POST' }),
  deleteProject: (id: string) => request<{ ok: boolean }>(`/api/projects/${id}`, { method: 'DELETE' }),

  getMedia: (projectId: string) =>
    request<MediaAsset[]>(`/api/media?projectId=${encodeURIComponent(projectId)}`),
  uploadMedia: (projectId: string, files: FileList | File[]) => {
    const fd = new FormData();
    fd.append('projectId', projectId);
    for (const f of Array.from(files)) {
      fd.append('files', f);
    }
    return request<MediaAsset[]>('/api/media/upload', { method: 'POST', body: fd });
  },
  generateSampleMedia: (projectId: string, label?: string) =>
    request<MediaAsset>('/api/media/generate-sample', {
      method: 'POST',
      body: JSON.stringify({ projectId, label }),
    }),
  deleteMedia: (id: string) => request<{ ok: boolean }>(`/api/media/${id}`, { method: 'DELETE' }),

  getAnalyses: (projectId: string) =>
    request<AnalysisReport[]>(`/api/analysis?projectId=${encodeURIComponent(projectId)}`),
  runAnalysis: (projectId: string, mediaAssetId: string) =>
    request<AnalysisReport>('/api/analysis/run', {
      method: 'POST',
      body: JSON.stringify({ projectId, mediaAssetId }),
    }),

  getRemakePlans: (projectId: string) =>
    request<RemakePlan[]>(`/api/remaker?projectId=${encodeURIComponent(projectId)}`),
  generateRemakePlan: (payload: Record<string, unknown>) =>
    request<RemakePlan>('/api/remaker/generate', { method: 'POST', body: JSON.stringify(payload) }),
  updateRemakePlan: (id: string, payload: Record<string, unknown>) =>
    request<RemakePlan>(`/api/remaker/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  applyRemakeToTimeline: (id: string) =>
    request<Timeline>(`/api/remaker/${id}/apply-timeline`, { method: 'POST' }),

  generateFallbackVideo: (payload: Record<string, unknown>) =>
    request<MediaAsset & { notice?: string }>('/api/production/video-fallback', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  generateVoiceover: (payload: Record<string, unknown>) =>
    request<MediaAsset & { engineUsed: string; warning?: string }>('/api/production/voice', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSubtitleTracks: (projectId: string) =>
    request<SubtitleTrack[]>(`/api/subtitles/tracks?projectId=${encodeURIComponent(projectId)}`),
  createSubtitleTrack: (payload: {
    projectId: string;
    mediaAssetId?: string;
    name: string;
    language: string;
    direction: 'ltr' | 'rtl';
  }) => request<SubtitleTrack>('/api/subtitles/tracks', { method: 'POST', body: JSON.stringify(payload) }),
  addSubtitleSegment: (
    trackId: string,
    payload: { start_ms: number; end_ms: number; text: string; translated_text?: string }
  ) =>
    request(`/api/subtitles/tracks/${trackId}/segments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateSubtitleSegment: (segId: string, payload: Record<string, unknown>) =>
    request(`/api/subtitles/segments/${segId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteSubtitleSegment: (segId: string) =>
    request(`/api/subtitles/segments/${segId}`, { method: 'DELETE' }),
  translateSubtitleTrack: (trackId: string, sourceLang: string, targetLang: string) =>
    request<{ segments: unknown[]; warnings: string[] }>(`/api/subtitles/tracks/${trackId}/translate`, {
      method: 'POST',
      body: JSON.stringify({ sourceLang, targetLang }),
    }),
  importSubtitles: (trackId: string, content: string) =>
    request(`/api/subtitles/tracks/${trackId}/import`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),
  updateSubtitleStyle: (trackId: string, style: Record<string, unknown>) =>
    request(`/api/subtitles/tracks/${trackId}/style`, {
      method: 'PATCH',
      body: JSON.stringify(style),
    }),

  getTimelines: (projectId: string) =>
    request<Timeline[]>(`/api/editor/timelines?projectId=${encodeURIComponent(projectId)}`),
  saveTimeline: (id: string, payload: { tracks: TimelineTrack[]; fps?: number; width?: number; height?: number }) =>
    request<Timeline>(`/api/editor/timelines/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  startRender: (payload: Record<string, unknown>) =>
    request<{ jobId: string; status: string }>('/api/render/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getExports: (projectId: string) =>
    request<ExportRecord[]>(`/api/exports?projectId=${encodeURIComponent(projectId)}`),
  deleteExport: (id: string) => request<{ ok: boolean }>(`/api/exports/${id}`, { method: 'DELETE' }),

  getShortCandidates: (mediaAssetId: string) =>
    request<{
      candidates: Array<{
        id: string;
        label: string;
        startTimeSec: number;
        durationSec: number;
        scoreReason: string;
      }>;
    }>('/api/shorts/candidates', { method: 'POST', body: JSON.stringify({ mediaAssetId }) }),
  renderShort: (payload: Record<string, unknown>) =>
    request<{ jobId: string; status: string }>('/api/shorts/render', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  discoverModels: () => request<ModelDiscoveryResponse>('/api/models/discover'),
  registerModel: (payload: Record<string, unknown>) =>
    request('/api/models/register', { method: 'POST', body: JSON.stringify(payload) }),
  setDefaultModel: (id: string) => request(`/api/models/${id}/default`, { method: 'POST' }),
  testModel: (id: string) =>
    request<{ verified: boolean; status: string; message: string }>(`/api/models/${id}/test`, {
      method: 'POST',
    }),
  deleteModel: (id: string) => request(`/api/models/${id}`, { method: 'DELETE' }),
  writeOpencodeConfig: () =>
    request<{ ok: boolean; configPath: string }>('/api/opencode/write-config', { method: 'POST' }),

  getWorkflows: (projectId: string) =>
    request<WorkflowItem[]>(`/api/automation/workflows?projectId=${encodeURIComponent(projectId)}`),
  createWorkflow: (payload: Record<string, unknown>) =>
    request<WorkflowItem>('/api/automation/workflows', { method: 'POST', body: JSON.stringify(payload) }),
  runWorkflow: (id: string, projectId: string) =>
    request<{ jobId: string; runId: string }>(`/api/automation/workflows/${id}/run`, {
      method: 'POST',
      body: JSON.stringify({ projectId }),
    }),
  getWorkflowRuns: () => request<WorkflowRun[]>('/api/automation/runs'),

  getJobs: (projectId?: string) =>
    request<StudioJob[]>(`/api/jobs${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`),
  cancelJob: (id: string) => request<StudioJob>(`/api/jobs/${id}/cancel`, { method: 'POST' }),
};
