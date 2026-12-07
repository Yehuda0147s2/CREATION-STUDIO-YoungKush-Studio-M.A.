import React, { useState } from 'react';
import { Archive, Copy, FolderPlus, HardDriveDownload, Pencil, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { Project, WorkspaceTab } from '../types/studio';

interface ProjectsViewProps {
  projects: Project[];
  activeProject: Project | null;
  onSelectProject: (id: string) => void;
  onRefresh: () => Promise<void>;
  onNavigate: (tab: WorkspaceTab) => void;
}

export function ProjectsView({
  projects,
  activeProject,
  onSelectProject,
  onRefresh,
  onNavigate,
}: ProjectsViewProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [fps, setFps] = useState(30);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'archived'>('all');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setStatusMessage('');
    try {
      const dims =
        aspectRatio === '9:16'
          ? { w: 1080, h: 1920 }
          : aspectRatio === '1:1'
            ? { w: 1080, h: 1080 }
            : { w: 1920, h: 1080 };
      const created = await api.createProject({
        name: name.trim(),
        description: description.trim(),
        aspect_ratio: aspectRatio,
        target_width: dims.w,
        target_height: dims.h,
        target_fps: fps,
      });
      setName('');
      setDescription('');
      await onRefresh();
      onSelectProject(created.id);
      setStatusMessage(`Created project "${created.name}".`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setBusy(false);
    }
  };

  const handleRenameSubmit = async (id: string) => {
    if (!renameText.trim()) return;
    await api.updateProject(id, { name: renameText.trim() });
    setRenamingId(null);
    await onRefresh();
  };

  const handleDuplicate = async (id: string) => {
    const dup = await api.duplicateProject(id);
    await onRefresh();
    onSelectProject(dup.id);
    setStatusMessage(`Duplicated project as "${dup.name}".`);
  };

  const handleBackup = async (id: string) => {
    const res = await api.backupProject(id);
    setStatusMessage(`Backup saved to ${res.backupPath}`);
  };

  const handleArchiveToggle = async (p: Project) => {
    await api.updateProject(p.id, { status: p.status === 'archived' ? 'active' : 'archived' });
    await onRefresh();
  };

  const handleDelete = async (p: Project) => {
    await api.deleteProject(p.id);
    await onRefresh();
    setStatusMessage(`Deleted project "${p.name}".`);
  };

  const visibleProjects = projects.filter((p) => {
    if (filter === 'all') return true;
    return p.status === filter;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#242933] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F3F5F8]">Production Projects</h1>
          <p className="mt-1 text-sm text-[#9AA2B2]">
            Create, organize, back up, and switch between local video production workspaces.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#141820] border border-[#242933] rounded-lg self-start">
          {(['all', 'active', 'archived'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                filter === f ? 'bg-[#222834] text-[#F3F5F8]' : 'text-[#8B93A4] hover:text-[#E6EAF0]'
              }`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {statusMessage && (
        <div className="px-4 py-2.5 rounded-lg bg-[#161A22] border border-[#2A3140] text-xs text-[#E6EAF0]">
          {statusMessage}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Create New Project Form */}
        <form
          onSubmit={handleCreate}
          className="lg:col-span-4 bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F5F8]">
            <FolderPlus className="w-4 h-4 text-[#E59A2E]" />
            <span>New Production Project</span>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="new-project-name" className="block text-xs font-medium text-[#B6BDCB]">
              Project Name
            </label>
            <input
              id="new-project-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Documentary Episode 01"
              className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-sm text-[#F3F5F8] placeholder:text-[#5B6374] focus:outline-none focus:border-[#E59A2E]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="new-project-desc" className="block text-xs font-medium text-[#B6BDCB]">
              Description
            </label>
            <textarea
              id="new-project-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Production notes, target audience, deliverables..."
              className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-sm text-[#F3F5F8] placeholder:text-[#5B6374] focus:outline-none focus:border-[#E59A2E]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="new-project-ratio" className="block text-xs font-medium text-[#B6BDCB]">
                Aspect Ratio
              </label>
              <select
                id="new-project-ratio"
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs text-[#F3F5F8] focus:outline-none focus:border-[#E59A2E]"
              >
                <option value="16:9">16:9 Landscape (1080p)</option>
                <option value="9:16">9:16 Vertical Shorts</option>
                <option value="1:1">1:1 Square Social</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="new-project-fps" className="block text-xs font-medium text-[#B6BDCB]">
                Frame Rate
              </label>
              <select
                id="new-project-fps"
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-xs font-mono tabular-nums text-[#F3F5F8] focus:outline-none focus:border-[#E59A2E]"
              >
                <option value={24}>24 FPS</option>
                <option value={25}>25 FPS</option>
                <option value={30}>30 FPS</option>
                <option value={60}>60 FPS</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy || !name.trim()}
            className="w-full py-2.5 px-4 rounded-lg bg-[#E59A2E] hover:bg-[#F0A83C] disabled:opacity-50 text-[#0B0D10] text-sm font-semibold transition-colors"
          >
            {busy ? 'Creating Project...' : 'Create Project'}
          </button>
        </form>

        {/* Project List */}
        <div className="lg:col-span-8 space-y-3">
          {visibleProjects.length === 0 ? (
            <div className="bg-[#13161B] border border-[#242933] rounded-xl p-8 text-center">
              <p className="text-sm text-[#9AA2B2]">No projects match the selected filter.</p>
            </div>
          ) : (
            visibleProjects.map((p) => {
              const isSelected = activeProject?.id === p.id;
              return (
                <div
                  key={p.id}
                  className={`bg-[#13161B] border rounded-xl p-5 transition-colors ${
                    isSelected ? 'border-[#E59A2E]/70' : 'border-[#242933]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      {renamingId === p.id ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={renameText}
                            onChange={(e) => setRenameText(e.target.value)}
                            aria-label="New project name"
                            className="px-2.5 py-1 rounded bg-[#0B0D10] border border-[#E59A2E] text-sm text-[#F3F5F8]"
                          />
                          <button
                            type="button"
                            onClick={() => handleRenameSubmit(p.id)}
                            className="px-3 py-1 rounded bg-[#E59A2E] text-[#0B0D10] text-xs font-semibold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingId(null)}
                            className="px-2.5 py-1 rounded border border-[#262B35] text-xs text-[#9AA2B2]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-3">
                          <h2 className="text-base font-semibold text-[#F3F5F8] truncate">{p.name}</h2>
                          {isSelected && (
                            <span className="text-xs font-medium text-[#F6B856] whitespace-nowrap">
                              Active Workspace
                            </span>
                          )}
                        </div>
                      )}

                      {p.description && (
                        <p className="mt-1 text-sm text-[#9AA2B2] line-clamp-2">{p.description}</p>
                      )}

                      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-[#7B8496] font-mono tabular-nums">
                        <span>{p.aspect_ratio}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {p.target_width}×{p.target_height}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{p.target_fps} FPS</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{p.status}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectProject(p.id);
                          onNavigate('media');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#1D232E] hover:bg-[#252C3A] text-xs font-medium text-[#F3F5F8] whitespace-nowrap"
                      >
                        Open Studio
                      </button>
                      <button
                        type="button"
                        aria-label={`Rename ${p.name}`}
                        onClick={() => {
                          setRenamingId(p.id);
                          setRenameText(p.name);
                        }}
                        className="p-1.5 rounded-lg border border-[#262B35] text-[#9AA2B2] hover:text-[#F3F5F8] hover:bg-[#1A1E25]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Duplicate ${p.name}`}
                        onClick={() => handleDuplicate(p.id)}
                        className="p-1.5 rounded-lg border border-[#262B35] text-[#9AA2B2] hover:text-[#F3F5F8] hover:bg-[#1A1E25]"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Backup ${p.name}`}
                        onClick={() => handleBackup(p.id)}
                        className="p-1.5 rounded-lg border border-[#262B35] text-[#9AA2B2] hover:text-[#F3F5F8] hover:bg-[#1A1E25]"
                      >
                        <HardDriveDownload className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Archive ${p.name}`}
                        onClick={() => handleArchiveToggle(p)}
                        className="p-1.5 rounded-lg border border-[#262B35] text-[#9AA2B2] hover:text-[#F3F5F8] hover:bg-[#1A1E25]"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${p.name}`}
                        onClick={() => handleDelete(p)}
                        className="p-1.5 rounded-lg border border-[#262B35] text-[#9AA2B2] hover:text-red-400 hover:bg-[#1A1E25]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
