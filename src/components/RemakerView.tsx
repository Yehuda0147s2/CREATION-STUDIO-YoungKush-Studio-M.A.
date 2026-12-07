import React, { useState } from 'react';
import { Clapperboard, Layers, Save } from 'lucide-react';
import { api } from '../api/client';
import type { AnalysisReport, Project, RemakePlan, WorkspaceTab } from '../types/studio';

interface RemakerViewProps {
  project: Project | null;
  analyses: AnalysisReport[];
  plans: RemakePlan[];
  onRefresh: () => Promise<void>;
  onNavigate: (tab: WorkspaceTab) => void;
}

export function RemakerView({ project, analyses, plans, onRefresh, onNavigate }: RemakerViewProps) {
  const [selectedAnalysisId, setSelectedAnalysisId] = useState(analyses[0]?.id || '');
  const [title, setTitle] = useState('Original Studio Remake Plan');
  const [targetDuration, setTargetDuration] = useState(8);
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [pacing, setPacing] = useState('balanced');
  const [visualStyle, setVisualStyle] = useState('Documentary Dark Neutral');
  const [transitionStyle, setTransitionStyle] = useState('crossfade');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [activePlanId, setActivePlanId] = useState(plans[0]?.id || '');
  const [scriptDraft, setScriptDraft] = useState('');

  if (!project) {
    return (
      <div className="bg-[#13161B] border border-[#242933] rounded-xl p-8 text-center text-sm text-[#9AA2B2]">
        Select a project to build a video recreation plan.
      </div>
    );
  }

  const currentPlan = plans.find((p) => p.id === activePlanId) || plans[0] || null;
  const storyboard: Array<{
    sceneNumber: number;
    durationSec: number;
    visualPrompt: string;
    narrationLine: string;
    transition: string;
    matchedAssetName: string;
  }> = currentPlan ? JSON.parse(currentPlan.storyboard_json || '[]') : [];
  const shotList: Array<{
    shotCode: string;
    sceneNumber: number;
    framing: string;
    cameraMove: string;
    durationSec: number;
  }> = currentPlan ? JSON.parse(currentPlan.shot_list_json || '[]') : [];

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback('');
    try {
      const created = await api.generateRemakePlan({
        projectId: project.id,
        analysisId: selectedAnalysisId || analyses[0]?.id || null,
        title,
        targetDuration,
        aspectRatio,
        pacing,
        visualStyle,
        transitionStyle,
      });
      await onRefresh();
      setActivePlanId(created.id);
      setScriptDraft(created.script_text);
      setFeedback('Generated original production plan, storyboard, shot list, and asset matching.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to generate plan');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveScript = async () => {
    if (!currentPlan) return;
    await api.updateRemakePlan(currentPlan.id, { script_text: scriptDraft || currentPlan.script_text });
    await onRefresh();
    setFeedback('Saved script revisions.');
  };

  const handleApplyToTimeline = async () => {
    if (!currentPlan) return;
    setBusy(true);
    try {
      await api.applyRemakeToTimeline(currentPlan.id);
      await onRefresh();
      setFeedback('Applied remake storyboard clips to the project timeline.');
      onNavigate('editor');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#242933] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[#F3F5F8]">AI Video Remaker</h1>
        <p className="mt-1 text-sm text-[#9AA2B2]">
          Analyze reference pacing and structure to generate an original script, storyboard, shot list, and editable timeline.
        </p>
      </div>

      {feedback && (
        <div className="px-4 py-2.5 rounded-lg bg-[#161A22] border border-[#2A3140] text-xs text-[#E6EAF0]">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleGenerate}
          className="lg:col-span-4 bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F5F8]">
            <Clapperboard className="w-4 h-4 text-[#E59A2E]" />
            <span>Remake Blueprint Settings</span>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="remake-title" className="block text-xs font-medium text-[#B6BDCB]">
              Plan Title
            </label>
            <input
              id="remake-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="remake-analysis" className="block text-xs font-medium text-[#B6BDCB]">
              Reference Analysis
            </label>
            <select
              id="remake-analysis"
              value={selectedAnalysisId || analyses[0]?.id || ''}
              onChange={(e) => setSelectedAnalysisId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
            >
              {analyses.length === 0 && <option value="">Default 3-scene template</option>}
              {analyses.map((a) => (
                <option key={a.id} value={a.id}>
                  Report {a.id} ({a.scene_count} scenes · {a.duration}s)
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="remake-duration" className="block text-xs font-medium text-[#B6BDCB]">
                Target Duration (s)
              </label>
              <input
                id="remake-duration"
                type="number"
                min={3}
                max={600}
                value={targetDuration}
                onChange={(e) => setTargetDuration(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs font-mono tabular-nums text-[#F3F5F8]"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="remake-ratio" className="block text-xs font-medium text-[#B6BDCB]">
                Aspect Ratio
              </label>
              <select
                id="remake-ratio"
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
              >
                <option value="16:9">16:9</option>
                <option value="9:16">9:16</option>
                <option value="1:1">1:1</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="remake-pacing" className="block text-xs font-medium text-[#B6BDCB]">
                Pacing
              </label>
              <select
                id="remake-pacing"
                value={pacing}
                onChange={(e) => setPacing(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
              >
                <option value="fast">Fast Cuts</option>
                <option value="balanced">Balanced</option>
                <option value="deliberate">Deliberate</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="remake-transition" className="block text-xs font-medium text-[#B6BDCB]">
                Transitions
              </label>
              <select
                id="remake-transition"
                value={transitionStyle}
                onChange={(e) => setTransitionStyle(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
              >
                <option value="crossfade">Crossfade</option>
                <option value="hard-cut">Hard Cut</option>
                <option value="dip-black">Dip to Black</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="remake-style" className="block text-xs font-medium text-[#B6BDCB]">
              Visual Style Direction
            </label>
            <input
              id="remake-style"
              type="text"
              value={visualStyle}
              onChange={(e) => setVisualStyle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 px-4 rounded-lg bg-[#E59A2E] hover:bg-[#F0A83C] text-[#0B0D10] text-xs font-semibold"
          >
            {busy ? 'Building Production Plan...' : 'Generate Production Plan'}
          </button>
        </form>

        {/* Plan Output: Script, Storyboard & Shot List */}
        <div className="lg:col-span-8 space-y-5">
          {currentPlan ? (
            <>
              <div className="bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-[#F3F5F8]">{currentPlan.title}</h2>
                    <p className="text-xs text-[#8B93A4]">
                      Original script and matched studio assets — never copies protected third-party scripts or footage.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSaveScript}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#262B35] text-xs font-medium text-[#E6EAF0] hover:bg-[#1A1E25]"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Save Script</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleApplyToTimeline}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E59A2E] hover:bg-[#F0A83C] text-[#0B0D10] text-xs font-semibold"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>Build Timeline</span>
                    </button>
                  </div>
                </div>

                <textarea
                  rows={5}
                  aria-label="Original Remake Script"
                  value={scriptDraft || currentPlan.script_text}
                  onChange={(e) => setScriptDraft(e.target.value)}
                  className="w-full p-3 rounded-lg bg-[#0B0D10] border border-[#242933] text-xs text-[#E6EAF0] font-mono leading-relaxed focus:outline-none focus:border-[#E59A2E]"
                />
              </div>

              <div className="bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#F3F5F8]">Storyboard & Asset Matching</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#242933] text-[#7B8496]">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Scene</th>
                        <th className="py-2 pr-3 font-medium">Shot / Framing</th>
                        <th className="py-2 pr-3 font-medium">Matched Asset</th>
                        <th className="py-2 pr-3 font-medium">Visual Direction</th>
                        <th className="py-2 text-right font-medium">Duration</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1D222B]">
                      {storyboard.map((sb, i) => {
                        const shot = shotList[i];
                        return (
                          <tr key={sb.sceneNumber}>
                            <td className="py-2.5 pr-3 font-mono tabular-nums text-[#F3F5F8]">
                              {shot?.shotCode || `SC-${sb.sceneNumber}`}
                            </td>
                            <td className="py-2.5 pr-3 text-[#B6BDCB]">
                              {shot ? `${shot.framing} · ${shot.cameraMove}` : sb.transition}
                            </td>
                            <td className="py-2.5 pr-3 text-[#F6B856]">{sb.matchedAssetName}</td>
                            <td className="py-2.5 pr-3 text-[#9AA2B2]">{sb.visualPrompt}</td>
                            <td className="py-2.5 text-right font-mono tabular-nums text-[#E6EAF0]">
                              {sb.durationSec}s
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <div className="bg-[#13161B] border border-[#242933] rounded-xl p-10 text-center text-sm text-[#9AA2B2]">
              Configure your remake blueprint on the left and click Generate Production Plan.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
