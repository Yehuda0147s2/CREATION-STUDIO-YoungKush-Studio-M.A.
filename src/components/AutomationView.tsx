import React, { useState } from 'react';
import { Play, Plus, Workflow } from 'lucide-react';
import { api } from '../api/client';
import type { Project, WorkflowItem, WorkflowRun } from '../types/studio';

interface AutomationViewProps {
  project: Project | null;
  workflows: WorkflowItem[];
  runs: WorkflowRun[];
  onRefresh: () => Promise<void>;
}

const AVAILABLE_OPERATIONS = [
  { type: 'analyze_video', label: 'Run Video Intelligence (FFmpeg Scene & Audio)' },
  { type: 'generate_subtitles', label: 'Prepare Subtitle Track' },
  { type: 'render_timeline', label: 'Render 720p/1080p MP4 Master' },
  { type: 'render_short', label: 'Reframe & Render 9:16 Vertical Short' },
];

export function AutomationView({ project, workflows, runs, onRefresh }: AutomationViewProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedOps, setSelectedOps] = useState<string[]>(['analyze_video', 'render_short']);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  if (!project) {
    return (
      <div className="bg-[#13161B] border border-[#242933] rounded-xl p-8 text-center text-sm text-[#9AA2B2]">
        Select a project to run production automations.
      </div>
    );
  }

  const toggleOp = (type: string) => {
    setSelectedOps((prev) => (prev.includes(type) ? prev.filter((x) => x !== type) : [...prev, type]));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || selectedOps.length === 0) return;
    setBusy(true);
    try {
      const steps = selectedOps.map((op, i) => ({
        id: `step_${i + 1}`,
        type: op,
        label: AVAILABLE_OPERATIONS.find((a) => a.type === op)?.label || op,
      }));
      await api.createWorkflow({ projectId: project.id, name: name.trim(), description, steps });
      setName('');
      setDescription('');
      await onRefresh();
      setMsg('Saved custom workflow pipeline.');
    } finally {
      setBusy(false);
    }
  };

  const handleRun = async (wf: WorkflowItem) => {
    setBusy(true);
    setMsg('');
    try {
      const res = await api.runWorkflow(wf.id, project.id);
      await onRefresh();
      setMsg(`Started workflow "${wf.name}" (Job ${res.jobId}).`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Workflow failed to start');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#242933] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[#F3F5F8]">Production Automation Engine</h1>
        <p className="mt-1 text-sm text-[#9AA2B2]">
          Chain scene analysis, subtitle preparation, master rendering, and Shorts extraction into repeatable local pipelines.
        </p>
      </div>

      {msg && (
        <div className="px-4 py-2.5 rounded-lg bg-[#161A22] border border-[#2A3140] text-xs text-[#E6EAF0]">{msg}</div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Create Custom Workflow */}
        <form
          onSubmit={handleCreate}
          className="lg:col-span-5 bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F5F8]">
            <Plus className="w-4 h-4 text-[#E59A2E]" />
            <span>Build Custom Workflow</span>
          </div>

          <div>
            <label htmlFor="wf-name" className="block text-xs text-[#B6BDCB] mb-1">
              Workflow Name
            </label>
            <input
              id="wf-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nightly Shorts Batch"
              className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
            />
          </div>

          <div>
            <label htmlFor="wf-desc" className="block text-xs text-[#B6BDCB] mb-1">
              Description
            </label>
            <input
              id="wf-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional pipeline summary..."
              className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8]"
            />
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-[#B6BDCB]">Connected Pipeline Steps</div>
            {AVAILABLE_OPERATIONS.map((op) => (
              <label
                key={op.type}
                className="flex items-center gap-2.5 p-2.5 rounded-lg bg-[#0B0D10] border border-[#242933] text-xs text-[#E6EAF0] cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={selectedOps.includes(op.type)}
                  onChange={() => toggleOp(op.type)}
                />
                <span>{op.label}</span>
              </label>
            ))}
          </div>

          <button
            type="submit"
            disabled={busy || !name.trim() || selectedOps.length === 0}
            className="w-full py-2.5 px-4 rounded-lg bg-[#E59A2E] hover:bg-[#F0A83C] disabled:opacity-40 text-[#0B0D10] text-xs font-semibold"
          >
            Save Workflow
          </button>
        </form>

        {/* Saved Workflows & Runs */}
        <div className="lg:col-span-7 space-y-5">
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-[#F3F5F8]">Templates & Saved Pipelines</h2>
            {workflows.map((wf) => {
              const steps = JSON.parse(wf.steps_json || '[]') as Array<{ id: string; label: string }>;
              return (
                <div key={wf.id} className="bg-[#13161B] border border-[#242933] rounded-xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Workflow className="w-4 h-4 text-[#E59A2E]" />
                        <span className="text-sm font-semibold text-[#F3F5F8]">{wf.name}</span>
                        {wf.is_template === 1 && (
                          <span className="text-[11px] text-[#7B8496]">Template</span>
                        )}
                      </div>
                      {wf.description && <p className="mt-1 text-xs text-[#9AA2B2]">{wf.description}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRun(wf)}
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E59A2E] hover:bg-[#F0A83C] text-[#0B0D10] text-xs font-semibold shrink-0"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Run Pipeline</span>
                    </button>
                  </div>
                  <div className="text-xs text-[#8B93A4] font-mono">
                    {steps.map((s, idx) => `${idx + 1}. ${s.label}`).join('  →  ')}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-[#13161B] border border-[#242933] rounded-xl p-4 space-y-3">
            <h2 className="text-sm font-semibold text-[#F3F5F8]">Recent Workflow Executions</h2>
            {runs.length === 0 ? (
              <p className="text-xs text-[#8B93A4]">Run a workflow pipeline to view step execution logs.</p>
            ) : (
              <div className="space-y-2">
                {runs.slice(0, 6).map((r) => {
                  const logs = JSON.parse(r.logs_json || '[]') as string[];
                  return (
                    <div key={r.id} className="p-3 rounded-lg bg-[#0B0D10] border border-[#242933] text-xs space-y-1">
                      <div className="flex justify-between font-mono tabular-nums">
                        <span className="text-[#E6EAF0]">{r.id}</span>
                        <span className={r.status === 'completed' ? 'text-emerald-400' : 'text-[#F6B856]'}>
                          {r.status} · step {r.current_step}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#8B93A4]">{logs[logs.length - 1] || 'Queued'}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
