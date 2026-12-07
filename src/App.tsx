import { useCallback, useEffect, useState } from 'react';
import { api } from './api/client';
import { AnalysisView } from './components/AnalysisView';
import { AutomationView } from './components/AutomationView';
import { EditorView } from './components/EditorView';
import { ExportsView } from './components/ExportsView';
import { MediaLibraryView } from './components/MediaLibraryView';
import { ModelsView } from './components/ModelsView';
import { ProductionView } from './components/ProductionView';
import { ProjectsView } from './components/ProjectsView';
import { RemakerView } from './components/RemakerView';
import { SettingsView } from './components/SettingsView';
import { ShortsView } from './components/ShortsView';
import { StudioShell } from './components/StudioShell';
import { SubtitlesView } from './components/SubtitlesView';
import type {
  AnalysisReport,
  ExportRecord,
  MediaAsset,
  ModelDiscoveryResponse,
  Project,
  RemakePlan,
  StudioJob,
  SubtitleTrack,
  SystemDiagnostics,
  Timeline,
  WorkflowItem,
  WorkflowRun,
  WorkspaceTab,
} from './types/studio';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('media');
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [media, setMedia] = useState<MediaAsset[]>([]);
  const [analyses, setAnalyses] = useState<AnalysisReport[]>([]);
  const [remakePlans, setRemakePlans] = useState<RemakePlan[]>([]);
  const [subtitleTracks, setSubtitleTracks] = useState<SubtitleTrack[]>([]);
  const [timelines, setTimelines] = useState<Timeline[]>([]);
  const [jobs, setJobs] = useState<StudioJob[]>([]);
  const [exportsList, setExportsList] = useState<ExportRecord[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [workflowRuns, setWorkflowRuns] = useState<WorkflowRun[]>([]);
  const [diagnostics, setDiagnostics] = useState<SystemDiagnostics | null>(null);
  const [modelDiscovery, setModelDiscovery] = useState<ModelDiscoveryResponse | null>(null);
  const [selectedAnalysisAssetId, setSelectedAnalysisAssetId] = useState<string>('');
  const [loading, setLoading] = useState(true);

  const loadProjectsAndSystem = useCallback(async () => {
    const [projList, diag, models] = await Promise.all([
      api.getProjects(),
      api.getDiagnostics(),
      api.discoverModels(),
    ]);
    setProjects(projList);
    setDiagnostics(diag);
    setModelDiscovery(models);
    setActiveProjectId((prev) => {
      if (prev && projList.some((p) => p.id === prev)) return prev;
      return projList[0]?.id || '';
    });
    setLoading(false);
  }, []);

  const loadProjectWorkspace = useCallback(async (projectId: string) => {
    if (!projectId) return;
    const [m, a, r, s, t, j, e, w, wr] = await Promise.all([
      api.getMedia(projectId),
      api.getAnalyses(projectId),
      api.getRemakePlans(projectId),
      api.getSubtitleTracks(projectId),
      api.getTimelines(projectId),
      api.getJobs(projectId),
      api.getExports(projectId),
      api.getWorkflows(projectId),
      api.getWorkflowRuns(),
    ]);
    setMedia(m);
    setAnalyses(a);
    setRemakePlans(r);
    setSubtitleTracks(s);
    setTimelines(t);
    setJobs(j);
    setExportsList(e);
    setWorkflows(w);
    setWorkflowRuns(wr);
  }, []);

  useEffect(() => {
    loadProjectsAndSystem().catch(() => setLoading(false));
  }, [loadProjectsAndSystem]);

  useEffect(() => {
    if (activeProjectId) {
      loadProjectWorkspace(activeProjectId).catch(() => undefined);
    }
  }, [activeProjectId, loadProjectWorkspace]);

  // Live SSE Job Progress & Background Seed Stream
  useEffect(() => {
    const es = new EventSource('/api/jobs/stream');
    es.onmessage = (evt) => {
      try {
        const updatedJob = JSON.parse(evt.data) as StudioJob;
        setJobs((prev) => {
          const exists = prev.some((j) => j.id === updatedJob.id);
          return exists ? prev.map((j) => (j.id === updatedJob.id ? updatedJob : j)) : [updatedJob, ...prev];
        });
        if (updatedJob.status === 'completed' && activeProjectId) {
          loadProjectWorkspace(activeProjectId).catch(() => undefined);
        }
      } catch {
        // Ignore heartbeat or malformed event
      }
    };
    const handleStudioRefresh = () => {
      if (activeProjectId) {
        loadProjectWorkspace(activeProjectId).catch(() => undefined);
      } else {
        loadProjectsAndSystem().catch(() => undefined);
      }
    };
    es.addEventListener('studio-refresh', handleStudioRefresh);
    return () => {
      es.removeEventListener('studio-refresh', handleStudioRefresh);
      es.close();
    };
  }, [activeProjectId, loadProjectWorkspace, loadProjectsAndSystem]);

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;

  const refreshWorkspace = useCallback(async () => {
    await loadProjectsAndSystem();
    if (activeProjectId) {
      await loadProjectWorkspace(activeProjectId);
    }
  }, [activeProjectId, loadProjectWorkspace, loadProjectsAndSystem]);

  const handleQuickRender = async () => {
    if (!activeProject) return;
    setActiveTab('exports');
    try {
      await api.startRender({
        projectId: activeProject.id,
        width: activeProject.target_width || 1280,
        height: activeProject.target_height || 720,
        fps: activeProject.target_fps || 24,
        codec: 'h264',
        format: 'mp4',
        crf: 19,
        title: activeProject.name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
      });
      await loadProjectWorkspace(activeProject.id);
    } catch {
      // Errors are surfaced inside ExportsView
    }
  };

  return (
    <StudioShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      projects={projects}
      activeProject={activeProject}
      onSelectProject={setActiveProjectId}
      activeJobs={jobs}
      onQuickRender={handleQuickRender}
    >
      {loading ? (
        <div className="space-y-4">
          <div className="h-10 w-64 rounded-lg bg-[#161A22] animate-pulse" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="h-44 rounded-xl bg-[#161A22] animate-pulse" />
            <div className="h-44 rounded-xl bg-[#161A22] animate-pulse" />
            <div className="h-44 rounded-xl bg-[#161A22] animate-pulse" />
          </div>
        </div>
      ) : (
        <>
          {activeTab === 'projects' && (
            <ProjectsView
              projects={projects}
              activeProject={activeProject}
              onSelectProject={setActiveProjectId}
              onRefresh={refreshWorkspace}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'media' && (
            <MediaLibraryView
              project={activeProject}
              media={media}
              onRefresh={refreshWorkspace}
              onSelectForAnalysis={setSelectedAnalysisAssetId}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'analysis' && (
            <AnalysisView
              project={activeProject}
              media={media}
              analyses={analyses}
              selectedAssetId={selectedAnalysisAssetId}
              onSelectAssetId={setSelectedAnalysisAssetId}
              onRefresh={refreshWorkspace}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'remaker' && (
            <RemakerView
              project={activeProject}
              analyses={analyses}
              plans={remakePlans}
              onRefresh={refreshWorkspace}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'production' && (
            <ProductionView
              project={activeProject}
              media={media}
              diagnostics={diagnostics}
              onRefresh={refreshWorkspace}
            />
          )}
          {activeTab === 'subtitles' && (
            <SubtitlesView
              project={activeProject}
              media={media}
              tracks={subtitleTracks}
              onRefresh={refreshWorkspace}
            />
          )}
          {activeTab === 'editor' && (
            <EditorView
              project={activeProject}
              media={media}
              timelines={timelines}
              onRefresh={refreshWorkspace}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'shorts' && (
            <ShortsView
              project={activeProject}
              media={media}
              subtitleTracks={subtitleTracks}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'exports' && (
            <ExportsView
              project={activeProject}
              jobs={jobs}
              exportsList={exportsList}
              subtitleTracks={subtitleTracks}
              onRefresh={refreshWorkspace}
            />
          )}
          {activeTab === 'automation' && (
            <AutomationView
              project={activeProject}
              workflows={workflows}
              runs={workflowRuns}
              onRefresh={refreshWorkspace}
            />
          )}
          {activeTab === 'models' && (
            <ModelsView
              discovery={modelDiscovery}
              onRefresh={async () => {
                setModelDiscovery(await api.discoverModels());
              }}
            />
          )}
          {activeTab === 'settings' && (
            <SettingsView
              diagnostics={diagnostics}
              onRefreshDiagnostics={async () => {
                setDiagnostics(await api.getDiagnostics());
              }}
            />
          )}
        </>
      )}
    </StudioShell>
  );
}
