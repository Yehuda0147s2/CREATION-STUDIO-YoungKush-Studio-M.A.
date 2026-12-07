import React, { useState } from 'react';
import { AlertCircle, Film, Mic, Sparkles } from 'lucide-react';
import { api } from '../api/client';
import type { MediaAsset, Project, SystemDiagnostics } from '../types/studio';

interface ProductionViewProps {
  project: Project | null;
  media: MediaAsset[];
  diagnostics: SystemDiagnostics | null;
  onRefresh: () => Promise<void>;
}

export function ProductionView({ project, media, diagnostics, onRefresh }: ProductionViewProps) {
  const images = media.filter((m) => m.media_type === 'image');
  const [selectedIds, setSelectedIds] = useState<string[]>(images.slice(0, 3).map((i) => i.id));
  const [clipTitle, setClipTitle] = useState('kinetic_broll_sequence');
  const [secondsPerImage, setSecondsPerImage] = useState(2.2);
  const [videoRes, setVideoRes] = useState('1280x720');
  const [voiceText, setVoiceText] = useState('Welcome to Creation Studio. Local production engines are ready.');
  const [voiceBackend, setVoiceBackend] = useState<'auto' | 'espeak-ng' | 'tone-bed'>('auto');
  const [busy, setBusy] = useState(false);
  const [resultMsg, setResultMsg] = useState('');
  const [warningMsg, setWarningMsg] = useState('');

  if (!project) {
    return (
      <div className="bg-[#13161B] border border-[#242933] rounded-xl p-8 text-center text-sm text-[#9AA2B2]">
        Select a project to produce video clips and voiceovers.
      </div>
    );
  }

  const espeakAvailable = diagnostics?.tools.some((t) => t.name === 'eSpeak NG' && t.available);
  const piperAvailable = diagnostics?.tools.some((t) => t.name === 'Piper TTS' && t.available);
  const comfyAvailable = diagnostics?.tools.some((t) => t.name === 'ComfyUI' && t.available);

  const toggleImage = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleGenerateKineticVideo = async () => {
    if (selectedIds.length === 0) return;
    setBusy(true);
    setResultMsg('');
    setWarningMsg('');
    try {
      const [w, h] = videoRes.split('x').map(Number);
      const res = await api.generateFallbackVideo({
        projectId: project.id,
        assetIds: selectedIds,
        title: clipTitle,
        secondsPerImage,
        width: w || 1280,
        height: h || 720,
        fps: 24,
      });
      await onRefresh();
      setResultMsg(`Created "${res.original_name}" (${res.duration}s) and registered in Media Library.`);
      if (res.notice) setWarningMsg(res.notice);
    } catch (err) {
      setWarningMsg(err instanceof Error ? err.message : 'Generation failed');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateVoice = async () => {
    if (!voiceText.trim()) return;
    setBusy(true);
    setResultMsg('');
    setWarningMsg('');
    try {
      const res = await api.generateVoiceover({
        projectId: project.id,
        text: voiceText,
        voiceBackend,
        title: 'studio_voiceover',
      });
      await onRefresh();
      setResultMsg(`Created audio asset "${res.original_name}" using ${res.engineUsed}.`);
      if (res.warning) setWarningMsg(res.warning);
    } catch (err) {
      setWarningMsg(err instanceof Error ? err.message : 'Audio generation failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#242933] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[#F3F5F8]">AI Production Engine</h1>
        <p className="mt-1 text-sm text-[#9AA2B2]">
          Create motion clips from still imagery using FFmpeg pan/zoom transforms, generate local voice/audio beds, or
          connect local ComfyUI workflows when installed.
        </p>
      </div>

      {resultMsg && (
        <div className="px-4 py-2.5 rounded-lg bg-[#122016] border border-[#24472E] text-xs text-[#A3E6B5]">
          {resultMsg}
        </div>
      )}
      {warningMsg && (
        <div className="px-4 py-2.5 rounded-lg bg-[#1A1610] border border-[#5A421A] text-xs text-[#F5D08A] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-[#E59A2E]" />
          <span>{warningMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Still-to-Video Kinetic Engine */}
        <div className="lg:col-span-7 bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F5F8]">
              <Film className="w-4 h-4 text-[#E59A2E]" />
              <span>Kinetic Still-to-Video Engine (FFmpeg Fallback)</span>
            </div>
            <span className="text-xs text-[#8B93A4]">
              {comfyAvailable ? 'ComfyUI detected' : 'Local FFmpeg zoompan active'}
            </span>
          </div>

          <p className="text-xs text-[#9AA2B2]">
            Select still images from your project to animate into an MP4 sequence with slow camera pan/zoom and an
            ambient audio bed. This mode is explicitly labeled as FFmpeg kinetic motion rather than neural video diffusion.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {images.map((img) => {
              const active = selectedIds.includes(img.id);
              return (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => toggleImage(img.id)}
                  className={`rounded-lg overflow-hidden border text-left transition-colors ${
                    active ? 'border-[#E59A2E] ring-1 ring-[#E59A2E]' : 'border-[#242933] opacity-75 hover:opacity-100'
                  }`}
                >
                  <div className="aspect-video bg-[#0B0D10]">
                    <img
                      src={img.thumbnail_url || img.url}
                      alt={img.original_name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-2 text-[11px] text-[#E6EAF0] truncate">{img.original_name}</div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label htmlFor="prod-clip-title" className="block text-xs text-[#B6BDCB]">
                Output Name
              </label>
              <input
                id="prod-clip-title"
                type="text"
                value={clipTitle}
                onChange={(e) => setClipTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="prod-secs" className="block text-xs text-[#B6BDCB]">
                Seconds / Still
              </label>
              <input
                id="prod-secs"
                type="number"
                step="0.2"
                min="1"
                max="10"
                value={secondsPerImage}
                onChange={(e) => setSecondsPerImage(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs font-mono tabular-nums text-[#F3F5F8]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="prod-res" className="block text-xs text-[#B6BDCB]">
                Resolution
              </label>
              <select
                id="prod-res"
                value={videoRes}
                onChange={(e) => setVideoRes(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs font-mono text-[#F3F5F8]"
              >
                <option value="1280x720">1280×720 (HD)</option>
                <option value="1920x1080">1920×1080 (Full HD)</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={handleGenerateKineticVideo}
            disabled={busy || selectedIds.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#E59A2E] hover:bg-[#F0A83C] disabled:opacity-40 text-[#0B0D10] text-xs font-semibold"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{busy ? 'Rendering Clip...' : `Render Kinetic Sequence (${selectedIds.length} stills)`}</span>
          </button>
        </div>

        {/* Local Voice & Audio Generation */}
        <div className="lg:col-span-5 bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F5F8]">
              <Mic className="w-4 h-4 text-[#E59A2E]" />
              <span>Local Voice & Audio Production</span>
            </div>
            <span className="text-xs text-[#8B93A4]">
              {piperAvailable ? 'Piper ready' : espeakAvailable ? 'eSpeak NG ready' : 'Cue-bed fallback'}
            </span>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="voice-script" className="block text-xs text-[#B6BDCB]">
              Narration Script
            </label>
            <textarea
              id="voice-script"
              rows={4}
              value={voiceText}
              onChange={(e) => setVoiceText(e.target.value)}
              className="w-full p-3 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="voice-backend" className="block text-xs text-[#B6BDCB]">
              Synthesis Backend
            </label>
            <select
              id="voice-backend"
              value={voiceBackend}
              onChange={(e) => setVoiceBackend(e.target.value as 'auto' | 'espeak-ng' | 'tone-bed')}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
            >
              <option value="auto">Auto (Piper / eSpeak NG if installed, else cue bed)</option>
              <option value="espeak-ng">eSpeak NG (requires local espeak-ng binary)</option>
              <option value="tone-bed">FFmpeg Timed Cue Audio Bed</option>
            </select>
          </div>

          <button
            type="button"
            onClick={handleGenerateVoice}
            disabled={busy || !voiceText.trim()}
            className="w-full py-2.5 px-4 rounded-lg bg-[#1D232E] hover:bg-[#252C3A] text-xs font-semibold text-[#F3F5F8]"
          >
            {busy ? 'Generating Audio...' : 'Generate Audio Asset (.wav)'}
          </button>

          <div className="pt-3 border-t border-[#242933] text-xs text-[#8B93A4] space-y-1">
            <div className="font-medium text-[#B6BDCB]">Local Diffusion / ComfyUI Status</div>
            <p>
              {comfyAvailable
                ? 'ComfyUI endpoint is reachable for SDXL / image workflows.'
                : 'ComfyUI / Diffusers local image server is not running on 127.0.0.1:8188. Configure it in Models & OpenCode to unlock local diffusion generation.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
