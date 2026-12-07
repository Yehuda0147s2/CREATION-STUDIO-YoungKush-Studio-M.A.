import React, { useState } from 'react';
import { Activity, AlertTriangle, Clapperboard, FileJson } from 'lucide-react';
import { api } from '../api/client';
import type { AnalysisReport, MediaAsset, Project, WorkspaceTab } from '../types/studio';
import { formatSeconds } from '../utils/formatters';

interface AnalysisViewProps {
  project: Project | null;
  media: MediaAsset[];
  analyses: AnalysisReport[];
  selectedAssetId: string;
  onSelectAssetId: (id: string) => void;
  onRefresh: () => Promise<void>;
  onNavigate: (tab: WorkspaceTab) => void;
}

export function AnalysisView({
  project,
  media,
  analyses,
  selectedAssetId,
  onSelectAssetId,
  onRefresh,
  onNavigate,
}: AnalysisViewProps) {
  const videos = media.filter((m) => m.media_type === 'video');
  const activeVideoId = selectedAssetId && videos.some((v) => v.id === selectedAssetId) ? selectedAssetId : videos[0]?.id || '';
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');

  if (!project) {
    return (
      <div className="bg-[#13161B] border border-[#242933] rounded-xl p-8 text-center text-sm text-[#9AA2B2]">
        Select a project first.
      </div>
    );
  }

  const handleRunAnalysis = async () => {
    if (!activeVideoId) return;
    setRunning(true);
    setError('');
    try {
      await api.runAnalysis(project.id, activeVideoId);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed');
    } finally {
      setRunning(false);
    }
  };

  const latestReport =
    analyses.find((a) => a.media_asset_id === activeVideoId) || analyses[0] || null;
  const warnings: string[] = latestReport ? JSON.parse(latestReport.warnings_json || '[]') : [];
  const silenceRegions: Array<{ start: number; end: number; duration: number }> = latestReport
    ? JSON.parse(latestReport.silence_regions_json || '[]')
    : [];

  const downloadJson = () => {
    if (!latestReport) return;
    const blob = new Blob([JSON.stringify(latestReport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `analysis_${latestReport.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#242933] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F3F5F8]">Video Intelligence Engine</h1>
          <p className="mt-1 text-sm text-[#9AA2B2]">
            FFmpeg scene-change detection, contact sheets, luma signal stats, EBU R128 loudness, and silence estimation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <select
            aria-label="Video asset for analysis"
            value={activeVideoId}
            onChange={(e) => onSelectAssetId(e.target.value)}
            className="bg-[#13161B] border border-[#262B35] rounded-lg px-3 py-2 text-xs text-[#F3F5F8] max-w-[240px]"
          >
            {videos.length === 0 && <option value="">No video assets</option>}
            {videos.map((v) => (
              <option key={v.id} value={v.id}>
                {v.original_name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleRunAnalysis}
            disabled={running || !activeVideoId}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#E59A2E] hover:bg-[#F0A83C] disabled:opacity-40 text-[#0B0D10] text-xs font-semibold whitespace-nowrap"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>{running ? 'Analyzing Streams...' : 'Run Scene & Audio Analysis'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-2.5 rounded-lg bg-red-950/50 border border-red-800/60 text-xs text-red-200">
          {error}
        </div>
      )}

      {latestReport ? (
        <div className="space-y-6">
          {/* Quantitative Metrics Row */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-[#13161B] border border-[#242933] rounded-xl p-4">
              <div className="text-xs text-[#8B93A4]">Detected Scenes</div>
              <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#F3F5F8]">
                {latestReport.scene_count}
              </div>
            </div>
            <div className="bg-[#13161B] border border-[#242933] rounded-xl p-4">
              <div className="text-xs text-[#8B93A4]">Duration</div>
              <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#F3F5F8]">
                {formatSeconds(latestReport.duration)}
              </div>
            </div>
            <div className="bg-[#13161B] border border-[#242933] rounded-xl p-4">
              <div className="text-xs text-[#8B93A4]">Est. Avg Luma</div>
              <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#F3F5F8]">
                {Math.round(latestReport.avg_brightness * 100)}%
              </div>
            </div>
            <div className="bg-[#13161B] border border-[#242933] rounded-xl p-4">
              <div className="text-xs text-[#8B93A4]">Loudness (EBU R128)</div>
              <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#F3F5F8]">
                {latestReport.integrated_lufs.toFixed(1)} LUFS
              </div>
            </div>
            <div className="bg-[#13161B] border border-[#242933] rounded-xl p-4">
              <div className="text-xs text-[#8B93A4]">Silence Regions</div>
              <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#F3F5F8]">
                {silenceRegions.length}
              </div>
            </div>
          </div>

          {warnings.length > 0 && (
            <div className="bg-[#171511] border border-[#5A421A] rounded-xl p-4 flex items-start gap-3 text-xs text-[#F5D08A]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#E59A2E]" />
              <div className="space-y-1">
                <div className="font-semibold">Analysis Confidence & Estimation Notes</div>
                {warnings.map((w, idx) => (
                  <p key={idx}>{w}</p>
                ))}
              </div>
            </div>
          )}

          {/* Contact Sheet + Report Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-7 bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#F3F5F8]">3×2 Frame Contact Sheet</h2>
                <button
                  type="button"
                  onClick={downloadJson}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F6B856] hover:underline"
                >
                  <FileJson className="w-3.5 h-3.5" />
                  <span>Download JSON Report</span>
                </button>
              </div>
              {latestReport.contact_sheet_url ? (
                <img
                  src={latestReport.contact_sheet_url}
                  alt="Video contact sheet"
                  className="w-full rounded-lg border border-[#242933] object-cover"
                />
              ) : (
                <div className="aspect-video bg-[#0B0D10] rounded-lg flex items-center justify-center text-xs text-[#7B8496]">
                  Contact sheet unavailable for this clip.
                </div>
              )}
            </div>

            <div className="lg:col-span-5 bg-[#13161B] border border-[#242933] rounded-xl p-5 flex flex-col justify-between space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-[#F3F5F8]">Structured Intelligence Summary</h2>
                <pre className="mt-3 p-3.5 rounded-lg bg-[#0B0D10] border border-[#242933] text-xs text-[#C8CFD9] whitespace-pre-wrap leading-relaxed">
                  {latestReport.summary_text}
                </pre>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('remaker')}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#1D232E] hover:bg-[#252C3A] text-xs font-semibold text-[#F3F5F8]"
              >
                <Clapperboard className="w-3.5 h-3.5 text-[#E59A2E]" />
                <span>Send Breakdown to Video Remaker</span>
              </button>
            </div>
          </div>

          {/* Scene Breakdown Cards */}
          <div className="space-y-3">
            <h2 className="text-base font-semibold text-[#F3F5F8]">Scene & Shot Breakdown</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {latestReport.scenes.map((sc) => (
                <div key={sc.index} className="bg-[#13161B] border border-[#242933] rounded-xl overflow-hidden">
                  <div className="aspect-video bg-[#0B0D10]">
                    {sc.thumbnail_url ? (
                      <img
                        src={sc.thumbnail_url}
                        alt={`Scene ${sc.index}`}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-[#6F7787]">
                        Frame {sc.index}
                      </div>
                    )}
                  </div>
                  <div className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className="font-semibold text-[#F3F5F8]">Scene {String(sc.index).padStart(2, '0')}</span>
                      <span className="text-[#F6B856]">
                        {sc.startTime.toFixed(2)}s – {sc.endTime.toFixed(2)}s ({sc.duration.toFixed(2)}s)
                      </span>
                    </div>
                    <p className="text-xs text-[#9AA2B2] leading-relaxed">{sc.observation}</p>
                    <div className="pt-1 text-[11px] text-[#7B8496] font-mono tabular-nums">
                      Motion: {sc.motionEstimate} · Confidence: {Math.round(sc.confidence * 100)}%
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-[#13161B] border border-[#242933] rounded-xl p-10 text-center space-y-3">
          <p className="text-sm text-[#9AA2B2]">
            No intelligence report generated for this video yet. Run scene and audio analysis to extract timestamps,
            contact sheets, and loudness data.
          </p>
        </div>
      )}
    </div>
  );
}
