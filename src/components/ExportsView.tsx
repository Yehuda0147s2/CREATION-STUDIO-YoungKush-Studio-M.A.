import React, { useState } from 'react';
import { Download, PlaySquare, Trash2, XCircle } from 'lucide-react';
import { api } from '../api/client';
import type { ExportRecord, Project, StudioJob, SubtitleTrack } from '../types/studio';
import { formatBytes, formatSeconds } from '../utils/formatters';

interface ExportsViewProps {
  project: Project | null;
  jobs: StudioJob[];
  exportsList: ExportRecord[];
  subtitleTracks: SubtitleTrack[];
  onRefresh: () => Promise<void>;
}

export function ExportsView({
  project,
  jobs,
  exportsList,
  subtitleTracks,
  onRefresh,
}: ExportsViewProps) {
  const [resolution, setResolution] = useState('1280x720');
  const [fps, setFps] = useState(24);
  const [codec, setCodec] = useState<'h264' | 'h265' | 'vp9' | 'prores'>('h264');
  const [format, setFormat] = useState<'mp4' | 'mov' | 'mkv' | 'webm'>('mp4');
  const [crf, setCrf] = useState(19);
  const [subtitleTrackId, setSubtitleTrackId] = useState('');
  const [useTranslated, setUseTranslated] = useState(false);
  const [title, setTitle] = useState('youngkush_master');
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState('');

  if (!project) {
    return (
      <div className="bg-[#13161B] border border-[#242933] rounded-xl p-8 text-center text-sm text-[#9AA2B2]">
        Select a project to render and inspect exports.
      </div>
    );
  }

  const handleStartRender = async (e: React.FormEvent) => {
    e.preventDefault();
    setLaunching(true);
    setError('');
    try {
      const [w, h] = resolution.split('x').map(Number);
      await api.startRender({
        projectId: project.id,
        width: w || 1280,
        height: h || 720,
        fps,
        codec,
        format,
        crf,
        subtitleTrackId: subtitleTrackId || undefined,
        useTranslatedSubtitles: useTranslated,
        title,
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start render');
    } finally {
      setLaunching(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#242933] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[#F3F5F8]">Render Queue & Export Manager</h1>
        <p className="mt-1 text-sm text-[#9AA2B2]">
          Full-quality local FFmpeg rendering with live progress tracking, cancellation, and zero watermarks.
        </p>
      </div>

      {error && (
        <div className="px-4 py-2.5 rounded-lg bg-red-950/50 border border-red-800/60 text-xs text-red-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Render Preset Launcher */}
        <form
          onSubmit={handleStartRender}
          className="lg:col-span-5 bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F5F8]">
            <PlaySquare className="w-4 h-4 text-[#E59A2E]" />
            <span>Master Render Configuration</span>
          </div>

          <div>
            <label htmlFor="render-title" className="block text-xs text-[#B6BDCB] mb-1">
              Export File Prefix
            </label>
            <input
              id="render-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="render-res" className="block text-xs text-[#B6BDCB] mb-1">
                Resolution
              </label>
              <select
                id="render-res"
                value={resolution}
                onChange={(e) => setResolution(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs font-mono text-[#F3F5F8]"
              >
                <option value="1280x720">720p (1280×720)</option>
                <option value="1920x1080">1080p (1920×1080)</option>
                <option value="2560x1440">1440p (2560×1440)</option>
                <option value="3840x2160">4K UHD (3840×2160)</option>
              </select>
            </div>
            <div>
              <label htmlFor="render-fps" className="block text-xs text-[#B6BDCB] mb-1">
                Frame Rate
              </label>
              <select
                id="render-fps"
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs font-mono text-[#F3F5F8]"
              >
                <option value={24}>24 FPS</option>
                <option value={25}>25 FPS</option>
                <option value={30}>30 FPS</option>
                <option value={50}>50 FPS</option>
                <option value={60}>60 FPS</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="render-codec" className="block text-xs text-[#B6BDCB] mb-1">
                Codec
              </label>
              <select
                id="render-codec"
                value={codec}
                onChange={(e) => {
                  const next = e.target.value as 'h264' | 'h265' | 'vp9' | 'prores';
                  setCodec(next);
                  if (next === 'vp9') setFormat('webm');
                  else if (next === 'prores') setFormat('mov');
                }}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
              >
                <option value="h264">H.264</option>
                <option value="h265">H.265 / HEVC</option>
                <option value="vp9">VP9</option>
                <option value="prores">Apple ProRes</option>
              </select>
            </div>
            <div>
              <label htmlFor="render-format" className="block text-xs text-[#B6BDCB] mb-1">
                Container
              </label>
              <select
                id="render-format"
                value={format}
                onChange={(e) => setFormat(e.target.value as 'mp4' | 'mov' | 'mkv' | 'webm')}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs uppercase font-mono text-[#F3F5F8]"
              >
                <option value="mp4">MP4</option>
                <option value="mov">MOV</option>
                <option value="mkv">MKV</option>
                <option value="webm">WebM</option>
              </select>
            </div>
            <div>
              <label htmlFor="render-crf" className="block text-xs text-[#B6BDCB] mb-1">
                CRF Quality
              </label>
              <input
                id="render-crf"
                type="number"
                min={10}
                max={32}
                value={crf}
                onChange={(e) => setCrf(Number(e.target.value))}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs font-mono text-[#F3F5F8]"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="render-sub-track" className="block text-xs text-[#B6BDCB]">
              Hardcoded Subtitle Track (libass)
            </label>
            <select
              id="render-sub-track"
              value={subtitleTrackId}
              onChange={(e) => setSubtitleTrackId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
            >
              <option value="">None (clean video master)</option>
              {subtitleTracks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            {subtitleTrackId && (
              <label className="inline-flex items-center gap-2 text-xs text-[#C8CFD9] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useTranslated}
                  onChange={(e) => setUseTranslated(e.target.checked)}
                />
                <span>Use Hebrew / translated text for burn-in</span>
              </label>
            )}
          </div>

          <p className="text-[11px] text-[#7B8496]">
            Note: Scaling up above source resolution preserves framing geometry without claiming synthetic detail recovery.
          </p>

          <button
            type="submit"
            disabled={launching}
            className="w-full py-2.5 px-4 rounded-lg bg-[#E59A2E] hover:bg-[#F0A83C] disabled:opacity-40 text-[#0B0D10] text-xs font-semibold"
          >
            {launching ? 'Starting FFmpeg Job...' : 'Queue Master Render'}
          </button>
        </form>

        {/* Live Job Monitor */}
        <div className="lg:col-span-7 bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-4">
          <div className="text-sm font-semibold text-[#F3F5F8]">Background Job Queue</div>
          {jobs.length === 0 ? (
            <p className="text-xs text-[#8B93A4]">No background jobs queued yet.</p>
          ) : (
            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
              {jobs.slice(0, 10).map((job) => (
                <div key={job.id} className="p-3.5 rounded-lg bg-[#0B0D10] border border-[#242933] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-[#F3F5F8] truncate">{job.title}</div>
                    <div className="flex items-center gap-2 shrink-0 text-xs font-mono tabular-nums">
                      <span
                        className={
                          job.status === 'completed'
                            ? 'text-emerald-400'
                            : job.status === 'failed'
                              ? 'text-red-400'
                              : 'text-[#F6B856]'
                        }
                      >
                        {job.status} · {job.progress}%
                      </span>
                      {(job.status === 'running' || job.status === 'queued') && (
                        <button
                          type="button"
                          aria-label={`Cancel job ${job.title}`}
                          onClick={() => api.cancelJob(job.id)}
                          className="text-red-400 hover:text-red-300"
                        >
                          <XCircle className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#1C212B] overflow-hidden">
                    <div
                      style={{ width: `${job.progress}%` }}
                      className={`h-full transition-all ${
                        job.status === 'failed'
                          ? 'bg-red-500'
                          : job.status === 'completed'
                            ? 'bg-emerald-500'
                            : 'bg-[#E59A2E]'
                      }`}
                    />
                  </div>
                  <div className="text-[11px] text-[#8B93A4] truncate">
                    {job.error_message || job.step_label}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Completed Exports Table */}
      <div className="bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-4">
        <div className="text-sm font-semibold text-[#F3F5F8]">Completed Exports</div>
        {exportsList.length === 0 ? (
          <p className="text-xs text-[#8B93A4]">Rendered videos and Shorts will appear here for playback and download.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {exportsList.map((exp) => (
              <div key={exp.id} className="bg-[#0B0D10] border border-[#242933] rounded-xl overflow-hidden">
                <div className="aspect-video bg-black">
                  <video src={exp.url} controls className="w-full h-full object-contain" />
                </div>
                <div className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="font-semibold text-[#F3F5F8] uppercase">{exp.format} · {exp.codec}</span>
                    <span className="text-[#9AA2B2]">{exp.resolution} · {exp.fps} FPS</span>
                  </div>
                  <div className="text-xs text-[#8B93A4] font-mono tabular-nums">
                    {formatSeconds(exp.duration)} · {formatBytes(exp.file_size)}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#1D222B]">
                    <a
                      href={exp.url}
                      download
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F6B856] hover:underline"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download File</span>
                    </a>
                    <button
                      type="button"
                      aria-label={`Delete export ${exp.id}`}
                      onClick={async () => {
                        await api.deleteExport(exp.id);
                        await onRefresh();
                      }}
                      className="p-1 text-[#7B8496] hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
