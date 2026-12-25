/// <reference types="vite/client" />

export interface SaveExportPayload {
  format: 'pdf' | 'png' | 'jpg' | 'webp' | 'svg';
  suggestedName: string;
  html?: string;
  svgContent?: string;
  scale?: number;
  quality?: number;
  transparent?: boolean;
  backgroundColor?: string;
}

export interface CopyPngPayload {
  html: string;
  scale: number;
  transparent: boolean;
  backgroundColor: string;
}

export interface MermaidStudioBridge {
  loadState: () => Promise<Record<string, unknown> | null>;
  saveState: (state: unknown) => Promise<boolean>;
  getSystemFonts: () => Promise<string[]>;
  saveExport: (payload: SaveExportPayload) => Promise<{
    canceled: boolean;
    savedPath?: string;
    width?: number;
    height?: number;
    pixelWidth?: number;
    pixelHeight?: number;
    effectiveScale?: number;
    clampedFromScale?: number;
    fileSize?: number;
    error?: string;
  }>;
  copyPng: (payload: CopyPngPayload) => Promise<{
    ok: boolean;
    width?: number;
    height?: number;
    pixelWidth?: number;
    pixelHeight?: number;
    effectiveScale?: number;
    clampedFromScale?: number;
    error?: string;
  }>;
  openTextFile: (filters: Array<{ name: string; extensions: string[] }>) => Promise<{
    canceled: boolean;
    filePath?: string;
    content?: string;
    error?: string;
  }>;
  saveTextFile: (payload: {
    suggestedName: string;
    content: string;
    filters: Array<{ name: string; extensions: string[] }>;
  }) => Promise<{
    canceled: boolean;
    savedPath?: string;
    error?: string;
  }>;
  showInFolder: (filePath: string) => Promise<void>;
}

declare global {
  interface Window {
    mermaidStudio?: MermaidStudioBridge;
  }
}
