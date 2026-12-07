import React, { useRef, useState } from 'react';
import { Activity, Film, Image as ImageIcon, Music, Search, Sparkles, Trash2, Upload } from 'lucide-react';
import { api } from '../api/client';
import type { MediaAsset, Project, WorkspaceTab } from '../types/studio';
import { formatBitrate, formatBytes, formatSeconds } from '../utils/formatters';

interface MediaLibraryViewProps {
  project: Project | null;
  media: MediaAsset[];
  onRefresh: () => Promise<void>;
  onSelectForAnalysis: (assetId: string) => void;
  onNavigate: (tab: WorkspaceTab) => void;
}

export function MediaLibraryView({
  project,
  media,
  onRefresh,
  onSelectForAnalysis,
  onNavigate,
}: MediaLibraryViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'video' | 'image' | 'audio'>('all');
  const [selected, setSelected] = useState<MediaAsset | null>(media[0] || null);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [feedback, setFeedback] = useState('');

  if (!project) {
    return (
      <div className="bg-[#13161B] border border-[#242933] rounded-xl p-8 text-center">
        <p className="text-sm text-[#9AA2B2]">Create or select a project to manage media assets.</p>
      </div>
    );
  }

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setFeedback('');
    try {
      const added = await api.uploadMedia(project.id, files);
      await onRefresh();
      if (added[0]) setSelected(added[0]);
      setFeedback(`Imported ${added.length} media file(s) and extracted FFprobe stream metadata.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleGenerateSample = async () => {
    setUploading(true);
    setFeedback('');
    try {
      const created = await api.generateSampleMedia(project.id, 'studio_sample');
      await onRefresh();
      setSelected(created);
      setFeedback(`Synthesized sample MP4 "${created.original_name}" via local FFmpeg.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Sample generation failed');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (asset: MediaAsset) => {
    await api.deleteMedia(asset.id);
    if (selected?.id === asset.id) setSelected(null);
    await onRefresh();
  };

  const filtered = media.filter((m) => {
    const matchesType = typeFilter === 'all' || m.media_type === typeFilter;
    const matchesSearch =
      !search.trim() || m.original_name.toLowerCase().includes(search.trim().toLowerCase());
    return matchesType && matchesSearch;
  });

  const currentPreview = selected && media.find((m) => m.id === selected.id) ? selected : filtered[0] || null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#242933] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F3F5F8]">Media Library</h1>
          <p className="mt-1 text-sm text-[#9AA2B2]">
            Import MP4, MKV, MOV, WebM, WAV, MP3, FLAC, PNG, JPG, and WebP assets. Originals are never overwritten.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleGenerateSample}
            disabled={uploading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#2B3240] bg-[#161A22] hover:bg-[#1E2430] text-xs font-medium text-[#E6EAF0] whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#E59A2E]" />
            <span>Generate Sample Video</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#E59A2E] hover:bg-[#F0A83C] text-[#0B0D10] text-xs font-semibold whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{uploading ? 'Processing...' : 'Import Media'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".mp4,.mkv,.mov,.avi,.webm,.mpeg,.mpg,.mp3,.wav,.flac,.png,.jpg,.jpeg,.webp"
            onChange={(e) => handleFiles(e.target.files)}
            className="hidden"
          />
        </div>
      </div>

      {feedback && (
        <div className="px-4 py-2.5 rounded-lg bg-[#161A22] border border-[#2A3140] text-xs text-[#E6EAF0]">
          {feedback}
        </div>
      )}

      {/* Drag & Drop + Search Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            handleFiles(e.dataTransfer.files);
          }}
          className={`lg:col-span-6 rounded-xl border border-dashed px-4 py-3 text-xs transition-colors ${
            dragActive
              ? 'border-[#E59A2E] bg-[#E59A2E]/10 text-[#F6B856]'
              : 'border-[#2D3442] bg-[#11141A] text-[#8B93A4]'
          }`}
        >
          Drag and drop video, audio, or still image files here to probe and register into {project.name}.
        </div>

        <div className="lg:col-span-3 relative">
          <Search className="w-4 h-4 text-[#6F7787] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter assets..."
            aria-label="Filter media assets"
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#13161B] border border-[#242933] text-xs text-[#F3F5F8] placeholder:text-[#6F7787] focus:outline-none focus:border-[#E59A2E]"
          />
        </div>

        <div className="lg:col-span-3 flex items-center gap-1 p-1 bg-[#13161B] border border-[#242933] rounded-lg">
          {(['all', 'video', 'image', 'audio'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                typeFilter === t ? 'bg-[#222834] text-[#F3F5F8]' : 'text-[#8B93A4] hover:text-[#E6EAF0]'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split: Asset Grid + Inspector Monitor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {filtered.length === 0 ? (
            <div className="sm:col-span-2 bg-[#13161B] border border-[#242933] rounded-xl p-10 text-center">
              <p className="text-sm text-[#9AA2B2]">No media assets found in this project yet.</p>
            </div>
          ) : (
            filtered.map((item) => {
              const isSelected = currentPreview?.id === item.id;
              return (
                <div
                  key={item.id}
                  className={`bg-[#13161B] border rounded-xl overflow-hidden transition-colors ${
                    isSelected ? 'border-[#E59A2E]' : 'border-[#242933] hover:border-[#343C4A]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelected(item)}
                    className="w-full text-left focus:outline-none"
                  >
                    <div className="aspect-video bg-[#0B0D10] relative flex items-center justify-center overflow-hidden">
                      {item.thumbnail_url ? (
                        <img
                          src={item.thumbnail_url}
                          alt={item.original_name}
                          className="w-full h-full object-cover"
                        />
                      ) : item.media_type === 'image' && item.url ? (
                        <img src={item.url} alt={item.original_name} className="w-full h-full object-cover" />
                      ) : (
                        <div className="flex flex-col items-center gap-1.5 text-[#6F7787]">
                          {item.media_type === 'audio' ? (
                            <Music className="w-7 h-7" />
                          ) : item.media_type === 'image' ? (
                            <ImageIcon className="w-7 h-7" />
                          ) : (
                            <Film className="w-7 h-7" />
                          )}
                          <span className="text-xs uppercase">{item.media_type}</span>
                        </div>
                      )}
                    </div>
                    <div className="p-3.5">
                      <div className="text-sm font-semibold text-[#F3F5F8] truncate">{item.original_name}</div>
                      <div className="mt-1 text-xs text-[#8B93A4] font-mono tabular-nums truncate">
                        {item.width > 0 ? `${item.width}×${item.height}` : item.media_type}
                        {' · '}
                        {item.duration > 0 ? formatSeconds(item.duration) : formatBytes(item.file_size)}
                        {' · '}
                        {item.codec || 'raw'}
                      </div>
                    </div>
                  </button>

                  <div className="px-3.5 pb-3 flex items-center justify-between gap-2 border-t border-[#1D222B] pt-2.5">
                    {item.media_type === 'video' ? (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectForAnalysis(item.id);
                          onNavigate('analysis');
                        }}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F6B856] hover:underline"
                      >
                        <Activity className="w-3.5 h-3.5" />
                        <span>Analyze Scenes</span>
                      </button>
                    ) : (
                      <span className="text-xs text-[#6F7787] truncate">{item.source_type}</span>
                    )}

                    <button
                      type="button"
                      aria-label={`Delete ${item.original_name}`}
                      onClick={() => handleDelete(item)}
                      className="p-1 text-[#7B8496] hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Media Monitor & FFprobe Inspector */}
        <div className="lg:col-span-5 bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-4 sticky top-20">
          <div className="text-sm font-semibold text-[#F3F5F8]">Asset Monitor & Stream Inspector</div>
          {currentPreview ? (
            <>
              <div className="aspect-video bg-[#0B0D10] rounded-lg overflow-hidden border border-[#242933] flex items-center justify-center">
                {currentPreview.media_type === 'video' ? (
                  <video
                    key={currentPreview.url}
                    src={currentPreview.url}
                    controls
                    className="w-full h-full object-contain"
                  />
                ) : currentPreview.media_type === 'audio' ? (
                  <div className="w-full p-6 space-y-3 text-center">
                    <Music className="w-10 h-10 text-[#E59A2E] mx-auto" />
                    <audio key={currentPreview.url} src={currentPreview.url} controls className="w-full" />
                  </div>
                ) : (
                  <img
                    src={currentPreview.url || currentPreview.thumbnail_url}
                    alt={currentPreview.original_name}
                    className="w-full h-full object-contain"
                  />
                )}
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs border-t border-[#242933] pt-4">
                <div>
                  <dt className="text-[#7B8496]">File Name</dt>
                  <dd className="mt-0.5 text-[#E6EAF0] font-medium truncate">{currentPreview.original_name}</dd>
                </div>
                <div>
                  <dt className="text-[#7B8496]">Codec & Format</dt>
                  <dd className="mt-0.5 text-[#E6EAF0] font-mono tabular-nums">
                    {currentPreview.codec || '—'} · {currentPreview.aspect_ratio || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#7B8496]">Dimensions & FPS</dt>
                  <dd className="mt-0.5 text-[#E6EAF0] font-mono tabular-nums">
                    {currentPreview.width}×{currentPreview.height} · {currentPreview.fps || 0} fps
                  </dd>
                </div>
                <div>
                  <dt className="text-[#7B8496]">Duration & Size</dt>
                  <dd className="mt-0.5 text-[#E6EAF0] font-mono tabular-nums">
                    {formatSeconds(currentPreview.duration)} · {formatBytes(currentPreview.file_size)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#7B8496]">Bitrate</dt>
                  <dd className="mt-0.5 text-[#E6EAF0] font-mono tabular-nums">
                    {formatBitrate(currentPreview.bitrate)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#7B8496]">Streams (Audio / Sub)</dt>
                  <dd className="mt-0.5 text-[#E6EAF0] font-mono tabular-nums">
                    {currentPreview.audio_streams} audio · {currentPreview.subtitle_streams} sub
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[#7B8496]">License & Provenance</dt>
                  <dd className="mt-0.5 text-[#B6BDCB]">{currentPreview.license_info}</dd>
                </div>
              </dl>
            </>
          ) : (
            <p className="text-xs text-[#8B93A4]">Select an asset to inspect FFprobe metadata and preview playback.</p>
          )}
        </div>
      </div>
    </div>
  );
}
