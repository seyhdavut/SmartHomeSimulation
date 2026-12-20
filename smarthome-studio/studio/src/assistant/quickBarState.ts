import { ChatMessage } from './types';

export const IDLE_COLLAPSE_MS = 60_000;

export function shouldCollapseForInactivity(params: {
  isExpanded: boolean;
  isStreaming: boolean;
  lastTypingAtMs: number;
  nowMs: number;
  idleTimeoutMs?: number;
}): boolean {
  if (!params.isExpanded || params.isStreaming) {
    return false;
  }
  const threshold = params.idleTimeoutMs ?? IDLE_COLLAPSE_MS;
  return params.nowMs - params.lastTypingAtMs >= threshold;
}

export function clampHistoryIndex(index: number, totalMessages: number): number {
  if (totalMessages <= 0) return 0;
  if (!Number.isFinite(index)) return totalMessages - 1;
  return Math.max(0, Math.min(totalMessages - 1, Math.round(index)));
}

export interface ChatHistoryPreviewItem {
  id: string;
  index: number;
  role: ChatMessage['role'];
  summaryText: string;
  timestamp: string;
  hasError: boolean;
  actionCount: number;
  streaming: boolean;
}

export function buildChatHistoryItems(messages: ChatMessage[]): ChatHistoryPreviewItem[] {
  return messages.map((msg, idx) => {
    let summaryText = msg.content.trim();
    if (msg.error) {
      summaryText = msg.error;
    } else if (!summaryText && msg.actions && msg.actions.length > 0) {
      summaryText = msg.actions.map((a) => a.message).join(' · ');
    } else if (!summaryText && msg.streaming) {
      summaryText = 'Thinking…';
    }
    return {
      id: msg.id,
      index: idx,
      role: msg.role,
      summaryText,
      timestamp: msg.timestamp,
      hasError: Boolean(msg.error),
      actionCount: msg.actions?.length ?? 0,
      streaming: Boolean(msg.streaming),
    };
  });
}
