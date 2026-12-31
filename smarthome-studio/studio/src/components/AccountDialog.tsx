
import { useEffect, useState, type FormEvent } from 'react';
import { errorMessage, type StudioAccount, type StudioApi } from '../api/client';
import { usePreferences } from '../context/PreferencesContext';
import type { UserSession } from '../types/studio';
import { actionStyle, inputStyle, StudioDialog } from './StudioDialog';

interface AccountProps {
  api: StudioApi;
  session: UserSession;
  onSession: (session: UserSession) => void;
  onClose: () => void;
  onSignOut: () => void;
}

export function AccountDialog({ api, session, onSession, onClose, onSignOut }: AccountProps) {
  const { prefs, t } = usePreferences();
  const tr = prefs.language === 'tr';
  const [accounts, setAccounts] = useState<StudioAccount[]>([]);
  const [status, setStatus] = useState<{ error: boolean; text: string }>();
  const [busy, setBusy] = useState(false);
  const admin = session.role === 'admin';
  useEffect(() => {
    if (!admin) return;
    let active = true;
    void api.users().then(users => { if (active) setAccounts(users); })
      .catch(error => { if (active) setStatus({ error: true, text: errorMessage(error) }); });
    return () => { active = false; };
  }, [admin, api]);

  async function submit(event: FormEvent<HTMLFormElement>, edit: (data: FormData) => Promise<string>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setStatus(undefined);
    try {
      const message = await edit(new FormData(form));
      form.reset();
      setStatus({ error: false, text: message });
    } catch (error) { setStatus({ error: true, text: errorMessage(error) }); }
    finally { setBusy(false); }
  }

  return (
    <StudioDialog title={tr ? 'Hesap yönetimi' : 'Account management'} onClose={onClose}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>{session.name} · {session.email} · {session.role}</span>
        <button type="button" className={actionStyle} onClick={onSignOut}>{t.toolbar.signOut}</button>
      </div>
      <form className="grid gap-2 sm:grid-cols-2" onSubmit={event => void submit(event, async data => {
        const updated = await api.changePassword(String(data.get('current')), String(data.get('password')));
        onSession(updated);
        return tr ? 'Parola değiştirildi.' : 'Password changed.';
      })}>
        <label className="text-xs">{tr ? 'Mevcut parola' : 'Current password'}
          <input className={inputStyle} name="current" type="password" autoComplete="current-password" required />
        </label>
        <label className="text-xs">{tr ? 'Yeni parola' : 'New password'}
          <input className={inputStyle} name="password" type="password" autoComplete="new-password" minLength={10} required />
        </label>
        <button className={actionStyle + ' sm:justify-self-start'} disabled={busy}>{tr ? 'Parolayı değiştir' : 'Change password'}</button>
      </form>
      {admin && (
        <section className="mt-5 border-t border-slate-400/40 pt-4">
          <h3 className="mb-2 font-medium">{tr ? 'Kullanıcılar' : 'Users'}</h3>
          <ul className="mb-3 max-h-40 overflow-y-auto text-sm">
            {accounts.map(account => <li key={account.id}>{account.name} · {account.email} · {account.role}</li>)}
          </ul>
          <form className="grid gap-2 sm:grid-cols-2" onSubmit={event => void submit(event, async data => {
            const account = await api.addUser(String(data.get('name')), String(data.get('email')), String(data.get('initial')), String(data.get('role')));
            setAccounts(previous => [...previous, account]);
            return tr ? 'Kullanıcı eklendi.' : 'User added.';
          })}>
            <label className="text-xs">{tr ? 'Ad' : 'Name'}<input className={inputStyle} name="name" required /></label>
            <label className="text-xs">{tr ? 'E-posta' : 'Email'}<input className={inputStyle} name="email" type="email" required /></label>
            <label className="text-xs">{tr ? 'İlk parola' : 'Initial password'}
              <input className={inputStyle} name="initial" type="password" autoComplete="new-password" minLength={10} required />
            </label>
            <label className="text-xs">{tr ? 'Rol' : 'Role'}
              <select className={inputStyle} name="role" defaultValue="engineer">
                <option value="engineer">{tr ? 'Geliştirici' : 'Engineer'}</option>
                <option value="viewer">{tr ? 'Görüntüleyici' : 'Viewer'}</option>
                <option value="admin">{tr ? 'Yönetici' : 'Administrator'}</option>
              </select>
            </label>
            <button className={actionStyle + ' sm:justify-self-start'} disabled={busy}>{tr ? 'Kullanıcı ekle' : 'Add user'}</button>
          </form>
        </section>
      )}
      {status && <p role={status.error ? 'alert' : 'status'} className="mt-3 text-sm">{status.text}</p>}
    </StudioDialog>
  );
}
