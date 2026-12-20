import React, { useState } from 'react';
import { X, RefreshCw } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { BackendConnectionState } from '../types/studio';
import { errorMessage } from '../api/client';

interface BackendSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  connection: BackendConnectionState;
  onSaveAndProbe: (url: string) => Promise<void>;
}

export const BackendSettingsModal: React.FC<BackendSettingsModalProps> = ({
  isOpen,
  onClose,
  connection,
  onSaveAndProbe,
}) => {
  const { prefs, t, themeSpec } = usePreferences();
  const [urlInput, setUrlInput] = useState(connection.baseUrl);
  const [probing, setProbing] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleProbe = async (e: React.FormEvent) => {
    e.preventDefault();
    setProbing(true);
    setError('');
    try { await onSaveAndProbe(urlInput); }
    catch (failure) { setError(errorMessage(failure)); }
    finally { setProbing(false); }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/22 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backend-modal-title"
    >
      <div className="studio-glass-panel border rounded-xl max-w-lg w-full p-6 space-y-5 shadow-2xl text-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between">
          <h2 id="backend-modal-title" className="text-base font-semibold">
            {t.backendModal.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.backendModal.close}
            className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          {prefs.language === 'tr' ? 'Java motoru, Vulkan testi ve SQLite bağlantı bilgileri.'
            : 'Connection details for the Java engine, the native Vulkan test and SQLite.'}
        </p>

        <form onSubmit={handleProbe} className="space-y-4">
          <div>
            <label
              htmlFor="backend-endpoint-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {t.backendModal.baseUrlLabel}
            </label>
            <input
              id="backend-endpoint-input"
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="http://localhost:8080"
              className="w-full px-3 py-2 bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </div>

          <div className="studio-glass-card border rounded-lg p-3.5 space-y-2 text-xs">
            <div className="flex justify-between gap-4">
              <span className="text-slate-600 dark:text-slate-400">{t.backendModal.connectionState}</span>
              <span
                className={
                  connection.connected
                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                    : 'text-amber-600 dark:text-amber-400 font-medium'
                }
              >
                {connection.connected ? t.backendModal.connectedState : (prefs.language === 'tr' ? 'Bağlantı yok' : 'Disconnected')}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-600 dark:text-slate-400">{t.backendModal.runtime}</span>
              <span className="font-mono text-right">{connection.engineVersion}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-600 dark:text-slate-400">{t.backendModal.renderer}</span>
              <span className="font-mono text-right">{connection.vulkanDevice}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-600 dark:text-slate-400">{t.backendModal.persistence}</span>
              <span className="font-mono text-right">{connection.sqliteDbPath}</span>
            </div>
          </div>
          {error && <p role="alert" className="text-xs text-rose-600 dark:text-rose-300">{error}</p>}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              {t.backendModal.close}
            </button>
            <button
              type="submit"
              disabled={probing}
              className={`flex items-center gap-2 px-4 py-2 text-xs font-semibold disabled:opacity-60 rounded-lg transition-colors ${themeSpec.primaryBtnClass}`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${probing ? 'animate-spin' : ''}`} />
              <span>{probing ? t.backendModal.probing : t.backendModal.saveBtn}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
