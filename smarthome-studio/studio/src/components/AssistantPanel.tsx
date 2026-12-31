import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  History,
  Play,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  X,
  XCircle,
} from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import {
  AuditLogEntry,
  ChatMessage,
  ExecutedActionRecord,
  PendingConfirmation,
  RiskLevel,
} from '../assistant/types';
import { AssistantStatusResponse } from '../api/assistantClient';
import { JavaPlugin } from '../types/studio';

interface AssistantPanelProps {
  isOpen: boolean;
  onClose: () => void;
  aiEnabled: boolean;
  serverStatus: AssistantStatusResponse | null;
  messages: ChatMessage[];
  auditEntries: AuditLogEntry[];
  isStreaming: boolean;
  canRollback: boolean;
  onSendMessage: (text: string) => void;
  onCancelRequest: () => void;
  onResetChat: () => void;
  onClearAuditLog: () => void;
  onApproveConfirmation: (messageId: string, ticket: PendingConfirmation) => void;
  onRejectConfirmation: (messageId: string, ticket: PendingConfirmation) => void;
  onUndoLastAction: () => void;
}

function ActionStatusBadge({ status }: { status: ExecutedActionRecord['status'] }) {
  switch (status) {
    case 'executed':
      return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400 shrink-0" />;
    case 'rolled_back':
      return <Undo2 className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400 shrink-0" />;
    case 'awaiting_confirmation':
      return <AlertTriangle className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400 shrink-0" />;
    case 'cancelled':
      return <XCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
    case 'blocked':
    case 'failed':
    default:
      return <ShieldAlert className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400 shrink-0" />;
  }
}

export const AssistantPanel: React.FC<AssistantPanelProps> = ({
  isOpen,
  onClose,
  aiEnabled,
  serverStatus,
  messages,
  auditEntries,
  isStreaming,
  canRollback,
  onSendMessage,
  onCancelRequest,
  onResetChat,
  onClearAuditLog,
  onApproveConfirmation,
  onRejectConfirmation,
  onUndoLastAction,
}) => {
  const { t, themeSpec } = usePreferences();
  const [activeTab, setActiveTab] = useState<'chat' | 'audit'>('chat');
  const [input, setInput] = useState('');
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen && activeTab === 'chat') {
      feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, activeTab]);

  if (!isOpen) return null;

  const keyConfigured = serverStatus?.configured ?? false;

  const riskBadge = (level: RiskLevel): { label: string; cls: string } => {
    switch (level) {
      case RiskLevel.READ_ONLY:
        return {
          label: t.assistant.riskBadges.l0,
          cls: 'border-cyan-500/35 bg-cyan-500/12 text-cyan-700 dark:text-cyan-300',
        };
      case RiskLevel.STANDARD_CONTROL:
        return {
          label: t.assistant.riskBadges.l1,
          cls: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
        };
      case RiskLevel.CRITICAL:
        return {
          label: t.assistant.riskBadges.l2,
          cls: 'border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300',
        };
      case RiskLevel.PROHIBITED:
      default:
        return {
          label: t.assistant.riskBadges.l3,
          cls: 'border-rose-500/45 bg-rose-500/15 text-rose-700 dark:text-rose-300',
        };
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || !aiEnabled || isStreaming) return;
    setInput('');
    onSendMessage(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const trimmed = input.trim();
      if (!trimmed || !aiEnabled || isStreaming) return;
      setInput('');
      onSendMessage(trimmed);
    }
  };

  return (
    <aside
      aria-label={t.assistant.title}
      data-testid="assistant-panel"
      className="studio-glass-panel w-full sm:w-[395px] xl:w-[420px] shrink-0 border-s flex flex-col min-h-0 shadow-2xl text-slate-900 dark:text-slate-100"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-300/70 dark:border-white/10 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${themeSpec.accentSoftBgClass} ${themeSpec.accentBorderClass}`}>
            <Bot className={`w-4 h-4 ${themeSpec.accentTextClass}`} />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-semibold truncate">
              {t.assistant.title}
            </h2>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
              {!aiEnabled
                ? t.assistant.statusDisabled
                : keyConfigured
                  ? t.assistant.statusConnected
                  : t.assistant.statusStandby}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">

          <button
            type="button"
            onClick={onResetChat}
            aria-label={t.assistant.clearLog}
            className="studio-glass-card p-1.5 rounded-md border text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.settings.close}
            className="studio-glass-card p-1.5 rounded-md border text-slate-500 dark:text-slate-400 hover:text-rose-500 dark:hover:text-fuchsia-200 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {canRollback && (
        <div className="px-4 py-1.5 border-b border-slate-300/70 dark:border-white/10 flex justify-end text-xs shrink-0">
          <button type="button" onClick={onUndoLastAction}
            className={`flex items-center gap-1 px-2 py-0.5 rounded border ${themeSpec.chipActiveClass}`}>
            <Undo2 className="w-3 h-3" />
            <span>{t.assistant.undo}</span>
          </button>
        </div>
      )}

      {/* Panel Tabs */}
      <div
        role="tablist"
        aria-label={t.assistant.title}
        className="px-4 pt-2 border-b border-slate-300/70 dark:border-white/10 flex items-center gap-4 text-xs shrink-0"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'chat'}
          onClick={() => setActiveTab('chat')}
          className={`pb-2 border-b-2 font-medium transition-colors flex items-center gap-1.5 ${
            activeTab === 'chat'
              ? `border-current ${themeSpec.accentTextClass}`
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{t.assistant.tabs.chat}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'audit'}
          onClick={() => setActiveTab('audit')}
          className={`pb-2 border-b-2 font-medium transition-colors flex items-center gap-1.5 ${
            activeTab === 'audit'
              ? 'border-fuchsia-500 text-fuchsia-600 dark:text-fuchsia-200'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>
            {t.assistant.tabs.audit} ({auditEntries.length})
          </span>
        </button>
      </div>

      {activeTab === 'chat' ? (
        <>
          {/* Conversation Feed */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0">
            {!aiEnabled && (
              <div className="studio-glass-card p-3 rounded-lg border text-xs text-slate-700 dark:text-slate-300">
                {t.assistant.disabledNotice}
              </div>
            )}

            {messages.length === 0 && (
              <div className="space-y-3">
                <div className="studio-glass-card p-3 rounded-xl border text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {t.assistant.welcomeIntro}
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {t.assistant.suggestedHeading}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {t.assistant.suggestedCommands.map((cmd) => (
                      <button
                        key={cmd}
                        type="button"
                        disabled={!aiEnabled || isStreaming}
                        onClick={() => onSendMessage(cmd)}
                        className="studio-glass-card text-left px-3 py-2 rounded-lg border hover:brightness-110 disabled:opacity-50 text-xs transition-all flex items-center justify-between gap-2"
                      >
                        <span>{cmd}</span>
                        <Play className={`w-3 h-3 shrink-0 ${themeSpec.accentTextClass}`} />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col gap-2 ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[94%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed border ${
                    msg.role === 'user'
                      ? `${themeSpec.accentSoftBgClass} ${themeSpec.accentBorderClass}`
                      : 'studio-glass-card'
                  }`}
                >
                  {msg.error ? (
                    <div className="flex items-start gap-2 text-rose-600 dark:text-rose-300" role="alert">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      <span className="whitespace-pre-wrap">{msg.error}</span>
                    </div>
                  ) : (
                    <div className="whitespace-pre-wrap">
                      {msg.content || (msg.streaming ? t.assistant.analyzing : '')}
                      {msg.streaming && (
                        <span className="inline-block w-1.5 h-3.5 ml-1 bg-current align-middle animate-pulse" />
                      )}
                    </div>
                  )}
                </div>

                {/* Executed Action Preview / Result Cards */}
                {msg.actions && msg.actions.length > 0 && (
                  <div className="w-full space-y-1.5">
                    {msg.actions.map((act) => {
                      const badge = riskBadge(act.riskLevel);
                      return (
                        <div
                          key={act.actionId}
                          className="studio-glass-card rounded-lg border px-3 py-2 text-[11px] space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 font-medium min-w-0">
                              <ActionStatusBadge status={act.status} />
                              <span className="truncate">{act.title}</span>
                            </div>
                            <span className={`px-1.5 py-0.5 rounded border text-[11px] font-mono shrink-0 ${badge.cls}`}>
                              {badge.label}
                            </span>
                          </div>

                          <div className="text-slate-700 dark:text-slate-300">{act.message}</div>

                          {act.warnings && act.warnings.length > 0 && (
                            <div className="text-amber-600 dark:text-amber-300 text-[11px]">
                              {act.warnings.join(' ')}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Level 2 Critical Action Confirmation Card */}
                {msg.pendingConfirmations &&
                  msg.pendingConfirmations.map((ticket) => (
                    <div
                      key={ticket.confirmationId}
                      className="w-full rounded-xl border border-amber-500/45 bg-amber-500/12 p-3 space-y-2 text-xs"
                      role="region"
                      aria-label={`${t.assistant.confirmRequired}: ${ticket.title}`}
                    >
                      <div className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-200">
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0" />
                        <span>
                          {t.assistant.confirmRequired}: {ticket.title}
                        </span>
                      </div>
                      <p className="text-[11px] text-amber-900 dark:text-amber-100/90 leading-relaxed">
                        {ticket.expectedImpact}
                      </p>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => onApproveConfirmation(msg.id, ticket)}
                          className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-[11px] transition-colors"
                        >
                          {t.assistant.confirmExecute}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRejectConfirmation(msg.id, ticket)}
                          className="studio-glass-card px-3 py-1.5 rounded-lg border text-[11px] transition-colors"
                        >
                          {t.assistant.cancel}
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            ))}
            <div ref={feedEndRef} />
          </div>

          {/* Quick Suggestions Row when messages exist */}
          {messages.length > 0 && (
            <div className="px-4 py-1.5 border-t border-slate-300/70 dark:border-white/10 flex items-center gap-1.5 overflow-x-auto shrink-0">
              {t.assistant.suggestedCommands.slice(0, 3).map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  disabled={!aiEnabled || isStreaming}
                  onClick={() => onSendMessage(cmd)}
                  className="studio-glass-card px-2 py-1 rounded border text-[11px] whitespace-nowrap shrink-0 disabled:opacity-40 hover:brightness-110"
                >
                  {cmd}
                </button>
              ))}
            </div>
          )}

          {/* Composer */}
          <form onSubmit={handleSubmit} className="studio-glass-card p-3 border-t shrink-0">
            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={!aiEnabled}
                aria-label={t.assistant.composerPlaceholderEnabled}
                placeholder={
                  aiEnabled
                    ? t.assistant.composerPlaceholderEnabled
                    : t.assistant.composerPlaceholderDisabled
                }
                className="flex-1 resize-none rounded-lg border border-slate-300 dark:border-white/20 bg-white dark:bg-[#070B14] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none disabled:opacity-50"
              />
              {isStreaming ? (
                <button
                  type="button"
                  onClick={onCancelRequest}
                  aria-label={t.assistant.stop}
                  className="px-3 py-2.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-semibold text-xs flex items-center gap-1 transition-colors shrink-0"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>{t.assistant.stop}</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!aiEnabled || !input.trim()}
                  aria-label={t.assistant.send}
                  className={`px-3 py-2.5 rounded-lg disabled:opacity-40 font-semibold text-xs flex items-center gap-1 transition-colors shrink-0 ${themeSpec.primaryBtnClass}`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{t.assistant.send}</span>
                </button>
              )}
            </div>
          </form>
        </>
      ) : (
        /* Audit Log Tab */
        <div className="flex-1 flex flex-col min-h-0">
          <div className="px-4 py-2 border-b border-slate-300/70 dark:border-white/10 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
            <span>{t.assistant.auditSubtitle}</span>
            {auditEntries.length > 0 && (
              <button
                type="button"
                onClick={onClearAuditLog}
                className="text-fuchsia-600 dark:text-fuchsia-300 hover:underline font-medium"
              >
                {t.assistant.clearLog}
              </button>
            )}
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {auditEntries.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                {t.assistant.auditEmpty}
              </div>
            ) : (
              auditEntries.map((entry) => (
                <div
                  key={entry.actionId}
                  className="studio-glass-card rounded-lg border p-2.5 text-[11px] space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-mono font-semibold truncate ${themeSpec.accentTextClass}`}>
                      {entry.functionName}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono text-[11px] ${
                        entry.executionResult === 'success' || entry.executionResult === 'rolled_back'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : entry.executionResult === 'pending'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {entry.executionResult}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    <span>
                      perm={entry.permissionResult} · conf={entry.confirmationStatus}
                    </span>
                    <span>{new Date(entry.timestamp).toLocaleTimeString()}</span>
                  </div>
                  {Object.keys(entry.validatedParams).length > 0 && (
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 break-all">
                      {JSON.stringify(entry.validatedParams)}
                    </div>
                  )}
                  {entry.error && <div className="text-rose-600 dark:text-rose-300 text-[11px]">{entry.error}</div>}
                  {entry.rollbackInfo && (
                    <div className="text-sky-600 dark:text-sky-300 text-[11px]">{entry.rollbackInfo}</div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
