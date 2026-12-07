import React, { useState } from 'react';
import {
  Activity,
  Bot,
  Clapperboard,
  Cpu,
  Download,
  Film,
  FolderKanban,
  Languages,
  Layers,
  Menu,
  PlaySquare,
  Scissors,
  Sparkles,
  Workflow,
  X,
} from 'lucide-react';
import type { Project, StudioJob, WorkspaceTab } from '../types/studio';

interface NavGroup {
  label: string;
  items: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { id: 'projects', label: 'Projects', icon: FolderKanban },
      { id: 'media', label: 'Media Library', icon: Film },
    ],
  },
  {
    label: 'Intelligence & AI',
    items: [
      { id: 'analysis', label: 'Video Intelligence', icon: Activity },
      { id: 'remaker', label: 'Video Remaker', icon: Clapperboard },
      { id: 'production', label: 'AI Production', icon: Sparkles },
    ],
  },
  {
    label: 'Post-Production',
    items: [
      { id: 'subtitles', label: 'Subtitles & RTL', icon: Languages },
      { id: 'editor', label: 'Timeline Editor', icon: Layers },
      { id: 'shorts', label: 'Shorts Creator', icon: Scissors },
      { id: 'exports', label: 'Render & Exports', icon: Download },
    ],
  },
  {
    label: 'Engine & System',
    items: [
      { id: 'automation', label: 'Automation', icon: Workflow },
      { id: 'models', label: 'Models & OpenCode', icon: Bot },
      { id: 'settings', label: 'System & Settings', icon: Cpu },
    ],
  },
];

interface StudioShellProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  projects: Project[];
  activeProject: Project | null;
  onSelectProject: (id: string) => void;
  activeJobs: StudioJob[];
  onQuickRender: () => void;
  children: React.ReactNode;
}

export function StudioShell({
  activeTab,
  onSelectTab,
  projects,
  activeProject,
  onSelectProject,
  activeJobs,
  onQuickRender,
  children,
}: StudioShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const runningCount = activeJobs.filter((j) => j.status === 'running' || j.status === 'queued').length;
  const activeTabLabel =
    NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === activeTab)?.label || 'Workspace';

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#11141A] border-r border-[#242933] px-3 py-4">
      <div className="space-y-5 overflow-y-auto pr-1">
        <div className="px-2.5 pt-0.5 pb-3 border-b border-[#242933]">
          <div className="text-[15px] font-bold tracking-tight text-[#F3F5F8] whitespace-nowrap">
            CREATION STUDIO
          </div>
          <div className="mt-0.5 text-xs text-[#8B93A4] whitespace-nowrap">YoungKush Studio M.A.</div>
        </div>

        <nav aria-label="Studio Workspaces" className="space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              <div className="px-2.5 mb-1.5 text-[11px] font-medium text-[#7B8496]">{group.label}</div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#E59A2E]/15 text-[#F6B856]'
                          : 'text-[#B6BDCB] hover:bg-[#1A1E26] hover:text-[#F3F5F8]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      <div className="pt-3 border-t border-[#242933] px-2.5 text-xs text-[#7B8496]">
        <div>Local Open-Source Engine</div>
        <div className="mt-0.5 text-[#9AA2B2] truncate">No watermarks · Offline-capable</div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0B0D10] text-[#E6EAF0] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[260px] h-full shadow-2xl">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close navigation drawer"
            onClick={() => setMobileMenuOpen(false)}
            className="flex-1 bg-black/60"
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Top Bar Contract: Breadcrumb + Project Switcher — Primary Action */}
        <header className="sticky top-0 z-30 h-14 bg-[#0E1116]/95 backdrop-blur border-b border-[#242933] px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <button
              type="button"
              aria-label="Toggle studio menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden p-2 rounded-lg border border-[#262B35] text-[#C8CFD9] hover:bg-[#1A1E25] shrink-0"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>

            <div className="flex items-center gap-2 text-sm min-w-0 flex-1">
              <span className="text-[#7B8496] hidden sm:inline whitespace-nowrap">Studio</span>
              <span className="text-[#4B5262] hidden sm:inline">/</span>
              <label htmlFor="active-project-select" className="sr-only">
                Active project
              </label>
              <select
                id="active-project-select"
                value={activeProject?.id || ''}
                onChange={(e) => onSelectProject(e.target.value)}
                className="bg-[#161A22] border border-[#262B35] rounded-md px-2.5 py-1.5 text-xs font-medium text-[#F3F5F8] max-w-[165px] sm:max-w-[260px] truncate focus:outline-none focus:border-[#E59A2E]"
              >
                {projects.length === 0 && <option value="">No projects</option>}
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <span className="text-[#4B5262]">/</span>
              <span className="font-medium text-[#E6EAF0] truncate whitespace-nowrap">{activeTabLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {runningCount > 0 && (
              <button
                type="button"
                onClick={() => onSelectTab('exports')}
                className="text-xs font-mono tabular-nums text-[#F6B856] hover:underline whitespace-nowrap shrink-0"
              >
                {runningCount} active job{runningCount > 1 ? 's' : ''}
              </button>
            )}
            <button
              type="button"
              onClick={onQuickRender}
              disabled={!activeProject}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-[#E59A2E] hover:bg-[#F0A83C] disabled:opacity-40 text-[#0B0D10] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <PlaySquare className="w-3.5 h-3.5" />
              <span>Render Master</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
