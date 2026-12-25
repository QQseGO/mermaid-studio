import type { CopyPngPayload, MermaidStudioBridge, SaveExportPayload } from './vite-env';
import { installMacWebpHelper } from './webpEncoder';

interface WebKitReplyHandler {
  postMessage: (msg: { method: string; payload?: unknown }) => Promise<unknown>;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { method: 'GET' });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

function getWebKitHandler(): WebKitReplyHandler | undefined {
  const win = window as unknown as {
    webkit?: {
      messageHandlers?: {
        mermaidStudio?: WebKitReplyHandler;
      };
    };
  };
  return win.webkit?.messageHandlers?.mermaidStudio;
}

export function installNativeBridge(): void {
  if (window.mermaidStudio) return;

  const webkitHandler = getWebKitHandler();
  if (webkitHandler) {
    installMacWebpHelper();
    const invoke = <T>(method: string, payload?: unknown): Promise<T> =>
      webkitHandler.postMessage({ method, payload }) as Promise<T>;

    window.mermaidStudio = {
      loadState: () => invoke<Record<string, unknown> | null>('loadState'),
      saveState: (state: unknown) =>
        invoke<boolean | { ok?: boolean }>('saveState', state).then((r) =>
          typeof r === 'boolean' ? r : Boolean(r?.ok)
        ),
      getSystemFonts: () => invoke<string[]>('getSystemFonts'),
      saveExport: (payload: SaveExportPayload) => invoke('saveExport', payload),
      copyPng: (payload: CopyPngPayload) => invoke('copyPng', payload),
      openTextFile: (filters) => invoke('openTextFile', { filters }),
      saveTextFile: (payload) => invoke('saveTextFile', payload),
      showInFolder: (filePath: string) =>
        invoke<void>('showInFolder', { filePath }).then(() => undefined),
    };
    return;
  }

  const bridge: MermaidStudioBridge = {
    loadState: () => getJson<Record<string, unknown> | null>('/api/state'),
    saveState: (state: unknown) =>
      postJson<{ ok: boolean }>('/api/state', state).then((r) => Boolean(r.ok)),
    getSystemFonts: () => getJson<string[]>('/api/fonts'),
    saveExport: (payload: SaveExportPayload) =>
      postJson('/api/export/save', payload),
    copyPng: (payload: CopyPngPayload) =>
      postJson('/api/export/copy-png', payload),
    openTextFile: (filters) =>
      postJson('/api/file/open', { filters }),
    saveTextFile: (payload) =>
      postJson('/api/file/save', payload),
    showInFolder: (filePath: string) =>
      postJson('/api/shell/show', { filePath }).then(() => undefined),
  };

  window.mermaidStudio = bridge;
}
