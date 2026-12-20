import React, { useState } from 'react';
import { Server, ArrowRight, Eye, EyeOff, Globe, Palette } from 'lucide-react';
import { signInWithFetch, signUpWithFetch } from '../api/client';
import { usePreferences } from '../context/PreferencesContext';
import { validateSignInInput, validateSignUpInput } from '../engine/validation';
import { UserSession } from '../types/studio';
import { errorMessage } from '../api/client';

interface AuthScreenProps {
  backendUrl: string;
  backendConnected: boolean;
  setupRequired: boolean;
  onChangeBackendUrl: (url: string) => Promise<void>;
  onAuthenticated: (session: UserSession) => void;
  onOpenSettings: (tab?: 'appearance' | 'language') => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  backendUrl,
  backendConnected,
  setupRequired,
  onChangeBackendUrl,
  onAuthenticated,
  onOpenSettings,
}) => {
  const { prefs, t, themeSpec } = usePreferences();
  const [showSignup, setShowSignup] = useState(false);
  const mode = setupRequired && showSignup ? 'signup' : 'signin';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showEndpoint, setShowEndpoint] = useState(false);
  const [endpoint, setEndpoint] = useState(backendUrl);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);

    if (mode === 'signin') {
      const check = validateSignInInput(email, password, prefs.language, true);
      if (!check.valid) {
        setFieldErrors(check.errors);
        return;
      }
      setFieldErrors({});
      setSubmitting(true);
      const res = await signInWithFetch(backendUrl, email, password);
      setSubmitting(false);
      if (res.ok) {
        onAuthenticated(res.session);
      } else {
        setServerError(res.error);
      }
    } else {
      const check = validateSignUpInput(name, email, password, confirmPassword, prefs.language);
      if (!check.valid) {
        setFieldErrors(check.errors);
        return;
      }
      setFieldErrors({});
      setSubmitting(true);
      const res = await signUpWithFetch(backendUrl, name, email, password);
      setSubmitting(false);
      if (res.ok) {
        onAuthenticated(res.session);
      } else {
        setServerError(res.error);
      }
    }
  };

  return (
    <div className="relative z-10 min-h-screen text-slate-900 dark:text-slate-100 flex flex-col justify-center px-6 py-10">
      {/* Top quick Settings / Language bar */}
      <div className="max-w-5xl w-full mx-auto flex justify-end gap-2 mb-5">
        <button
          type="button"
          data-testid="auth-open-themes-btn"
          onClick={() => onOpenSettings('appearance')}
          className="studio-glass-panel border px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 hover:brightness-110 transition-all"
        >
          <Palette className={`w-3.5 h-3.5 ${themeSpec.accentTextClass}`} />
          <span>{t.settings.themes[prefs.theme].name}</span>
        </button>
        <button
          type="button"
          data-testid="auth-open-lang-btn"
          onClick={() => onOpenSettings('language')}
          className="studio-glass-panel border px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 hover:brightness-110 transition-all"
        >
          <Globe className={`w-3.5 h-3.5 ${themeSpec.accentTextClass}`} />
          <span>{t.meta.languageName}</span>
        </button>
      </div>

      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        {/* Left architectural overview */}
        <div className="lg:col-span-6 space-y-6 p-7 rounded-2xl studio-glass-panel border shadow-xl">
          <p className={`text-xs font-mono uppercase tracking-widest ${themeSpec.accentTextClass}`}>
            {t.auth.kicker}
          </p>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-balance">
            {t.auth.title}
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-lg">
            {t.auth.subtitle}
          </p>

          <div className="pt-4 border-t border-slate-300/70 dark:border-white/10 space-y-4">
            <div className="grid grid-cols-2 gap-6">
              <div>
                <h2 className="text-sm font-semibold">{t.auth.features.floorPlanTitle}</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  {t.auth.features.floorPlanDesc}
                </p>
              </div>
              <div>
                <h2 className="text-sm font-semibold">{t.auth.features.sdkTitle}</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  {t.auth.features.sdkDesc}
                </p>
              </div>
              <div>
                <h2 className="text-sm font-semibold">{prefs.language === 'tr' ? 'Isı ve hava akışı' : 'Thermal and airflow simulation'}</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  {prefs.language === 'tr' ? 'Java oda dengesi ve analitik hava akışı, Studio’nun 3B görünümünü besler.'
                    : 'Java room balances and analytical airflow drive the Studio 3D view.'}
                </p>
              </div>
              <div>
                <h2 className="text-sm font-semibold">{t.auth.features.benchTitle}</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  {t.auth.features.benchDesc}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right authentication panel */}
        <div className="lg:col-span-6">
          <div className="studio-glass-panel border rounded-2xl p-6 sm:p-8 max-w-md w-full mx-auto shadow-xl">
            <h2 className="mb-5 text-base font-semibold">
              {mode === 'signup'
                ? (prefs.language === 'tr' ? 'İlk yönetici hesabını oluştur' : 'Create the first administrator')
                : t.auth.signInTab}
            </h2>
            {setupRequired && (
              <button type="button" className="mb-4 rounded border px-3 py-1.5 text-xs"
                onClick={() => { setShowSignup(!showSignup); setFieldErrors({}); setServerError(null); }}>
                {mode === 'signin' ? t.auth.createAccountTab : t.auth.signInTab}
              </button>
            )}

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {mode === 'signup' && (
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {t.auth.devNameLabel}
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t.auth.devNamePlaceholder}
                    className="w-full px-3 py-2 bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded-lg text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                  />
                  {fieldErrors.name && (
                    <p className="mt-1 text-xs text-rose-500 dark:text-rose-400" role="alert">
                      {fieldErrors.name}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {mode === 'signin'
                    ? (prefs.language === 'tr' ? 'Kullanıcı adı veya e-posta' : 'Username or email')
                    : t.auth.emailLabel}
                </label>
                <input
                  id="auth-email"
                  type={mode === 'signin' ? 'text' : 'email'}
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={mode === 'signin' ? undefined : t.auth.emailPlaceholder}
                  className="w-full px-3 py-2 bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded-lg text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                />
                {fieldErrors.email && (
                  <p className="mt-1 text-xs text-rose-500 dark:text-rose-400" role="alert">
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.auth.passwordLabel}
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t.auth.passwordPlaceholder}
                    className="w-full px-3 py-2 pr-10 bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded-lg text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 p-1"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p className="mt-1 text-xs text-rose-500 dark:text-rose-400" role="alert">
                    {fieldErrors.password}
                  </p>
                )}
              </div>

              {mode === 'signup' && (
                <div>
                  <label htmlFor="auth-confirm" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {t.auth.confirmPasswordLabel}
                  </label>
                  <input
                    id="auth-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder={t.auth.confirmPasswordPlaceholder}
                    className="w-full px-3 py-2 bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded-lg text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                  />
                  {fieldErrors.confirmPassword && (
                    <p className="mt-1 text-xs text-rose-500 dark:text-rose-400" role="alert">
                      {fieldErrors.confirmPassword}
                    </p>
                  )}
                </div>
              )}

              {serverError && (
                <div className="p-3 bg-rose-500/15 border border-rose-500/40 rounded-lg text-xs text-rose-700 dark:text-rose-300" role="alert">
                  {serverError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className={`w-full py-2.5 px-4 disabled:opacity-60 text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 ${themeSpec.primaryBtnClass}`}
              >
                <span>
                  {submitting
                    ? t.auth.authenticating
                    : mode === 'signin'
                      ? t.auth.signInBtn
                      : t.auth.createAccountBtn}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="mt-5 pt-5 border-t border-slate-300/70 dark:border-white/10 space-y-3">
              <div>
                <button
                  type="button"
                  onClick={() => setShowEndpoint((prev) => !prev)}
                  className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
                >
                  <Server className="w-3.5 h-3.5" />
                  <span>{showEndpoint ? t.auth.hideBackendUrl : t.auth.showBackendUrl}</span>
                </button>
                {showEndpoint && (
                  <div className="mt-2">
                    <label htmlFor="auth-backend-url" className="sr-only">
                      {t.auth.showBackendUrl}
                    </label>
                    <input
                      id="auth-backend-url"
                      type="url"
                      value={endpoint}
                      onChange={(e) => setEndpoint(e.target.value)}
                      placeholder="http://127.0.0.1:3000"
                      className="w-full px-3 py-1.5 bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded-md text-xs font-mono text-slate-900 dark:text-slate-200 focus:outline-none focus:border-sky-500"
                    />
                    <button type="button" className="mt-2 rounded border px-2 py-1 text-xs"
                      onClick={() => {
                        setServerError(null);
                        void onChangeBackendUrl(endpoint).catch(error => setServerError(errorMessage(error)));
                      }}>
                      {t.backendModal.saveBtn}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
