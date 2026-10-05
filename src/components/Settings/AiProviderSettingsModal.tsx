import React, { useState, useEffect } from 'react';
import {
  X,
  Sparkles,
  Server,
  Key,
  Globe,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Save,
  RefreshCw,
  Zap,
  ShieldCheck,
  Cpu
} from 'lucide-react';
import { DatabaseApiClient } from '../../services/databaseApi';
import {
  AiProviderCapabilities,
  SanitizedAiProviderConfig,
  AiModelInfo
} from '../../types/database';

interface AiProviderSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfigSaved?: (config: SanitizedAiProviderConfig) => void;
}

export const AiProviderSettingsModal: React.FC<AiProviderSettingsModalProps> = ({
  isOpen,
  onClose,
  onConfigSaved
}) => {
  const [providers, setProviders] = useState<AiProviderCapabilities[]>([]);
  const [activeConfig, setActiveConfig] = useState<SanitizedAiProviderConfig | null>(null);

  // Form states
  const [selectedProviderId, setSelectedProviderId] = useState<string>('gemini');
  const [model, setModel] = useState<string>('gemini-3.8-flash');
  const [apiKey, setApiKey] = useState<string>('');
  const [baseUrl, setBaseUrl] = useState<string>('');

  // Status & Feedback states
  const [availableModels, setAvailableModels] = useState<AiModelInfo[]>([]);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [testResult, setTestResult] = useState<{ success?: boolean; latencyMs?: number; error?: string } | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Load initial AI status and providers list on open
  useEffect(() => {
    if (!isOpen) return;

    let mounted = true;
    DatabaseApiClient.getAiStatus()
      .then(st => {
        if (!mounted) return;
        if (st.providers) {
          setProviders(st.providers);
        }
        if (st.config) {
          setActiveConfig(st.config);
          setSelectedProviderId(st.config.providerId);
          setModel(st.config.model);
          setBaseUrl(st.config.baseUrl || '');
        }
      })
      .catch(() => {});

    return () => {
      mounted = false;
    };
  }, [isOpen]);

  // Handle provider selection change
  const handleProviderChange = (providerId: string) => {
    setSelectedProviderId(providerId);
    setTestResult(null);
    setSaveSuccess(false);

    const caps = providers.find(p => p.id === providerId);
    if (caps) {
      // Set default values for selected provider
      if (!model || !caps.knownModels.includes(model)) {
        setModel(caps.defaultModel);
      }
      if (caps.supportsBaseUrl) {
        setBaseUrl(caps.defaultBaseUrl || '');
      } else {
        setBaseUrl('');
      }
    }
  };

  // Fetch available models from provider API
  const handleFetchModels = async () => {
    setIsLoadingModels(true);
    try {
      const fetched = await DatabaseApiClient.getAiModels(selectedProviderId, baseUrl || undefined);
      setAvailableModels(fetched);
      if (fetched.length > 0 && !fetched.some(m => m.id === model)) {
        setModel(fetched[0].id);
      }
    } catch {
      setAvailableModels([]);
    } finally {
      setIsLoadingModels(false);
    }
  };

  // Test Connection
  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const result = await DatabaseApiClient.testAiProvider({
        providerId: selectedProviderId,
        model,
        apiKey: apiKey.trim() || undefined,
        baseUrl: baseUrl.trim() || undefined
      });
      setTestResult(result);
    } catch (err: any) {
      setTestResult({
        success: false,
        error: err?.message || 'Failed to connect to AI provider'
      });
    } finally {
      setIsTesting(false);
    }
  };

  // Save Configuration
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSaveSuccess(false);
    try {
      const updated = await DatabaseApiClient.saveAiProvider({
        providerId: selectedProviderId as any,
        model: model.trim(),
        apiKey: apiKey.trim() || undefined,
        baseUrl: baseUrl.trim() || undefined
      });

      setActiveConfig(updated);
      setSaveSuccess(true);
      setApiKey(''); // Clear plaintext key after save
      if (onConfigSaved) {
        onConfigSaved(updated);
      }

      setTimeout(() => {
        setSaveSuccess(false);
      }, 3000);
    } catch (err: any) {
      setTestResult({
        success: false,
        error: err?.message || 'Failed to save AI provider configuration'
      });
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  const currentCaps = providers.find(p => p.id === selectedProviderId) || {
    id: 'gemini',
    name: 'Google Gemini',
    requiresApiKey: true,
    supportsBaseUrl: false,
    defaultModel: 'gemini-3.8-flash',
    knownModels: ['gemini-3.8-flash', 'gemini-3.1-pro-preview', 'gemini-3.1-flash-lite']
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-xl shadow-2xl w-full max-w-xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-950/60">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">AI Provider Settings</h2>
              <p className="text-xs text-slate-400">Bring your own AI provider & model for DataPilot AI</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body / Form */}
        <form onSubmit={handleSave} className="p-6 space-y-5 overflow-y-auto max-h-[75vh]">
          {/* Active Provider Indicator Banner */}
          {activeConfig && (
            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between text-xs">
              <div className="flex items-center space-x-2">
                <span className={`w-2 h-2 rounded-full ${activeConfig.isConfigured ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
                <span className="text-slate-300 font-medium">Active Provider:</span>
                <span className="font-semibold text-white">{activeConfig.providerName}</span>
                <span className="font-mono text-indigo-300 px-1.5 py-0.5 rounded bg-indigo-500/10 border border-indigo-500/20">
                  {activeConfig.model}
                </span>
              </div>
              <span className={`text-[10px] uppercase font-mono px-2 py-0.5 rounded font-bold ${
                activeConfig.isConfigured
                  ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
                  : 'bg-amber-500/10 text-amber-300 border border-amber-500/20'
              }`}>
                {activeConfig.isConfigured ? 'Ready' : 'Incomplete'}
              </span>
            </div>
          )}

          {/* Provider Dropdown */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5 text-indigo-400" />
              <span>AI Provider</span>
            </label>
            <select
              value={selectedProviderId}
              onChange={e => handleProviderChange(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 text-sm text-white rounded-lg px-3.5 py-2.5 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-colors"
            >
              <option value="gemini">Google Gemini (Default)</option>
              <option value="openai">OpenAI</option>
              <option value="ollama">Ollama (Local LLM)</option>
              <option value="openrouter">OpenRouter</option>
              <option value="groq">Groq</option>
              <option value="openai_compatible">Custom OpenAI-Compatible API</option>
            </select>
          </div>

          {/* Base URL Input (if supported) */}
          {currentCaps.supportsBaseUrl && (
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Base URL {selectedProviderId === 'openai_compatible' && <span className="text-rose-400">*</span>}</span>
                </span>
                {currentCaps.defaultBaseUrl && (
                  <button
                    type="button"
                    onClick={() => setBaseUrl(currentCaps.defaultBaseUrl || '')}
                    className="text-[10px] text-indigo-400 hover:underline"
                  >
                    Reset Default
                  </button>
                )}
              </label>
              <input
                type="text"
                value={baseUrl}
                onChange={e => setBaseUrl(e.target.value)}
                placeholder={currentCaps.defaultBaseUrl || 'http://localhost:11434/v1'}
                className="w-full bg-slate-950 border border-slate-700 text-sm text-white rounded-lg px-3.5 py-2.5 font-mono focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-colors"
              />
            </div>
          )}

          {/* Model Selection Input / Dropdown */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-indigo-400" />
                <span>Model ID *</span>
              </label>
              <button
                type="button"
                onClick={handleFetchModels}
                disabled={isLoadingModels}
                className="text-[11px] text-slate-400 hover:text-indigo-300 flex items-center gap-1 px-2 py-0.5 rounded hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${isLoadingModels ? 'animate-spin text-indigo-400' : ''}`} />
                <span>{isLoadingModels ? 'Fetching...' : 'Fetch Available Models'}</span>
              </button>
            </div>

            {availableModels.length > 0 ? (
              <select
                value={model}
                onChange={e => setModel(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 text-sm text-white rounded-lg px-3.5 py-2.5 font-mono focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-colors"
              >
                {availableModels.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.name || m.id}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={model}
                onChange={e => setModel(e.target.value)}
                placeholder={currentCaps.defaultModel}
                className="w-full bg-slate-950 border border-slate-700 text-sm text-white rounded-lg px-3.5 py-2.5 font-mono focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-colors"
              />
            )}

            {/* Quick model presets pills */}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {currentCaps.knownModels.map(km => (
                <button
                  key={km}
                  type="button"
                  onClick={() => setModel(km)}
                  className={`text-[10px] font-mono px-2 py-1 rounded border transition-colors ${
                    model === km
                      ? 'bg-indigo-600/30 text-indigo-200 border-indigo-500/60 font-semibold'
                      : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white hover:border-slate-700'
                  }`}
                >
                  {km}
                </button>
              ))}
            </div>
          </div>

          {/* API Key Input */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Key className="w-3.5 h-3.5 text-indigo-400" />
                <span>
                  API Key {currentCaps.requiresApiKey ? <span className="text-rose-400">*</span> : <span className="text-slate-500 font-normal">(Optional)</span>}
                </span>
              </span>
              {activeConfig?.hasApiKey && activeConfig.providerId === selectedProviderId && (
                <span className="text-[10px] text-emerald-400 flex items-center gap-1 font-mono">
                  <ShieldCheck className="w-3 h-3" />
                  <span>Encrypted Key Saved</span>
                </span>
              )}
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={e => setApiKey(e.target.value)}
              placeholder={
                activeConfig?.hasApiKey && activeConfig.providerId === selectedProviderId
                  ? '•••••••••••••••••••••••• (Leave blank to keep existing)'
                  : currentCaps.requiresApiKey ? 'Enter API Key...' : 'Optional API Key'
              }
              className="w-full bg-slate-950 border border-slate-700 text-sm text-white rounded-lg px-3.5 py-2.5 font-mono focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-colors placeholder:text-slate-600"
            />
            <p className="text-[10px] text-slate-500 mt-1">
              Credentials are encrypted server-side using AES-256 and never sent back to the browser or written to local storage.
            </p>
          </div>

          {/* Test Connection Output Feedback */}
          {testResult && (
            <div className={`p-3 rounded-lg border text-xs flex items-start gap-2.5 ${
              testResult.success
                ? 'bg-emerald-950/40 border-emerald-800 text-emerald-300'
                : 'bg-rose-950/40 border-rose-800 text-rose-300'
            }`}>
              {testResult.success ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <div className="font-semibold">
                  {testResult.success ? 'Provider Connection Verified!' : 'Connection Test Failed'}
                  {testResult.latencyMs !== undefined && (
                    <span className="ml-2 font-mono text-[10px] opacity-80">({testResult.latencyMs}ms)</span>
                  )}
                </div>
                {testResult.error && (
                  <p className="text-[11px] opacity-90">{testResult.error}</p>
                )}
              </div>
            </div>
          )}

          {/* Save Success Banner */}
          {saveSuccess && (
            <div className="p-3 rounded-lg bg-emerald-950/50 border border-emerald-700/60 text-emerald-300 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <span>AI Provider settings saved successfully.</span>
            </div>
          )}

          {/* Actions */}
          <div className="pt-2 border-t border-slate-800 flex items-center justify-between">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={isTesting || !model}
              className="px-3.5 py-2 text-xs font-semibold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-lg border border-slate-700 transition-colors flex items-center gap-1.5 disabled:opacity-50"
            >
              {isTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5 text-amber-400" />}
              <span>{isTesting ? 'Testing...' : 'Test Connection'}</span>
            </button>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-slate-200 rounded-lg transition-colors"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={isSaving || !model}
                className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors flex items-center gap-1.5 disabled:opacity-50 shadow-sm"
              >
                {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>{isSaving ? 'Saving...' : 'Save Settings'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
