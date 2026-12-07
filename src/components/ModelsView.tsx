import React, { useState } from 'react';
import { Bot, CheckCircle2, FileCode2, Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { ModelDiscoveryResponse } from '../types/studio';
import { formatBytes } from '../utils/formatters';

interface ModelsViewProps {
  discovery: ModelDiscoveryResponse | null;
  onRefresh: () => Promise<void>;
}

export function ModelsView({ discovery, onRefresh }: ModelsViewProps) {
  const [name, setName] = useState('');
  const [provider, setProvider] = useState('whisper.cpp');
  const [category, setCategory] = useState('speech-recognition');
  const [localPath, setLocalPath] = useState('');
  const [licenseName, setLicenseName] = useState('MIT');
  const [minRamGb, setMinRamGb] = useState(4);
  const [testOutput, setTestOutput] = useState('');
  const [busy, setBusy] = useState(false);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await api.registerModel({
        name: name.trim(),
        provider,
        category,
        local_path: localPath.trim(),
        license_name: licenseName.trim(),
        min_ram_gb: minRamGb,
      });
      setName('');
      setLocalPath('');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleTestModel = async (id: string) => {
    const res = await api.testModel(id);
    setTestOutput(res.message);
  };

  const handleWriteOpencode = async () => {
    const res = await api.writeOpencodeConfig();
    setTestOutput(`Wrote OpenCode configuration template to ${res.configPath}`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#242933] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F3F5F8]">Model Manager & OpenCode Discovery</h1>
          <p className="mt-1 text-sm text-[#9AA2B2]">
            Inspect local AI runtimes (Ollama, llama.cpp, ComfyUI, OpenCode), register local weight files, and verify licenses.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onRefresh()}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#1D232E] hover:bg-[#252C3A] text-xs font-medium text-[#F3F5F8] self-start shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Rescan Local Providers</span>
        </button>
      </div>

      {testOutput && (
        <div className="px-4 py-2.5 rounded-lg bg-[#161A22] border border-[#2A3140] text-xs text-[#E6EAF0]">
          {testOutput}
        </div>
      )}

      {/* Local Inference Providers */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {discovery?.providers.map((p) => (
          <div key={p.id} className="bg-[#13161B] border border-[#242933] rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#F3F5F8]">{p.name}</span>
              <span className={`text-xs font-medium ${p.reachable ? 'text-emerald-400' : 'text-[#8B93A4]'}`}>
                {p.reachable ? 'Reachable' : 'Not running'}
              </span>
            </div>
            <div className="text-xs font-mono text-[#7B8496] truncate">{p.endpoint}</div>
            <div className="text-xs text-[#9AA2B2]">
              {p.pricingTier === 'free-local' ? 'Free local runtime · No auth required' : 'External'}
            </div>
            {p.error && <div className="text-[11px] text-[#7B8496]">{p.error}</div>}
            {p.models.length > 0 && (
              <div className="pt-2 border-t border-[#1E232C] text-xs text-[#E6EAF0]">
                {p.models.length} model(s) loaded
              </div>
            )}
          </div>
        ))}
      </div>

      {/* OpenCode Integration + Register Model Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F5F8]">
              <Bot className="w-4 h-4 text-[#E59A2E]" />
              <span>OpenCode Developer Assistant</span>
            </div>
            <span
              className={`text-xs font-medium ${
                discovery?.opencode.installed ? 'text-emerald-400' : 'text-[#8B93A4]'
              }`}
            >
              {discovery?.opencode.installed ? 'CLI Installed' : 'Optional / Not installed'}
            </span>
          </div>

          <p className="text-xs text-[#9AA2B2]">
            OpenCode is optional and never required for video editing or FFmpeg rendering. Write a local Ollama-backed
            configuration template to keep all developer prompts strictly on loopback.
          </p>

          <pre className="p-3 rounded-lg bg-[#0B0D10] border border-[#242933] text-[11px] font-mono text-[#C8CFD9] overflow-x-auto">
            {JSON.stringify(discovery?.opencode.configTemplate || {}, null, 2)}
          </pre>

          <button
            type="button"
            onClick={handleWriteOpencode}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#1D232E] hover:bg-[#252C3A] text-xs font-semibold text-[#F3F5F8]"
          >
            <FileCode2 className="w-3.5 h-3.5 text-[#E59A2E]" />
            <span>Write workspace/opencode.json</span>
          </button>
        </div>

        <form
          onSubmit={handleRegister}
          className="lg:col-span-7 bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F5F8]">
            <Plus className="w-4 h-4 text-[#E59A2E]" />
            <span>Register Local Model Weights</span>
          </div>
          <p className="text-xs text-[#9AA2B2]">
            Creation Studio never silently downloads multi-gigabyte weights or routes data to paid remote APIs.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label htmlFor="mod-name" className="block text-[#B6BDCB] mb-1">
                Model Name
              </label>
              <input
                id="mod-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="ggml-medium.bin"
                className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-[#F3F5F8]"
              />
            </div>
            <div>
              <label htmlFor="mod-provider" className="block text-[#B6BDCB] mb-1">
                Provider / Runtime
              </label>
              <select
                id="mod-provider"
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-[#F3F5F8]"
              >
                <option value="whisper.cpp">whisper.cpp</option>
                <option value="piper">Piper TTS</option>
                <option value="ollama">Ollama</option>
                <option value="llama.cpp">llama.cpp</option>
                <option value="comfyui">ComfyUI / SDXL</option>
                <option value="argos-translate">Argos Translate</option>
              </select>
            </div>
            <div>
              <label htmlFor="mod-category" className="block text-[#B6BDCB] mb-1">
                Category
              </label>
              <select
                id="mod-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-[#F3F5F8]"
              >
                <option value="speech-recognition">Speech Recognition</option>
                <option value="voice-synthesis">Voice Synthesis</option>
                <option value="image-generation">Image Generation</option>
                <option value="translation">Translation</option>
                <option value="llm">Local LLM</option>
              </select>
            </div>
            <div>
              <label htmlFor="mod-license" className="block text-[#B6BDCB] mb-1">
                Weights License
              </label>
              <input
                id="mod-license"
                type="text"
                value={licenseName}
                onChange={(e) => setLicenseName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] text-[#F3F5F8]"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="mod-path" className="block text-[#B6BDCB] mb-1">
                Local File Path (under workspace/models/ or system path)
              </label>
              <input
                id="mod-path"
                type="text"
                value={localPath}
                onChange={(e) => setLocalPath(e.target.value)}
                placeholder="workspace/models/ggml-base.en.bin"
                className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] font-mono text-[#F3F5F8]"
              />
            </div>
            <div>
              <label htmlFor="mod-ram" className="block text-[#B6BDCB] mb-1">
                Min RAM (GB)
              </label>
              <input
                id="mod-ram"
                type="number"
                min={1}
                max={128}
                value={minRamGb}
                onChange={(e) => setMinRamGb(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0D10] border border-[#262B35] font-mono text-[#F3F5F8]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy || !name.trim()}
            className="px-4 py-2 rounded-lg bg-[#E59A2E] hover:bg-[#F0A83C] text-[#0B0D10] text-xs font-semibold"
          >
            Register Model Entry
          </button>
        </form>
      </div>

      {/* Model Catalog & License Table */}
      <div className="bg-[#13161B] border border-[#242933] rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-[#F3F5F8]">Model Registry & License Verification</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#242933] text-[#7B8496]">
              <tr>
                <th className="py-2 pr-3 font-medium">Model</th>
                <th className="py-2 pr-3 font-medium">Provider</th>
                <th className="py-2 pr-3 font-medium">License</th>
                <th className="py-2 pr-3 font-medium">Size / Min RAM</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D222B]">
              {discovery?.catalog.map((m) => (
                <tr key={m.id}>
                  <td className="py-3 pr-3 font-medium text-[#F3F5F8]">
                    {m.name}
                    {m.is_default === 1 && <span className="ml-2 text-[#F6B856]">(Default)</span>}
                  </td>
                  <td className="py-3 pr-3 text-[#B6BDCB]">{m.provider}</td>
                  <td className="py-3 pr-3 text-[#9AA2B2]">{m.license_name}</td>
                  <td className="py-3 pr-3 font-mono tabular-nums text-[#9AA2B2]">
                    {formatBytes(m.size_bytes)} · {m.min_ram_gb} GB
                  </td>
                  <td className="py-3 pr-3">
                    {m.is_installed ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Installed</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#8B93A4]">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Not installed</span>
                      </span>
                    )}
                  </td>
                  <td className="py-3 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleTestModel(m.id)}
                      className="px-2.5 py-1 rounded border border-[#262B35] text-[#E6EAF0] hover:bg-[#1A1E25]"
                    >
                      Verify
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.setDefaultModel(m.id);
                        await onRefresh();
                      }}
                      className="px-2.5 py-1 rounded border border-[#262B35] text-[#F6B856] hover:bg-[#1A1E25]"
                    >
                      Set Default
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${m.name}`}
                      onClick={async () => {
                        await api.deleteModel(m.id);
                        await onRefresh();
                      }}
                      className="p-1 text-[#7B8496] hover:text-red-400 inline-flex align-middle"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
