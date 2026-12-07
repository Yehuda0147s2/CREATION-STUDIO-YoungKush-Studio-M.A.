import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cpu, RefreshCw, Shield, XCircle } from 'lucide-react';
import { api } from '../api/client';
import type { SystemDiagnostics } from '../types/studio';
import { formatBytes } from '../utils/formatters';

interface SettingsViewProps {
  diagnostics: SystemDiagnostics | null;
  onRefreshDiagnostics: () => Promise<void>;
}

export function SettingsView({ diagnostics, onRefreshDiagnostics }: SettingsViewProps) {
  const [offlineMode, setOfflineMode] = useState(false);
  const [defaultCodec, setDefaultCodec] = useState('h264');
  const [defaultFps, setDefaultFps] = useState(30);
  const [defaultCrf, setDefaultCrf] = useState(18);
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    api
      .getSettings()
      .then((s) => {
        if (typeof s.offlineMode === 'boolean') setOfflineMode(s.offlineMode);
        if (typeof s.defaultCodec === 'string') setDefaultCodec(s.defaultCodec);
        if (typeof s.defaultFps === 'number') setDefaultFps(s.defaultFps);
        if (typeof s.defaultCrf === 'number') setDefaultCrf(s.defaultCrf);
      })
      .catch(() => undefined);
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.updateSettings({
      offlineMode,
      defaultCodec,
      defaultFps,
      defaultCrf,
    });
    await onRefreshDiagnostics();
    setSavedMsg('Studio settings persisted to SQLite.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#242933] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F3F5F8]">System Diagnostics & Settings</h1>
          <p className="mt-1 text-sm text-[#9AA2B2]">
            Real-time host hardware profile, FFmpeg encoder capabilities, installed local tools, and studio preferences.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onRefreshDiagnostics()}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#1D232E] hover:bg-[#252C3A] text-xs font-medium text-[#F3F5F8] self-start shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh Diagnostics</span>
        </button>
      </div>

      {savedMsg && (
        <div className="px-4 py-2.5 rounded-lg bg-[#122016] border border-[#24472E] text-xs text-[#A3E6B5]">
          {savedMsg}
        </div>
      )}

      {diagnostics && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#13161B] border border-[#242933] rounded-xl p-4">
            <div className="text-xs text-[#8B93A4]">Hardware Profile</div>
            <div className="mt-1 text-lg font-bold capitalize text-[#F6B856]">{diagnostics.hardwareProfile}</div>
            <div className="mt-0.5 text-xs font-mono text-[#7B8496]">
              {diagnostics.platform} · {diagnostics.arch}
            </div>
          </div>
          <div className="bg-[#13161B] border border-[#242933] rounded-xl p-4">
            <div className="text-xs text-[#8B93A4]">CPU & Memory</div>
            <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#F3F5F8]">
              {diagnostics.cpuCores} cores · {diagnostics.totalRamGb} GB
            </div>
            <div className="mt-0.5 text-xs font-mono text-[#7B8496]">
              Free RAM: {diagnostics.freeRamGb} GB
            </div>
          </div>
          <div className="bg-[#13161B] border border-[#242933] rounded-xl p-4">
            <div className="text-xs text-[#8B93A4]">GPU Acceleration</div>
            <div className="mt-1 text-lg font-bold text-[#F3F5F8] truncate">{diagnostics.gpuName}</div>
            <div className="mt-0.5 text-xs font-mono text-[#7B8496]">
              {diagnostics.gpuDetected ? `${diagnostics.gpuVramMb} MB VRAM` : 'CPU FFmpeg fallback active'}
            </div>
          </div>
          <div className="bg-[#13161B] border border-[#242933] rounded-xl p-4">
            <div className="text-xs text-[#8B93A4]">Studio Disk Usage</div>
            <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#F3F5F8]">
              {formatBytes(diagnostics.workspaceBytes + diagnostics.exportsBytes)}
            </div>
            <div className="mt-0.5 text-xs font-mono text-[#7B8496]">
              Workspace: {formatBytes(diagnostics.workspaceBytes)}
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Studio Settings Form */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-5 bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F5F8]">
            <Shield className="w-4 h-4 text-[#E59A2E]" />
            <span>Application & Privacy Settings</span>
          </div>

          <label className="flex items-start gap-3 p-3 rounded-lg bg-[#0B0D10] border border-[#242933] cursor-pointer">
            <input
              type="checkbox"
              checked={offlineMode}
              onChange={(e) => setOfflineMode(e.target.checked)}
              className="mt-0.5"
            />
            <div className="text-xs">
              <div className="font-semibold text-[#F3F5F8]">Strict Offline Local Mode</div>
              <div className="mt-0.5 text-[#8B93A4]">
                Restricts all AI and developer tools strictly to local loopback engines and disables external checks.
              </div>
            </div>
          </label>

          <div className="grid grid-cols-3 gap-3 text-xs">
            <div>
              <label htmlFor="set-codec" className="block text-[#B6BDCB] mb-1">
                Default Codec
              </label>
              <select
                id="set-codec"
                value={defaultCodec}
                onChange={(e) => setDefaultCodec(e.target.value)}
                className="w-full px-2.5 py-2 rounded bg-[#0B0D10] border border-[#262B35] text-[#F3F5F8]"
              >
                <option value="h264">H.264</option>
                <option value="h265">H.265</option>
                <option value="vp9">VP9</option>
              </select>
            </div>
            <div>
              <label htmlFor="set-fps" className="block text-[#B6BDCB] mb-1">
                Default FPS
              </label>
              <input
                id="set-fps"
                type="number"
                value={defaultFps}
                onChange={(e) => setDefaultFps(Number(e.target.value))}
                className="w-full px-2.5 py-2 rounded bg-[#0B0D10] border border-[#262B35] font-mono text-[#F3F5F8]"
              />
            </div>
            <div>
              <label htmlFor="set-crf" className="block text-[#B6BDCB] mb-1">
                Default CRF
              </label>
              <input
                id="set-crf"
                type="number"
                value={defaultCrf}
                onChange={(e) => setDefaultCrf(Number(e.target.value))}
                className="w-full px-2.5 py-2 rounded bg-[#0B0D10] border border-[#262B35] font-mono text-[#F3F5F8]"
              />
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-2.5 px-4 rounded-lg bg-[#E59A2E] hover:bg-[#F0A83C] text-[#0B0D10] text-xs font-semibold"
          >
            Save Preferences
          </button>

          {diagnostics && (
            <div className="pt-3 border-t border-[#242933] text-xs">
              <div className="font-medium text-[#B6BDCB] mb-1">Detected FFmpeg Encoders</div>
              <div className="font-mono text-[#8B93A4]">
                {diagnostics.ffmpegEncoders.length > 0 ? diagnostics.ffmpegEncoders.join(' · ') : 'None detected'}
              </div>
            </div>
          )}
        </form>

        {/* Installed Toolchain Verification Table */}
        <div className="lg:col-span-7 bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F5F8]">
            <Cpu className="w-4 h-4 text-[#E59A2E]" />
            <span>Local Toolchain & Binary Verification</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#242933] text-[#7B8496]">
                <tr>
                  <th className="py-2 pr-3 font-medium">Tool</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Version / Path</th>
                  <th className="py-2 font-medium">Capability Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D222B]">
                {diagnostics?.tools.map((tool) => (
                  <tr key={tool.name}>
                    <td className="py-2.5 pr-3 font-medium text-[#F3F5F8] whitespace-nowrap">{tool.name}</td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {tool.available ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Available</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#8B93A4]">
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Missing</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-[#9AA2B2] max-w-[180px] truncate">
                      {tool.available ? tool.path : '—'}
                    </td>
                    <td className="py-2.5 text-[#8B93A4]">{tool.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
