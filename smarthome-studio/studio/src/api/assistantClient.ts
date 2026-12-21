import {
  ExecutedActionRecord,
  PendingConfirmation,
  SystemContextSnapshot,
} from '../assistant/types';
import { SystemControlExecutor } from '../assistant/executor';
import { LanguageCode } from '../i18n/types';
import { getSavedSession } from './client';

export interface AssistantStatusResponse {
  configured: boolean;
  defaultModel: string;
  allowedModels: string[];
}

export interface GeminiPartPayload {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: {
    id?: string;
    name: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    id?: string;
    name: string;
    response: Record<string, unknown>;
  };
}

export interface GeminiContentPayload {
  role: 'user' | 'model';
  parts: GeminiPartPayload[];
}

export async function fetchAssistantStatus(): Promise<AssistantStatusResponse> {
  const res = await fetch('/api/assistant/status', { method: 'GET' });
  if (!res.ok) {
    throw new Error(`Assistant status check failed (${res.status}).`);
  }
  return (await res.json()) as AssistantStatusResponse;
}

export interface AssistantConnectionTestResponse {
  ok: boolean;
  model: string;
  latencyMs: number;
}

export async function testAssistantConnection(
  model: string,
  language: LanguageCode = 'en'
): Promise<AssistantConnectionTestResponse> {
  const res = await fetch('/api/assistant/test', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (getSavedSession()?.token ?? ''),
    },
    body: JSON.stringify({ model, language }),
  });
  const payload = (await res.json().catch(() => ({}))) as Partial<AssistantConnectionTestResponse> & {
    error?: string;
    message?: string;
  };
  if (!res.ok || !payload.ok) {
    throw new Error(payload.error || payload.message || `Connection test failed (HTTP ${res.status}).`);
  }
  return {
    ok: true,
    model: payload.model || model,
    latencyMs: typeof payload.latencyMs === 'number' ? payload.latencyMs : 0,
  };
}

interface StreamTurnResult {
  text: string;
  functionCalls: Array<{ id?: string; name: string; args: Record<string, unknown> }>;
  modelContent: GeminiContentPayload;
}

async function streamGeminiTurn(params: {
  model: string;
  language: LanguageCode;
  contents: GeminiContentPayload[];
  systemContext: SystemContextSnapshot;
  signal: AbortSignal;
  onTextDelta: (delta: string) => void;
}): Promise<StreamTurnResult> {
  const res = await fetch('/api/assistant/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (getSavedSession()?.token ?? ''),
    },
    signal: params.signal,
    body: JSON.stringify({
      model: params.model,
      language: params.language,
      contents: params.contents,
      systemContext: params.systemContext,
    }),
  });

  if (!res.ok) {
    const errJson = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    throw new Error(errJson.error || errJson.message || `Assistant API failed with HTTP ${res.status}.`);
  }

  if (!res.body) {
    throw new Error('Assistant API returned an empty stream.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let donePayload: StreamTurnResult | null = null;

  const processEventBlock = (block: string) => {
    const lines = block.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n');
    const parsed = JSON.parse(rawData) as Record<string, unknown>;

    if (eventName === 'text' && typeof parsed.delta === 'string') {
      params.onTextDelta(parsed.delta);
    } else if (eventName === 'error') {
      throw new Error(
        typeof parsed.message === 'string' ? parsed.message : 'Gemini streaming error.'
      );
    } else if (eventName === 'done') {
      donePayload = {
        text: typeof parsed.text === 'string' ? parsed.text : '',
        functionCalls: Array.isArray(parsed.functionCalls)
          ? (parsed.functionCalls as StreamTurnResult['functionCalls'])
          : [],
        modelContent: parsed.modelContent as GeminiContentPayload,
      };
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sepIdx = buffer.indexOf('\n\n');
    while (sepIdx !== -1) {
      const block = buffer.slice(0, sepIdx).trim();
      buffer = buffer.slice(sepIdx + 2);
      if (block) {
        processEventBlock(block);
      }
      sepIdx = buffer.indexOf('\n\n');
    }
  }

  if (buffer.trim()) {
    processEventBlock(buffer.trim());
  }

  if (!donePayload) {
    throw new Error('Assistant stream terminated before completion.');
  }

  return donePayload;
}

export interface AssistantTurnOutcome {
  text: string;
  actions: ExecutedActionRecord[];
  pendingConfirmations: PendingConfirmation[];
  updatedHistory: GeminiContentPayload[];
}

export async function runAssistantTurn(params: {
  userMessage: string;
  model: string;
  language?: LanguageCode;
  history: GeminiContentPayload[];
  buildContext: () => SystemContextSnapshot;
  executor: SystemControlExecutor;
  signal: AbortSignal;
  onStreamText: (accumulatedText: string) => void;
  onActionsUpdated: (actions: ExecutedActionRecord[]) => void;
}): Promise<AssistantTurnOutcome> {
  const workingHistory: GeminiContentPayload[] = [
    ...params.history.slice(-18),
    { role: 'user', parts: [{ text: params.userMessage }] },
  ];

  const allActions: ExecutedActionRecord[] = [];
  const allConfirmations: PendingConfirmation[] = [];
  let combinedText = '';

  const maxHops = 4;
  for (let hop = 0; hop < maxHops; hop++) {
    let hopText = '';
    const turnResult = await streamGeminiTurn({
      model: params.model,
      language: params.language ?? 'en',
      contents: workingHistory,
      systemContext: params.buildContext(),
      signal: params.signal,
      onTextDelta: (delta) => {
        hopText += delta;
        const preview = combinedText
          ? `${combinedText}\n\n${hopText}`
          : hopText;
        params.onStreamText(preview);
      },
    });

    if (turnResult.text) {
      combinedText = combinedText ? `${combinedText}\n\n${turnResult.text}` : turnResult.text;
      params.onStreamText(combinedText);
    }

    workingHistory.push(turnResult.modelContent);

    if (!turnResult.functionCalls || turnResult.functionCalls.length === 0) {
      break;
    }

    const batch = await params.executor.executeBatch(turnResult.functionCalls);
    allActions.push(...batch.executedRecords);
    allConfirmations.push(...batch.pendingConfirmations);
    params.onActionsUpdated([...allActions]);

    const responseParts: GeminiPartPayload[] = batch.toolOutputsForModel.map((out) => ({
      functionResponse: {
        ...(out.callId ? { id: out.callId } : {}),
        name: out.name,
        response: out.response,
      },
    }));

    workingHistory.push({
      role: 'user',
      parts: responseParts,
    });

    // If waiting for Level 2 confirmation, let Gemini summarize or return cleanly after 1 follow-up
    if (batch.pendingConfirmations.length > 0 && hop === maxHops - 1) {
      break;
    }
  }

  if (!combinedText && allActions.length > 0) {
    combinedText = allActions.map((a) => a.message).join(' ');
  }

  return {
    text: combinedText,
    actions: allActions,
    pendingConfirmations: allConfirmations,
    updatedHistory: workingHistory,
  };
}
