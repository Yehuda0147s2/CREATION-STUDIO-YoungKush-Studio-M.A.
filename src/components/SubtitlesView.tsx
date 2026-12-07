import React, { useMemo, useRef, useState } from 'react';
import { Download, Languages, Plus, Scissors, Trash2, Upload } from 'lucide-react';
import { api } from '../api/client';
import type { MediaAsset, Project, SubtitleSegment, SubtitleTrack } from '../types/studio';
import { detectBidiDir, formatTimecode } from '../utils/formatters';

interface SubtitlesViewProps {
  project: Project | null;
  media: MediaAsset[];
  tracks: SubtitleTrack[];
  onRefresh: () => Promise<void>;
}

export function SubtitlesView({ project, media, tracks, onRefresh }: SubtitlesViewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const videos = media.filter((m) => m.media_type === 'video');
  const [selectedTrackId, setSelectedTrackId] = useState(tracks[0]?.id || '');
  const [previewVideoId, setPreviewVideoId] = useState(videos[0]?.id || '');
  const [playheadMs, setPlayheadMs] = useState(0);
  const [previewLang, setPreviewLang] = useState<'source' | 'translated'>('source');
  const [newTrackName, setNewTrackName] = useState('');
  const [newSegText, setNewSegText] = useState('');
  const [newSegHe, setNewSegHe] = useState('');
  const [srtImportText, setSrtImportText] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const activeTrack = tracks.find((t) => t.id === selectedTrackId) || tracks[0] || null;
  const activeVideo = videos.find((v) => v.id === previewVideoId) || videos[0] || null;
  const parsedStyle = useMemo(() => {
    try {
      return activeTrack ? JSON.parse(activeTrack.style_json || '{}') : {};
    } catch {
      return {};
    }
  }, [activeTrack]);

  if (!project) {
    return (
      <div className="bg-[#13161B] border border-[#242933] rounded-xl p-8 text-center text-sm text-[#9AA2B2]">
        Select a project to manage subtitles.
      </div>
    );
  }

  const activeCue = activeTrack?.segments.find(
    (s) => playheadMs >= s.start_ms && playheadMs <= s.end_ms
  );
  const activeCueText =
    previewLang === 'translated' && activeCue?.translated_text
      ? activeCue.translated_text
      : activeCue?.text || '';

  const handleCreateTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTrackName.trim()) return;
    const created = await api.createSubtitleTrack({
      projectId: project.id,
      mediaAssetId: activeVideo?.id,
      name: newTrackName.trim(),
      language: 'en',
      direction: 'ltr',
    });
    setNewTrackName('');
    await onRefresh();
    setSelectedTrackId(created.id);
  };

  const handleAddSegment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTrack || !newSegText.trim()) return;
    const lastEnd = activeTrack.segments[activeTrack.segments.length - 1]?.end_ms || 0;
    await api.addSubtitleSegment(activeTrack.id, {
      start_ms: lastEnd + 100,
      end_ms: lastEnd + 2200,
      text: newSegText.trim(),
      translated_text: newSegHe.trim(),
    });
    setNewSegText('');
    setNewSegHe('');
    await onRefresh();
  };

  const handleUpdateSegment = async (seg: SubtitleSegment, patch: Record<string, unknown>) => {
    await api.updateSubtitleSegment(seg.id, patch);
    await onRefresh();
  };

  const handleSplitSegment = async (seg: SubtitleSegment) => {
    if (!activeTrack) return;
    const mid = Math.round((seg.start_ms + seg.end_ms) / 2);
    const words = seg.text.trim().split(/\s+/);
    const half = Math.max(1, Math.ceil(words.length / 2));
    const firstPart = words.slice(0, half).join(' ');
    const secondPart = words.slice(half).join(' ') || firstPart;
    await api.updateSubtitleSegment(seg.id, { end_ms: mid - 50, text: firstPart });
    await api.addSubtitleSegment(activeTrack.id, {
      start_ms: mid + 50,
      end_ms: seg.end_ms,
      text: secondPart,
    });
    await onRefresh();
  };

  const handleTranslateEnToHe = async () => {
    if (!activeTrack) return;
    setBusy(true);
    try {
      const res = await api.translateSubtitleTrack(activeTrack.id, 'en', 'he');
      setWarnings(res.warnings || []);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleImportSrt = async () => {
    if (!activeTrack || !srtImportText.trim()) return;
    await api.importSubtitles(activeTrack.id, srtImportText);
    setSrtImportText('');
    setShowImport(false);
    await onRefresh();
  };

  const handleStyleUpdate = async (patch: Record<string, unknown>) => {
    if (!activeTrack) return;
    await api.updateSubtitleStyle(activeTrack.id, { ...parsedStyle, ...patch });
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#242933] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F3F5F8]">Subtitle Studio & RTL Engine</h1>
          <p className="mt-1 text-sm text-[#9AA2B2]">
            Create, synchronize, translate (Hebrew RTL & English LTR with Unicode BiDi isolation), style, and export SRT/VTT/ASS.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTrack && (
            <>
              <a
                href={`/api/subtitles/tracks/${activeTrack.id}/export?format=srt&translated=${previewLang === 'translated'}`}
                download={`${activeTrack.name}.srt`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#262B35] bg-[#13161B] hover:bg-[#1A1E25] text-xs font-medium text-[#E6EAF0]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>SRT</span>
              </a>
              <a
                href={`/api/subtitles/tracks/${activeTrack.id}/export?format=vtt&translated=${previewLang === 'translated'}`}
                download={`${activeTrack.name}.vtt`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#262B35] bg-[#13161B] hover:bg-[#1A1E25] text-xs font-medium text-[#E6EAF0]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>VTT</span>
              </a>
              <a
                href={`/api/subtitles/tracks/${activeTrack.id}/export?format=ass&translated=${previewLang === 'translated'}`}
                download={`${activeTrack.name}.ass`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#262B35] bg-[#13161B] hover:bg-[#1A1E25] text-xs font-medium text-[#E6EAF0]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>ASS</span>
              </a>
            </>
          )}
        </div>
      </div>

      {warnings.length > 0 && (
        <div className="px-4 py-2.5 rounded-lg bg-[#1A1610] border border-[#5A421A] text-xs text-[#F5D08A]">
          {warnings.join(' ')}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Video Subtitle Preview + Styling */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-[#13161B] border border-[#242933] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <select
                aria-label="Preview video"
                value={activeVideo?.id || ''}
                onChange={(e) => setPreviewVideoId(e.target.value)}
                className="bg-[#0B0D10] border border-[#262B35] rounded-md px-2.5 py-1.5 text-xs text-[#F3F5F8] min-w-[150px] max-w-[200px]"
              >
                {videos.length === 0 && <option value="">No videos</option>}
                {videos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.original_name}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1 p-1 bg-[#0B0D10] border border-[#262B35] rounded-lg">
                <button
                  type="button"
                  onClick={() => setPreviewLang('source')}
                  className={`px-2.5 py-1 text-xs rounded ${
                    previewLang === 'source' ? 'bg-[#222834] text-[#F3F5F8]' : 'text-[#8B93A4]'
                  }`}
                >
                  Source (EN)
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewLang('translated')}
                  className={`px-2.5 py-1 text-xs rounded ${
                    previewLang === 'translated' ? 'bg-[#222834] text-[#F3F5F8]' : 'text-[#8B93A4]'
                  }`}
                >
                  Hebrew (RTL)
                </button>
              </div>
            </div>

            <div className="relative aspect-video bg-[#0B0D10] rounded-lg overflow-hidden border border-[#242933]">
              {activeVideo ? (
                <video
                  ref={videoRef}
                  key={activeVideo.url}
                  src={activeVideo.url}
                  controls
                  onTimeUpdate={(e) => setPlayheadMs(Math.round(e.currentTarget.currentTime * 1000))}
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs text-[#7B8496]">
                  Import a video to preview synchronized subtitles
                </div>
              )}

              {activeCueText && (
                <div className="pointer-events-none absolute inset-x-4 bottom-10 flex justify-center">
                  <div
                    dir={detectBidiDir(activeCueText)}
                    style={{
                      fontSize: `${Math.max(13, Math.round((parsedStyle.fontSize || 44) * 0.36))}px`,
                      color: parsedStyle.primaryColor || '#FFFFFF',
                      backgroundColor: parsedStyle.bgEnabled !== false ? 'rgba(11, 13, 16, 0.82)' : 'transparent',
                    }}
                    className="px-3 py-1 rounded text-center font-medium leading-snug max-w-[90%]"
                  >
                    {activeCueText}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#8B93A4]">
              <span>Playhead: {formatTimecode(playheadMs)}</span>
              <span>Active Track: {activeTrack?.name || 'None'}</span>
            </div>
          </div>

          {/* libass Style Controls */}
          {activeTrack && (
            <div className="bg-[#13161B] border border-[#242933] rounded-xl p-4 space-y-3">
              <div className="text-xs font-semibold text-[#F3F5F8]">ASS / Burn-In Styling</div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label htmlFor="sub-font-size" className="block text-[#8B93A4] mb-1">
                    Font Size (1080p px)
                  </label>
                  <input
                    id="sub-font-size"
                    type="number"
                    min={20}
                    max={96}
                    value={parsedStyle.fontSize || 44}
                    onChange={(e) => handleStyleUpdate({ fontSize: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 rounded bg-[#0B0D10] border border-[#262B35] font-mono text-[#F3F5F8]"
                  />
                </div>
                <div>
                  <label htmlFor="sub-margin-v" className="block text-[#8B93A4] mb-1">
                    Bottom Margin (px)
                  </label>
                  <input
                    id="sub-margin-v"
                    type="number"
                    min={10}
                    max={240}
                    value={parsedStyle.marginV || 48}
                    onChange={(e) => handleStyleUpdate({ marginV: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 rounded bg-[#0B0D10] border border-[#262B35] font-mono text-[#F3F5F8]"
                  />
                </div>
                <div>
                  <label htmlFor="sub-color" className="block text-[#8B93A4] mb-1">
                    Text Color
                  </label>
                  <input
                    id="sub-color"
                    type="color"
                    value={parsedStyle.primaryColor || '#FFFFFF'}
                    onChange={(e) => handleStyleUpdate({ primaryColor: e.target.value })}
                    className="w-full h-8 rounded bg-[#0B0D10] border border-[#262B35]"
                  />
                </div>
                <div className="flex items-end">
                  <label className="inline-flex items-center gap-2 text-xs text-[#C8CFD9] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={parsedStyle.bgEnabled !== false}
                      onChange={(e) => handleStyleUpdate({ bgEnabled: e.target.checked })}
                    />
                    <span>Opaque background box</span>
                  </label>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Track Selector, Translation & Segment Editor */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-[#13161B] border border-[#242933] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <select
                aria-label="Subtitle track"
                value={activeTrack?.id || ''}
                onChange={(e) => setSelectedTrackId(e.target.value)}
                className="bg-[#0B0D10] border border-[#262B35] rounded-lg px-3 py-1.5 text-xs text-[#F3F5F8] min-w-[160px]"
              >
                {tracks.length === 0 && <option value="">No tracks</option>}
                {tracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.segments.length} cues)
                  </option>
                ))}
              </select>

              <form onSubmit={handleCreateTrack} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newTrackName}
                  onChange={(e) => setNewTrackName(e.target.value)}
                  placeholder="New track name..."
                  aria-label="New subtitle track name"
                  className="px-2.5 py-1.5 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8] w-36"
                />
                <button
                  type="submit"
                  aria-label="Create subtitle track"
                  className="px-2.5 py-1.5 rounded-lg bg-[#1D232E] hover:bg-[#252C3A] text-xs text-[#F3F5F8]"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowImport((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#262B35] text-xs text-[#E6EAF0] hover:bg-[#1A1E25]"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import SRT/VTT</span>
              </button>
              <button
                type="button"
                onClick={handleTranslateEnToHe}
                disabled={busy || !activeTrack}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E59A2E] hover:bg-[#F0A83C] text-[#0B0D10] text-xs font-semibold"
              >
                <Languages className="w-3.5 h-3.5" />
                <span>{busy ? 'Translating...' : 'Translate EN → HE (RTL)'}</span>
              </button>
            </div>
          </div>

          {showImport && (
            <div className="bg-[#13161B] border border-[#242933] rounded-xl p-4 space-y-3">
              <textarea
                rows={4}
                value={srtImportText}
                onChange={(e) => setSrtImportText(e.target.value)}
                placeholder="Paste SRT or WebVTT cues here..."
                className="w-full p-2.5 rounded bg-[#0B0D10] border border-[#262B35] text-xs font-mono text-[#F3F5F8]"
              />
              <button
                type="button"
                onClick={handleImportSrt}
                className="px-4 py-1.5 rounded-lg bg-[#E59A2E] text-[#0B0D10] text-xs font-semibold"
              >
                Import Cues
              </button>
            </div>
          )}

          {/* Add New Cue Form */}
          {activeTrack && (
            <form
              onSubmit={handleAddSegment}
              className="bg-[#13161B] border border-[#242933] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
            >
              <input
                type="text"
                value={newSegText}
                onChange={(e) => setNewSegText(e.target.value)}
                placeholder="Add source subtitle line (English)..."
                aria-label="New source subtitle text"
                className="sm:col-span-5 px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
              />
              <input
                type="text"
                dir="rtl"
                value={newSegHe}
                onChange={(e) => setNewSegHe(e.target.value)}
                placeholder="תרגום לעברית (אופציונלי)..."
                aria-label="New Hebrew subtitle translation"
                className="sm:col-span-5 px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
              />
              <button
                type="submit"
                className="sm:col-span-2 py-2 px-3 rounded-lg bg-[#1D232E] hover:bg-[#252C3A] text-xs font-semibold text-[#F3F5F8]"
              >
                Add Cue
              </button>
            </form>
          )}

          {/* Segment List */}
          <div className="space-y-2.5">
            {activeTrack?.segments.map((seg) => (
              <div key={seg.id} className="bg-[#13161B] border border-[#242933] rounded-xl p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
                    <button
                      type="button"
                      onClick={() => {
                        if (videoRef.current) {
                          videoRef.current.currentTime = seg.start_ms / 1000;
                        }
                        setPlayheadMs(seg.start_ms);
                      }}
                      className="text-[#F6B856] hover:underline"
                    >
                      #{seg.idx}
                    </button>
                    <input
                      type="number"
                      aria-label={`Cue ${seg.idx} start ms`}
                      value={seg.start_ms}
                      onChange={(e) => handleUpdateSegment(seg, { start_ms: Number(e.target.value) })}
                      className="w-20 px-2 py-1 rounded bg-[#0B0D10] border border-[#262B35] text-xs text-[#E6EAF0]"
                    />
                    <span className="text-[#6F7787]">→</span>
                    <input
                      type="number"
                      aria-label={`Cue ${seg.idx} end ms`}
                      value={seg.end_ms}
                      onChange={(e) => handleUpdateSegment(seg, { end_ms: Number(e.target.value) })}
                      className="w-20 px-2 py-1 rounded bg-[#0B0D10] border border-[#262B35] text-xs text-[#E6EAF0]"
                    />
                    <span className="text-[#7B8496]">ms</span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={`Split cue ${seg.idx}`}
                      onClick={() => handleSplitSegment(seg)}
                      className="p-1.5 rounded border border-[#262B35] text-[#9AA2B2] hover:text-[#F3F5F8]"
                    >
                      <Scissors className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete cue ${seg.idx}`}
                      onClick={async () => {
                        await api.deleteSubtitleSegment(seg.id);
                        await onRefresh();
                      }}
                      className="p-1.5 rounded border border-[#262B35] text-[#9AA2B2] hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    dir="auto"
                    aria-label={`Cue ${seg.idx} source text`}
                    defaultValue={seg.text}
                    onBlur={(e) => {
                      if (e.target.value !== seg.text) {
                        handleUpdateSegment(seg, { text: e.target.value });
                      }
                    }}
                    className="w-full px-3 py-1.5 rounded bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
                  />
                  <input
                    type="text"
                    dir="rtl"
                    aria-label={`Cue ${seg.idx} Hebrew translation`}
                    defaultValue={seg.translated_text}
                    placeholder="Hebrew / RTL translation..."
                    onBlur={(e) => {
                      if (e.target.value !== seg.translated_text) {
                        handleUpdateSegment(seg, { translated_text: e.target.value });
                      }
                    }}
                    className="w-full px-3 py-1.5 rounded bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
