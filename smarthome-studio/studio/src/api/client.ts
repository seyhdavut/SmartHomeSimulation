
import type { BackendConnectionState, BenchmarkResult, BenchmarkScenario, UserSession } from '../types/studio';
import type { AlgorithmOption, EngineFrame, ExperimentDefinition, RunHistory, RunSummary } from '../domain/experiment';

const BASE_KEY = 'simstudio_backend_url_v2';
const SESSION_KEY = 'simstudio_session_v2';

export class StudioApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

export function getSavedBackendUrl(): string {
  try { return localStorage.getItem(BASE_KEY) || window.location.origin; }
  catch { return window.location.origin; }
}

export function normalizeBackendUrl(value: string) {
  const url = new URL(value.trim() || window.location.origin);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Enter an HTTP or HTTPS backend origin.');
  }
  if (url.pathname !== '/') throw new Error('Enter the backend origin without a path.');
  return url.origin;
}

export function saveBackendUrl(url: string) {
  try { localStorage.setItem(BASE_KEY, url); } catch { /* storage disabled */ }
}

export function getSavedSession(): UserSession | null {
  try {
    const session = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null') as UserSession | null;
    return session?.mode === 'backend' && /^[a-f0-9]{64}$/.test(session.token) ? session : null;
  } catch { return null; }
}

export function saveSession(session: UserSession | null) {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch { /* storage disabled */ }
}

export function vulkanUnavailableMessage(tr: boolean) {
  return tr
    ? 'Vulkan bu bilgisayarda henüz doğrulanmadı. Proje kökünde “node scripts/build-java.mjs --test --vulkan” testini çalıştırın; o zamana kadar Three.js kullanılabilir.'
    : 'Vulkan has not been verified on this computer yet. Run “node scripts/build-java.mjs --test --vulkan” in the project root; Three.js keeps working until then.';
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

class StudioClient {
  constructor(private readonly base: string, private readonly token?: string) {}

  async request(path: string, body?: unknown, timeout = 12_000): Promise<Response> {
    const headers = new Headers();
    if (this.token) headers.set('Authorization', 'Bearer ' + this.token);
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    let response: Response;
    try {
      response = await fetch(this.base + '/api' + path, {
        method: body === undefined ? 'GET' : 'POST', headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      throw new StudioApiError(0, 'Studio server did not respond. Check the backend connection.');
    }
    if (!response.ok) {
      const payload = await response.json().catch(() => ({})) as { message?: string };
      throw new StudioApiError(response.status, payload.message || ('Request failed (' + response.status + ').'));
    }
    return response;
  }

  async json<T>(path: string, body?: unknown, timeout?: number): Promise<T> {
    return (await this.request(path, body, timeout)).json() as Promise<T>;
  }
}

export async function checkBackendHealth(baseUrl: string): Promise<BackendConnectionState> {
  const disconnected: BackendConnectionState = {
    baseUrl, connected: false, lastCheckedAt: new Date().toISOString(),
    engineVersion: 'Java unavailable', vulkanDevice: 'Host Vulkan status unavailable', sqliteDbPath: 'Unavailable',
  };
  try {
    const response = await fetch(baseUrl + '/api/health', { signal: AbortSignal.timeout(2500) });
    const data = await response.json() as Partial<BackendConnectionState>;
    return { ...disconnected, ...data, baseUrl, connected: response.ok && data.connected === true };
  } catch {
    return disconnected;
  }
}

async function authenticate(base: string, action: string, body: object) {
  try {
    const session = await new StudioClient(base).json<UserSession>('/auth/' + action, body);
    return { ok: true as const, session };
  } catch (error) {
    return { ok: false as const, error: errorMessage(error) };
  }
}

export function signInWithFetch(baseUrl: string, email: string, password: string) {
  return authenticate(baseUrl, 'signin', { email, password });
}

export function signUpWithFetch(baseUrl: string, name: string, email: string, password: string) {
  return authenticate(baseUrl, 'signup', { name, email, password });
}

export interface RunProgress { run: RunSummary; frames: EngineFrame[] }
export interface StudioAccount { id: string; email: string; name: string; role: string }
export interface VulkanStatus { device: string; errors: number; warnings: number; loaderWarnings: number; engineVersion: string }
export type RenderMode = 'three_js' | 'vulkan';

export function studioApi(base: string, token: string) {
  const api = new StudioClient(base, token);
  const runPath = (id: string) => '/runs/' + encodeURIComponent(id);
  return {
    session: () => api.json<UserSession>('/auth/session'),
    logout: () => api.request('/auth/logout', {}),
    changePassword: (current: string, password: string) => api.json<UserSession>('/auth/password', { current, password }),
    users: () => api.json<StudioAccount[]>('/users'),
    addUser: (name: string, email: string, password: string, role: string) =>
      api.json<StudioAccount>('/users', { name, email, password, role }),
    algorithms: () => api.json<AlgorithmOption[]>('/algorithms'),
    workspace: () => api.json<{ definition: unknown }>('/workspace'),
    saveWorkspace: (definition: ExperimentDefinition) => api.json<{ saved: boolean }>('/workspace', definition),
    createRun: (definition: ExperimentDefinition) => api.json<RunHistory>('/runs', definition),
    step: (run: RunSummary, ticks = 1, seconds?: number) =>
      api.json<RunProgress>(runPath(run.id) + '/step', { fromSecond: run.currentSecond, ticks, seconds }, 30_000),
    patch: (run: RunSummary, definition: ExperimentDefinition) =>
      api.json<RunProgress>(runPath(run.id) + '/patch', { fromSecond: run.currentSecond, definition }, 30_000),
    runs: () => api.json<RunSummary[]>('/runs'),
    history: (id: string, after?: number) =>
      api.json<RunHistory>(runPath(id) + (after === undefined ? '' : '?after=' + after)),
    reproduce: (id: string) => api.json<RunHistory>(runPath(id) + '/reproduce', {}, 110_000),
    compare: (definition: ExperimentDefinition, scenario: BenchmarkScenario, algorithms: string[], kind: 'controller' | 'route') =>
      api.json<BenchmarkResult[]>('/benchmarks/run', { definition, scenarioId: scenario.id, algorithms, kind }, 420_000),
    vulkan: () => api.json<VulkanStatus | null>('/render/vulkan/status'),
    vulkanPreview: async (id: string, room: string) =>
      (await api.request(runPath(id) + '/vulkan-preview?room=' + encodeURIComponent(room), undefined, 25_000)).blob(),
    /** `mode` runs now; `selected` takes over after the application is restarted. */
    renderMode: () => api.json<{ mode: RenderMode; selected: RenderMode }>('/settings/render-mode'),
    setRenderMode: (mode: RenderMode) => api.json<{ mode: RenderMode; selected: RenderMode }>('/settings/render-mode', { mode }),
  };
}

export type StudioApi = ReturnType<typeof studioApi>;
