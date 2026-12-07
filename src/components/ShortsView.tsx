import React, { useState } from 'react';
import { Scissors, Sparkles } from 'lucide-react';
import { api } from '../api/client';
import type { MediaAsset, Project, SubtitleTrack, WorkspaceTab } from '../types/studio';

interface ShortsViewProps {
  project: Project | null;
  media: MediaAsset[];
  subtitleTracks: SubtitleTrack[];
  onNavigate: (tab: WorkspaceTab) => void;
}

export function ShortsView({ project, media, subtitleTracks, onNavigate }: ShortsViewProps) {
  const videos = media.filter((m) => m.media_type === 'video');
  const [sourceId, setSourceId] = useState(videos[0]?.id || '');
  const [targetFormat, setTargetFormat] = useState<'9:16' | '1:1' | '16:9'>('9:16');
  const [cropXPercent, setCropXPercent] = useState(50);
  const [startTimeSec, setStartTimeSec] = useState(0);
  const [durationSec, setDurationSec] = useState(3);
  const [subtitleTrackId, setSubtitleTrackId] = useState(subtitleTracks[0]?.id || '');
  const [candidates, setCandidates] = useState<
    Array<{ id: string; label: string; startTimeSec: number; durationSec: number; scoreReason: string }>
  >([]);
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);

  if (!project) {
    return (
      <div className="bg-[#13161B] border border-[#242933] rounded-xl p-8 text-center text-sm text-[#9AA2B2]">
        Select a project to create Shorts and Reels.
      </div>
    );
  }

  const activeSource = videos.find((v) => v.id === sourceId) || videos[0] || null;

  const handleFindHighlights = async () => {
    if (!activeSource) return;
    const res = await api.getShortCandidates(activeSource.id);
    setCandidates(res.candidates);
    if (res.candidates[0]) {
      setStartTimeSec(res.candidates[0].startTimeSec);
      setDurationSec(res.candidates[0].durationSec);
    }
  };

  const handleRenderShort = async () => {
    if (!activeSource) return;
    setBusy(true);
    setStatusMsg('');
    try {
      const res = await api.renderShort({
        projectId: project.id,
        mediaAssetId: activeSource.id,
        startTimeSec,
        durationSec,
        targetFormat,
        cropXPercent,
        subtitleTrackId: subtitleTrackId || undefined,
        title: `${activeSource.original_name.replace(/\.[^.]+$/, '')}_${targetFormat.replace(':', 'x')}`,
      });
      setStatusMsg(`Queued Short render job (${res.jobId}). Monitor progress in Render & Exports.`);
      onNavigate('exports');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to start Short render');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#242933] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[#F3F5F8]">Shorts & Social Video Creator</h1>
        <p className="mt-1 text-sm text-[#9AA2B2]">
          Reframe landscape footage into 9:16 Reels/Shorts or 1:1 square cuts with highlight detection and burned-in captions.
        </p>
      </div>

      {statusMsg && (
        <div className="px-4 py-2.5 rounded-lg bg-[#161A22] border border-[#2A3140] text-xs text-[#E6EAF0]">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="short-source" className="block text-xs font-medium text-[#B6BDCB]">
              Source Video
            </label>
            <div className="flex gap-2">
              <select
                id="short-source"
                value={activeSource?.id || ''}
                onChange={(e) => setSourceId(e.target.value)}
                className="flex-1 px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
              >
                {videos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.original_name} ({v.duration}s)
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleFindHighlights}
                disabled={!activeSource}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1D232E] hover:bg-[#252C3A] text-xs font-medium text-[#F3F5F8] whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#E59A2E]" />
                <span>Find Highlights</span>
              </button>
            </div>
          </div>

          {candidates.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-[#B6BDCB]">Candidate Highlight Clips</div>
              <div className="space-y-1.5">
                {candidates.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setStartTimeSec(c.startTimeSec);
                      setDurationSec(c.durationSec);
                    }}
                    className="w-full text-left p-2.5 rounded-lg bg-[#0B0D10] border border-[#242933] hover:border-[#E59A2E] text-xs"
                  >
                    <div className="flex justify-between font-medium text-[#F3F5F8]">
                      <span>{c.label}</span>
                      <span className="font-mono tabular-nums text-[#F6B856]">
                        {c.startTimeSec}s · {c.durationSec}s
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#7B8496]">{c.scoreReason}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            {(['9:16', '1:1', '16:9'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setTargetFormat(fmt)}
                className={`py-2 rounded-lg border text-xs font-mono font-medium transition-colors ${
                  targetFormat === fmt
                    ? 'bg-[#E59A2E]/15 border-[#E59A2E] text-[#F6B856]'
                    : 'bg-[#0B0D10] border-[#262B35] text-[#9AA2B2]'
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="short-start" className="block text-xs text-[#B6BDCB] mb-1">
                Start Offset (s)
              </label>
              <input
                id="short-start"
                type="number"
                min={0}
                step={0.5}
                value={startTimeSec}
                onChange={(e) => setStartTimeSec(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs font-mono text-[#F3F5F8]"
              />
            </div>
            <div>
              <label htmlFor="short-dur" className="block text-xs text-[#B6BDCB] mb-1">
                Clip Duration (s)
              </label>
              <input
                id="short-dur"
                type="number"
                min={1}
                max={60}
                step={0.5}
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs font-mono text-[#F3F5F8]"
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs text-[#B6BDCB] mb-1">
              <label htmlFor="short-crop-x">Horizontal Crop Focal Point</label>
              <span className="font-mono tabular-nums">{cropXPercent}%</span>
            </div>
            <input
              id="short-crop-x"
              type="range"
              min={0}
              max={100}
              value={cropXPercent}
              onChange={(e) => setCropXPercent(Number(e.target.value))}
              className="w-full accent-[#E59A2E]"
            />
          </div>

          <div>
            <label htmlFor="short-subs" className="block text-xs text-[#B6BDCB] mb-1">
              Burn-In Caption Track (Optional)
            </label>
            <select
              id="short-subs"
              value={subtitleTrackId}
              onChange={(e) => setSubtitleTrackId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
            >
              <option value="">No burned-in captions</option>
              {subtitleTracks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleRenderShort}
            disabled={busy || !activeSource}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#E59A2E] hover:bg-[#F0A83C] disabled:opacity-40 text-[#0B0D10] text-xs font-semibold"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>{busy ? 'Queueing Render...' : `Render ${targetFormat} Short`}</span>
          </button>
        </div>

        {/* Live Crop Framing Preview */}
        <div className="lg:col-span-6 bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-3">
          <div className="text-sm font-semibold text-[#F3F5F8]">Reframe Composition Preview ({targetFormat})</div>
          <div className="flex justify-center bg-[#0B0D10] border border-[#242933] rounded-xl p-6">
            <div
              className={`relative overflow-hidden rounded-lg border-2 border-[#E59A2E] bg-black ${
                targetFormat === '9:16'
                  ? 'w-[220px] aspect-[9/16]'
                  : targetFormat === '1:1'
                    ? 'w-[300px] aspect-square'
                    : 'w-full aspect-video'
              }`}
            >
              {activeSource ? (
                <video
                  src={activeSource.url}
                  controls
                  style={{ objectPosition: `${cropXPercent}% 50%` }}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs text-[#7B8496]">
                  No video loaded
                </div>
              )}
            </div>
          </div>
          <p className="text-xs text-[#8B93A4]">
            Originals remain untouched in workspace/media; exports are written to exports/shorts without watermarks.
          </p>
        </div>
      </div>
    </div>
  );
}
