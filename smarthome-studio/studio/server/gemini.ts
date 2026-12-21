
export interface Part {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { id?: string; name?: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
}

export interface Content {
  role: string;
  parts: Part[];
}

export const Type = {
  STRING: 'STRING', NUMBER: 'NUMBER', INTEGER: 'INTEGER', BOOLEAN: 'BOOLEAN',
  OBJECT: 'OBJECT', ARRAY: 'ARRAY',
} as const;
export type Type = typeof Type[keyof typeof Type];
export const ThinkingLevel = { LOW: 'LOW' } as const;

export interface Schema {
  type: Type;
  description?: string;
  enum?: string[];
  items?: Schema;
  properties?: Record<string, Schema>;
  required?: string[];
}

export interface FunctionDeclaration {
  name: string;
  description: string;
  parameters?: Schema;
}

export interface GenerateContentConfig {
  systemInstruction: string;
  tools?: { functionDeclarations: FunctionDeclaration[] }[];
  thinkingConfig?: { thinkingLevel: typeof ThinkingLevel.LOW };
  abortSignal?: AbortSignal;
}

interface GenerateOptions {
  model: string;
  contents: string | Content[];
  config: GenerateContentConfig;
}

interface GeminiChunk {
  text?: string;
  candidates?: Array<{ content?: Content }>;
}

export class GeminiClient {
  constructor(private readonly key: string) {}

  async generateContent(options: GenerateOptions) {
    const response = await this.request('generateContent', options);
    return await response.json();
  }

  async generateContentStream(options: GenerateOptions) {
    const response = await this.request('streamGenerateContent?alt=sse', options);
    if (!response.body) throw new Error('Gemini streaming response has no body.');
    return parseStream(response.body);
  }

  private async request(method: string, { model, contents, config }: GenerateOptions) {
    const base = 'https://generativelanguage.googleapis.com/v1beta/models/';
    const body = {
      contents: typeof contents === 'string' ? [{ role: 'user', parts: [{ text: contents }] }] : contents,
      systemInstruction: { parts: [{ text: config.systemInstruction }] },
      tools: config.tools,
      generationConfig: config.thinkingConfig ? { thinkingConfig: config.thinkingConfig } : undefined,
    };
    const timeout = AbortSignal.timeout(60_000);
    const response = await fetch(base + encodeURIComponent(model) + ':' + method, {
      method: 'POST', headers: { 'x-goog-api-key': this.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: config.abortSignal ? AbortSignal.any([config.abortSignal, timeout]) : timeout,
    });
    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      console.error(`[gemini] request failed: HTTP ${response.status} ${response.statusText} — ${errorBody}`);
      throw new Error(`Gemini HTTP ${response.status}: ${errorBody || response.statusText}`);
    }
    return response;
  }
}

async function* parseStream(body: ReadableStream<Uint8Array>): AsyncGenerator<GeminiChunk> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let boundary: RegExpExecArray | null;
      while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
        const event = buffer.slice(0, boundary.index);
        buffer = buffer.slice(boundary.index + boundary[0].length);
        const data = event.split(/\r?\n/).filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart()).join('\n');
        if (!data || data === '[DONE]') continue;
        const chunk = JSON.parse(data) as GeminiChunk;
        const text = chunk.candidates?.[0]?.content?.parts
          .filter(part => !part.thought).map(part => part.text ?? '').join('');
        yield { ...chunk, text };
      }
      if (done) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
