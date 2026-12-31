
import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';

export const inputStyle = 'w-full rounded-md border border-slate-400/50 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm';
export const actionStyle = 'rounded-md border border-slate-400/50 px-3 py-1.5 text-sm hover:brightness-110 disabled:opacity-50';

export function StudioDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const tr = usePreferences().prefs.language === 'tr';
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog ref={dialog} aria-label={title}
      onCancel={event => { event.preventDefault(); onClose(); }}
      className="studio-glass-panel m-auto w-[min(56rem,94vw)] max-h-[88vh] overflow-y-auto rounded-xl border p-5 text-slate-900 dark:text-slate-100 backdrop:bg-slate-950/55">
      <header className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold">{title}</h2>
        <button type="button" aria-label={tr ? 'Kapat' : 'Close'} className={actionStyle} onClick={onClose}><X size={16} /></button>
      </header>
      {children}
    </dialog>
  );
}
