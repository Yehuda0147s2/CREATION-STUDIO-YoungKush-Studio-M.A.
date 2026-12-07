import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Pause,
  Play,
  Plus,
  Redo2,
  Save,
  Scissors,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../api/client';
import type { MediaAsset, Project, Timeline, TimelineClip, TimelineTrack, WorkspaceTab } from '../types/studio';
import { computeTimelineDurationMs, formatTimecode } from '../utils/formatters';

interface EditorViewProps {
  project: Project | null;
  media: MediaAsset[];
  timelines: Timeline[];
  onRefresh: () => Promise<void>;
  onNavigate: (tab: WorkspaceTab) => void;
}

export function EditorView({ project, media, timelines, onRefresh, onNavigate }: EditorViewProps) {
  const activeTimeline = timelines[0] || null;
  const videoRef = useRef<HTMLVideoElement>(null);
  const waveformCanvasRef = useRef<HTMLCanvasElement>(null);

  const [tracks, setTracks] = useState<TimelineTrack[]>([]);
  const [undoStack, setUndoStack] = useState<TimelineTrack[][]>([]);
  const [redoStack, setRedoStack] = useState<TimelineTrack[][]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [playheadMs, setPlayheadMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [zoomPxPerSec, setZoomPxPerSec] = useState(64);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    if (activeTimeline) {
      try {
        const parsed = JSON.parse(activeTimeline.tracks_json || '[]') as TimelineTrack[];
        setTracks(parsed);
        setUndoStack([]);
        setRedoStack([]);
      } catch {
        setTracks([]);
      }
    }
  }, [activeTimeline?.id, activeTimeline?.tracks_json]);

  const totalDurationMs = Math.max(4000, computeTimelineDurationMs(tracks));

  // Draw deterministic timeline ruler + audio waveform envelope on Canvas
  useEffect(() => {
    const canvas = waveformCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#0E1117';
    ctx.fillRect(0, 0, width, height);

    const totalSec = Math.ceil(totalDurationMs / 1000);
    ctx.strokeStyle = '#242933';
    ctx.fillStyle = '#7B8496';
    ctx.font = '10px JetBrains Mono, monospace';

    for (let s = 0; s <= totalSec; s++) {
      const x = s * zoomPxPerSec;
      if (x > width) break;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 18);
      ctx.stroke();
      ctx.fillText(`${s}s`, x + 4, 12);
    }

    // Draw subtle waveform bars across clip durations
    const vTrack = tracks.find((t) => t.type === 'video');
    if (vTrack) {
      ctx.fillStyle = 'rgba(229, 154, 46, 0.35)';
      for (const c of vTrack.clips) {
        const startX = (c.startMs / 1000) * zoomPxPerSec;
        const clipW = (c.durationMs / 1000) * zoomPxPerSec;
        for (let bx = startX; bx < startX + clipW; bx += 5) {
          const amp = 6 + Math.abs(Math.sin(bx * 0.19) * Math.cos(bx * 0.07)) * 18;
          ctx.fillRect(bx, height - amp - 4, 2.5, amp);
        }
      }
    }
  }, [tracks, totalDurationMs, zoomPxPerSec]);

  if (!project || !activeTimeline) {
    return (
      <div className="bg-[#13161B] border border-[#242933] rounded-xl p-8 text-center space-y-3">
        <p className="text-sm text-[#9AA2B2]">Select or create a project sequence to begin timeline editing.</p>
        <button
          type="button"
          onClick={() => onNavigate('projects')}
          className="px-4 py-2 rounded-lg bg-[#E59A2E] text-[#0B0D10] text-xs font-semibold"
        >
          Manage Projects
        </button>
      </div>
    );
  }

  const commitTracks = (next: TimelineTrack[]) => {
    setUndoStack((u) => [...u.slice(-19), tracks]);
    setRedoStack([]);
    setTracks(next);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [tracks, ...r]);
    setUndoStack((u) => u.slice(0, -1));
    setTracks(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[0];
    setUndoStack((u) => [...u, tracks]);
    setRedoStack((r) => r.slice(1));
    setTracks(next);
  };

  const videoTrack = tracks.find((t) => t.type === 'video');
  const activeClipAtPlayhead =
    videoTrack?.clips.find((c) => playheadMs >= c.startMs && playheadMs <= c.startMs + c.durationMs) ||
    videoTrack?.clips[0] ||
    null;
  const activeAsset = activeClipAtPlayhead
    ? media.find((m) => m.id === activeClipAtPlayhead.assetId) || null
    : null;

  const selectedClip = tracks.flatMap((t) => t.clips).find((c) => c.id === selectedClipId) || null;

  const addClipToTimeline = (asset: MediaAsset) => {
    const targetType = asset.media_type === 'audio' ? 'audio' : 'video';
    const next = tracks.map((t) => {
      if (t.type !== targetType) return t;
      const startMs = t.clips.reduce((max, c) => Math.max(max, c.startMs + c.durationMs), 0);
      const durMs = Math.max(1500, Math.round((asset.duration || 3) * 1000));
      const newClip: TimelineClip = {
        id: `clip_${Date.now().toString(36)}`,
        assetId: asset.id,
        label: asset.original_name,
        startMs,
        durationMs: durMs,
        trimStartMs: 0,
        volume: 1.0,
        speed: 1.0,
        transition: 'crossfade',
      };
      return { ...t, clips: [...t.clips, newClip] };
    });
    commitTracks(next);
  };

  const updateSelectedClip = (patch: Partial<TimelineClip>) => {
    if (!selectedClipId) return;
    const next = tracks.map((t) => ({
      ...t,
      clips: t.clips.map((c) => (c.id === selectedClipId ? { ...c, ...patch } : c)),
    }));
    commitTracks(next);
  };

  const moveSelectedClip = (dir: -1 | 1) => {
    if (!selectedClipId) return;
    const next = tracks.map((t) => {
      const idx = t.clips.findIndex((c) => c.id === selectedClipId);
      if (idx === -1) return t;
      const targetIdx = idx + dir;
      if (targetIdx < 0 || targetIdx >= t.clips.length) return t;
      const arr = [...t.clips];
      const [item] = arr.splice(idx, 1);
      arr.splice(targetIdx, 0, item);
      let cursor = 0;
      const reflowed = arr.map((c) => {
        const updated = { ...c, startMs: cursor };
        cursor += c.durationMs;
        return updated;
      });
      return { ...t, clips: reflowed };
    });
    commitTracks(next);
  };

  const splitSelectedClip = () => {
    if (!selectedClip) return;
    const half = Math.max(500, Math.round(selectedClip.durationMs / 2));
    const next = tracks.map((t) => {
      const idx = t.clips.findIndex((c) => c.id === selectedClip.id);
      if (idx === -1) return t;
      const first: TimelineClip = { ...selectedClip, durationMs: half };
      const second: TimelineClip = {
        ...selectedClip,
        id: `clip_${Date.now().toString(36)}`,
        startMs: selectedClip.startMs + half,
        durationMs: Math.max(500, selectedClip.durationMs - half),
        trimStartMs: selectedClip.trimStartMs + half,
      };
      const copy = [...t.clips];
      copy.splice(idx, 1, first, second);
      return { ...t, clips: copy };
    });
    commitTracks(next);
  };

  const deleteSelectedClip = () => {
    if (!selectedClipId) return;
    const next = tracks.map((t) => ({
      ...t,
      clips: t.clips.filter((c) => c.id !== selectedClipId),
    }));
    setSelectedClipId(null);
    commitTracks(next);
  };

  const handleSaveTimeline = async () => {
    setSaving(true);
    setStatusMsg('');
    try {
      await api.saveTimeline(activeTimeline.id, { tracks });
      await onRefresh();
      setStatusMsg('Timeline project state saved.');
    } finally {
      setSaving(false);
    }
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => undefined);
      setIsPlaying(true);
    } else {
      v.pause();
      setIsPlaying(false);
    }
  };

  const canvasWidth = Math.max(780, Math.ceil((totalDurationMs / 1000) * zoomPxPerSec) + 80);

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#242933] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F3F5F8]">Non-Linear Timeline Editor</h1>
          <p className="mt-1 text-sm text-[#9AA2B2]">
            Multi-track sequence editing with non-destructive clip trimming, speed, volume, undo/redo, and FFmpeg master rendering.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            aria-label="Undo edit"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            className="p-2 rounded-lg border border-[#262B35] text-[#C8CFD9] disabled:opacity-40 hover:bg-[#1A1E25]"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Redo edit"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            className="p-2 rounded-lg border border-[#262B35] text-[#C8CFD9] disabled:opacity-40 hover:bg-[#1A1E25]"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleSaveTimeline}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1D232E] hover:bg-[#252C3A] text-xs font-semibold text-[#F3F5F8]"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Sequence'}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('exports')}
            className="px-3.5 py-2 rounded-lg bg-[#E59A2E] hover:bg-[#F0A83C] text-[#0B0D10] text-xs font-semibold"
          >
            Export & Render
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="px-4 py-2 rounded-lg bg-[#161A22] border border-[#2A3140] text-xs text-[#E6EAF0]">
          {statusMsg}
        </div>
      )}

      {/* Top Split: Asset Bin + Video Preview Monitor + Clip Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Media Bin */}
        <div className="lg:col-span-3 bg-[#13161B] border border-[#242933] rounded-xl p-4 space-y-3 max-h-[360px] overflow-y-auto">
          <div className="text-xs font-semibold text-[#F3F5F8]">Project Asset Bin</div>
          <div className="space-y-2">
            {media.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#0B0D10] border border-[#242933]"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#E6EAF0] truncate">{m.original_name}</div>
                  <div className="text-[11px] font-mono text-[#7B8496]">
                    {m.media_type} · {m.duration > 0 ? `${m.duration}s` : 'still'}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Add ${m.original_name} to timeline`}
                  onClick={() => addClipToTimeline(m)}
                  className="p-1.5 rounded bg-[#1D232E] hover:bg-[#E59A2E] hover:text-[#0B0D10] text-[#E6EAF0] shrink-0 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Video Monitor */}
        <div className="lg:col-span-6 bg-[#13161B] border border-[#242933] rounded-xl p-4 flex flex-col justify-between space-y-3">
          <div className="aspect-video bg-[#0B0D10] rounded-lg overflow-hidden border border-[#242933] flex items-center justify-center">
            {activeAsset?.media_type === 'video' ? (
              <video
                ref={videoRef}
                key={activeAsset.url}
                src={activeAsset.url}
                onTimeUpdate={(e) => setPlayheadMs(Math.round(e.currentTarget.currentTime * 1000))}
                onEnded={() => setIsPlaying(false)}
                className="w-full h-full object-contain"
              />
            ) : activeAsset?.media_type === 'image' ? (
              <img src={activeAsset.url} alt={activeAsset.original_name} className="w-full h-full object-contain" />
            ) : (
              <span className="text-xs text-[#7B8496]">Add a video or image clip to preview</span>
            )}
          </div>

          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E59A2E] text-[#0B0D10] text-xs font-semibold"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <span className="text-xs font-mono tabular-nums text-[#F3F5F8]">
                {formatTimecode(playheadMs)} / {formatTimecode(totalDurationMs)}
              </span>
            </div>

            <div className="flex items-center gap-2 text-xs text-[#8B93A4]">
              <label htmlFor="timeline-zoom">Zoom</label>
              <input
                id="timeline-zoom"
                type="range"
                min={32}
                max={160}
                value={zoomPxPerSec}
                onChange={(e) => setZoomPxPerSec(Number(e.target.value))}
                className="w-24 accent-[#E59A2E]"
              />
            </div>
          </div>
        </div>

        {/* Selected Clip Inspector */}
        <div className="lg:col-span-3 bg-[#13161B] border border-[#242933] rounded-xl p-4 space-y-3">
          <div className="text-xs font-semibold text-[#F3F5F8]">Clip Inspector</div>
          {selectedClip ? (
            <div className="space-y-3 text-xs">
              <div className="font-medium text-[#F6B856] truncate">{selectedClip.label}</div>
              <div>
                <label htmlFor="clip-dur" className="block text-[#8B93A4] mb-1">
                  Duration (ms)
                </label>
                <input
                  id="clip-dur"
                  type="number"
                  min={500}
                  step={100}
                  value={selectedClip.durationMs}
                  onChange={(e) => updateSelectedClip({ durationMs: Math.max(500, Number(e.target.value)) })}
                  className="w-full px-2.5 py-1.5 rounded bg-[#0B0D10] border border-[#262B35] font-mono text-[#F3F5F8]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="clip-speed" className="block text-[#8B93A4] mb-1">
                    Speed
                  </label>
                  <input
                    id="clip-speed"
                    type="number"
                    min={0.5}
                    max={2}
                    step={0.1}
                    value={selectedClip.speed}
                    onChange={(e) => updateSelectedClip({ speed: Number(e.target.value) })}
                    className="w-full px-2 py-1.5 rounded bg-[#0B0D10] border border-[#262B35] font-mono text-[#F3F5F8]"
                  />
                </div>
                <div>
                  <label htmlFor="clip-vol" className="block text-[#8B93A4] mb-1">
                    Volume
                  </label>
                  <input
                    id="clip-vol"
                    type="number"
                    min={0}
                    max={2}
                    step={0.1}
                    value={selectedClip.volume}
                    onChange={(e) => updateSelectedClip({ volume: Number(e.target.value) })}
                    className="w-full px-2 py-1.5 rounded bg-[#0B0D10] border border-[#262B35] font-mono text-[#F3F5F8]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-2">
                <button
                  type="button"
                  onClick={() => moveSelectedClip(-1)}
                  className="px-2 py-1.5 rounded border border-[#262B35] text-[#E6EAF0] hover:bg-[#1A1E25]"
                  aria-label="Move clip earlier"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveSelectedClip(1)}
                  className="px-2 py-1.5 rounded border border-[#262B35] text-[#E6EAF0] hover:bg-[#1A1E25]"
                  aria-label="Move clip later"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={splitSelectedClip}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#262B35] text-[#E6EAF0] hover:bg-[#1A1E25]"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>Split</span>
                </button>
                <button
                  type="button"
                  onClick={deleteSelectedClip}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#262B35] text-red-400 hover:bg-[#1A1E25]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#8B93A4]">Select any clip block on the timeline below to trim, split, or reorder.</p>
          )}
        </div>
      </div>

      {/* Multi-Track Timeline Canvas */}
      <div className="bg-[#13161B] border border-[#242933] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <div style={{ width: `${canvasWidth + 160}px` }} className="relative">
            {/* Ruler + Audio Envelope */}
            <div className="flex border-b border-[#242933]">
              <div className="w-40 shrink-0 bg-[#11141A] border-r border-[#242933] px-3 py-2 text-[11px] font-mono text-[#7B8496]">
                TIMECODE / WAVE
              </div>
              <canvas ref={waveformCanvasRef} width={canvasWidth} height={46} className="block" />
            </div>

            {/* Tracks */}
            {tracks.map((track) => (
              <div key={track.id} className="flex border-b border-[#1E232C] last:border-b-0 min-h-[54px]">
                <div className="w-40 shrink-0 bg-[#11141A] border-r border-[#242933] px-3 py-2 flex items-center justify-between gap-1">
                  <span className="text-xs font-medium text-[#C8CFD9] truncate">{track.name}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={`Mute ${track.name}`}
                      onClick={() =>
                        commitTracks(tracks.map((t) => (t.id === track.id ? { ...t, muted: !t.muted } : t)))
                      }
                      className="p-1 text-[#7B8496] hover:text-[#F3F5F8]"
                    >
                      {track.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      aria-label={`Toggle visibility ${track.name}`}
                      onClick={() =>
                        commitTracks(tracks.map((t) => (t.id === track.id ? { ...t, hidden: !t.hidden } : t)))
                      }
                      className="p-1 text-[#7B8496] hover:text-[#F3F5F8]"
                    >
                      {track.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    </button>
                  </div>
                </div>

                <div className="relative flex-1 bg-[#0E1117] py-1.5">
                  {track.clips.map((clip) => {
                    const leftPx = (clip.startMs / 1000) * zoomPxPerSec;
                    const widthPx = Math.max(48, (clip.durationMs / 1000) * zoomPxPerSec);
                    const isSel = selectedClipId === clip.id;
                    return (
                      <button
                        key={clip.id}
                        type="button"
                        onClick={() => setSelectedClipId(clip.id)}
                        style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                        className={`absolute top-1.5 bottom-1.5 rounded-md px-2.5 text-left overflow-hidden border transition-colors ${
                          isSel
                            ? 'bg-[#E59A2E]/25 border-[#E59A2E] text-[#F8FAFC]'
                            : 'bg-[#1B2230] border-[#2E384D] text-[#D7DDE8] hover:border-[#4A5875]'
                        }`}
                      >
                        <div className="text-[11px] font-medium truncate">{clip.label}</div>
                        <div className="text-[10px] font-mono tabular-nums text-[#9AA2B2]">
                          {(clip.durationMs / 1000).toFixed(1)}s
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {/* Playhead Indicator Line */}
            <div
              style={{ left: `${160 + (playheadMs / 1000) * zoomPxPerSec}px` }}
              className="pointer-events-none absolute top-0 bottom-0 w-[2px] bg-[#E59A2E]"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
