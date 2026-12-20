import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Minimize2,
  PanelRightOpen,
  Send,
  Square,
} from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { ChatMessage, PendingConfirmation } from '../assistant/types';
import {
  buildChatHistoryItems,
  clampHistoryIndex,
  IDLE_COLLAPSE_MS,
  shouldCollapseForInactivity,
} from '../assistant/quickBarState';

interface QuickChatDockProps {
  messages: ChatMessage[];
  aiEnabled: boolean;
  isStreaming: boolean;
  idleTimeoutMs?: number;
  onSendMessage: (text: string) => void;
  onCancelRequest: () => void;
  onOpenFullPanel: () => void;
  onApproveConfirmation: (messageId: string, ticket: PendingConfirmation) => void;
  onRejectConfirmation: (messageId: string, ticket: PendingConfirmation) => void;
}

export const QuickChatDock: React.FC<QuickChatDockProps> = ({
  messages,
  aiEnabled,
  isStreaming,
  idleTimeoutMs = IDLE_COLLAPSE_MS,
  onSendMessage,
  onCancelRequest,
  onOpenFullPanel,
  onApproveConfirmation,
  onRejectConfirmation,
}) => {
  const { t, themeSpec } = usePreferences();
  const [isExpanded, setIsExpanded] = useState(false);
  const [draft, setDraft] = useState('');
  const [historyIdx, setHistoryIdx] = useState(0);

  const lastTypingAtRef = useRef<number>(Date.now());
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const historyItems = useMemo(() => buildChatHistoryItems(messages), [messages]);

  const recordActivity = useCallback(() => {
    lastTypingAtRef.current = Date.now();
  }, []);

  const expandBar = useCallback(() => {
    recordActivity();
    setIsExpanded(true);
  }, [recordActivity]);

  // Keep slider pointing at newest message when new messages arrive
  useEffect(() => {
    if (historyItems.length > 0) {
      setHistoryIdx(historyItems.length - 1);
    } else {
      setHistoryIdx(0);
    }
  }, [historyItems.length]);

  // Focus text input smoothly when expanded
  useEffect(() => {
    if (isExpanded) {
      const id = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(id);
    }
  }, [isExpanded]);

  // Scroll highlighted old message into view when slider changes
  useEffect(() => {
    if (!isExpanded || historyItems.length === 0) return;
    const clamped = clampHistoryIndex(historyIdx, historyItems.length);
    const active = historyItems[clamped];
    if (active) {
      itemRefs.current[active.id]?.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth',
      });
    }
  }, [historyIdx, historyItems, isExpanded]);

  // Reset activity timer when streaming finishes so user gets full 1 minute after AI replies
  useEffect(() => {
    if (!isStreaming && isExpanded) {
      recordActivity();
    }
  }, [isStreaming, isExpanded, recordActivity]);

  // Transform back into mini icon after 1 minute (60,000 ms) without typing
  useEffect(() => {
    if (!isExpanded) return;
    const intervalId = window.setInterval(() => {
      if (
        shouldCollapseForInactivity({
          isExpanded,
          isStreaming,
          lastTypingAtMs: lastTypingAtRef.current,
          nowMs: Date.now(),
          idleTimeoutMs,
        })
      ) {
        setIsExpanded(false);
      }
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [isExpanded, isStreaming, idleTimeoutMs]);

  const clampedIdx = clampHistoryIndex(historyIdx, historyItems.length);
  const selectedMsg = messages[clampedIdx];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || !aiEnabled || isStreaming) return;
    recordActivity();
    setDraft('');
    onSendMessage(trimmed);
  };

  // No backdrop-filter so Three.js WebGL context stays sharp and tear-free
  const dockBg = themeSpec.isLight ? 'rgba(255, 255, 255, 0.97)' : 'rgba(7, 11, 19, 0.97)';
  const subSurfaceBg = themeSpec.isLight ? 'rgba(241, 245, 249, 0.97)' : 'rgba(5, 8, 17, 0.95)';

  return (
    <div
      className="pointer-events-none absolute bottom-4 right-5 z-30 flex justify-end max-w-[calc(100%-2.5rem)]"
      data-testid="quick-chat-dock"
      data-expanded={isExpanded ? 'true' : 'false'}
    >
      {!isExpanded ? (
        <button
          type="button"
          data-testid="quick-chat-mini-icon"
          aria-label={t.assistant.quickBar.miniLabel}
          title={t.assistant.quickBar.miniTitle}
          onClick={expandBar}
          onWheel={(e) => {
            e.stopPropagation();
            if (e.deltaY !== 0 || e.deltaX !== 0) {
              expandBar();
            }
          }}
          style={{ backgroundColor: dockBg }}
          className={`quick-icon-enter pointer-events-auto relative w-12 h-12 rounded-2xl border shadow-xl flex items-center justify-center transition-colors ${themeSpec.accentBorderClass} ${themeSpec.accentTextClass}`}
        >
          <Bot className="w-5 h-5" />
          {messages.length > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-fuchsia-500 text-white font-mono text-[10px] font-bold flex items-center justify-center">
              {messages.length}
            </span>
          )}
        </button>
      ) : (
        <div
          data-testid="quick-chat-bar"
          role="region"
          aria-label={t.assistant.quickBar.chatHistory}
          onWheel={(e) => {
            e.stopPropagation();
          }}
          style={{ backgroundColor: dockBg }}
          className={`quick-bar-enter origin-bottom-right pointer-events-auto w-[min(560px,calc(100vw-3rem))] max-w-full rounded-2xl border shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100 ${themeSpec.accentBorderClass}`}
        >
          {/* Old Chat History + Slider Bar */}
          <div className="px-3.5 pt-2.5 pb-2 border-b border-slate-300/70 dark:border-white/10 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <div className={`flex items-center gap-2 font-mono ${themeSpec.accentTextClass}`}>
                <Bot className="w-3.5 h-3.5" />
                <span>{t.assistant.quickBar.chatHistory}</span>
                <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                  {historyItems.length > 0
                    ? `${clampedIdx + 1} / ${historyItems.length}`
                    : '0 / 0'}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsExpanded(false);
                    onOpenFullPanel();
                  }}
                  aria-label={t.assistant.quickBar.openFull}
                  title={t.assistant.quickBar.openFull}
                  style={{ backgroundColor: subSurfaceBg }}
                  className="p-1 rounded border border-slate-300 dark:border-white/15 text-slate-600 dark:text-slate-300 hover:brightness-110 transition-colors"
                >
                  <PanelRightOpen className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsExpanded(false)}
                  aria-label={t.assistant.quickBar.minimize}
                  title={t.assistant.quickBar.minimize}
                  style={{ backgroundColor: subSurfaceBg }}
                  className="p-1 rounded border border-slate-300 dark:border-white/15 text-slate-600 dark:text-slate-300 hover:brightness-110 transition-colors"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {historyItems.length > 0 ? (
              <>
                {/* Scrollable Old Chat List */}
                <div
                  className="max-h-28 overflow-y-auto space-y-1.5 pr-1"
                  data-testid="quick-chat-history-list"
                >
                  {historyItems.map((item) => {
                    const isActive = item.index === clampedIdx;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        ref={(el) => {
                          itemRefs.current[item.id] = el;
                        }}
                        onClick={() => {
                          setHistoryIdx(item.index);
                          recordActivity();
                        }}
                        style={{ backgroundColor: isActive ? undefined : subSurfaceBg }}
                        className={`w-full text-left rounded-lg px-2.5 py-1.5 text-xs border transition-colors ${
                          isActive
                            ? themeSpec.chipActiveClass
                            : 'border-slate-300/70 dark:border-white/10 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] font-mono mb-0.5">
                          <span
                            className={
                              item.role === 'user'
                                ? `${themeSpec.accentTextClass} font-semibold`
                                : item.hasError
                                  ? 'text-rose-600 dark:text-rose-300 font-semibold'
                                  : 'text-fuchsia-600 dark:text-fuchsia-300 font-semibold'
                            }
                          >
                            {item.role === 'user'
                              ? t.assistant.quickBar.you
                              : t.assistant.quickBar.assistant}
                          </span>
                          <span className="text-slate-500 tabular-nums">
                            {new Date(item.timestamp).toLocaleTimeString()}
                          </span>
                        </div>
                        <div className="whitespace-pre-wrap break-words leading-snug">
                          {item.summaryText}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Inline confirmation controls if selected message awaits confirmation */}
                {selectedMsg?.pendingConfirmations &&
                  selectedMsg.pendingConfirmations.map((ticket) => (
                    <div
                      key={ticket.confirmationId}
                      className="rounded-lg border border-amber-500/45 bg-amber-500/15 px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="flex items-center gap-1.5 text-amber-800 dark:text-amber-200 min-w-0">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{ticket.title}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            recordActivity();
                            onApproveConfirmation(selectedMsg.id, ticket);
                          }}
                          className="px-2 py-1 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold"
                        >
                          {t.assistant.quickBar.confirm}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            recordActivity();
                            onRejectConfirmation(selectedMsg.id, ticket);
                          }}
                          className="px-2 py-1 rounded border border-slate-300 dark:border-white/15 bg-white dark:bg-[#050811] text-slate-700 dark:text-slate-300"
                        >
                          {t.assistant.quickBar.cancel}
                        </button>
                      </div>
                    </div>
                  ))}

                {/* Slider Bar to scrub old chat messages */}
                <div className="flex items-center gap-2.5 pt-0.5">
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                    {t.assistant.quickBar.oldChat}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, historyItems.length - 1)}
                    step={1}
                    value={clampedIdx}
                    onChange={(e) => {
                      setHistoryIdx(Number(e.target.value));
                      recordActivity();
                    }}
                    aria-label={t.assistant.quickBar.oldChat}
                    data-testid="chat-history-slider"
                    className="flex-1 accent-cyan-500 cursor-pointer h-1.5"
                  />
                  <span className={`text-[10px] font-mono tabular-nums shrink-0 ${themeSpec.accentTextClass}`}>
                    {clampedIdx + 1}/{historyItems.length}
                  </span>
                </div>
              </>
            ) : (
              <div className="text-[11px] text-slate-600 dark:text-slate-400 py-1">
                {t.assistant.quickBar.emptyHistory}
              </div>
            )}
          </div>

          {/* Long Horizontal Text Input Bar */}
          <form
            onSubmit={handleSubmit}
            style={{ backgroundColor: subSurfaceBg }}
            className="p-2.5 flex items-center gap-2"
          >
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                recordActivity();
              }}
              onKeyDown={() => recordActivity()}
              disabled={!aiEnabled}
              aria-label={t.assistant.quickBar.inputPlaceholder}
              data-testid="quick-chat-input"
              placeholder={
                aiEnabled
                  ? t.assistant.quickBar.inputPlaceholder
                  : t.assistant.quickBar.disabledPlaceholder
              }
              className="flex-1 min-w-0 rounded-xl border border-slate-300 dark:border-white/20 bg-white dark:bg-[#070B14] px-3.5 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none disabled:opacity-50"
            />

            {isStreaming ? (
              <button
                type="button"
                onClick={onCancelRequest}
                aria-label={t.assistant.stop}
                className="px-3 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-semibold text-xs flex items-center gap-1 transition-colors shrink-0"
              >
                <Square className="w-3.5 h-3.5" />
                <span>{t.assistant.stop}</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!aiEnabled || !draft.trim()}
                aria-label={t.assistant.send}
                className={`px-3.5 py-2 rounded-xl disabled:opacity-40 font-semibold text-xs flex items-center gap-1.5 transition-colors shrink-0 ${themeSpec.primaryBtnClass}`}
              >
                <Send className="w-3.5 h-3.5" />
                <span>{t.assistant.send}</span>
              </button>
            )}
          </form>
        </div>
      )}
    </div>
  );
};
