import { useCallback, useEffect, useRef, useState } from 'react';
import mermaid from 'mermaid';
import { Copy, Download, Maximize2, Sparkles } from 'lucide-react';
import { EditorPane } from './components/EditorPane';
import { PreviewPane } from './components/PreviewPane';
import { StylePanel } from './components/StylePanel';
import { buildExportHtml } from './exportHtmlBuilder';
import {
  applyDirectionOverride,
  buildCompositeSvg,
  buildMermaidConfig,
  postProcessSvg,
  stripSelectionClasses,
} from './mermaidUtils';
import {
  BUILT_IN_PRESETS,
  DEFAULT_DECORATIONS,
  DEFAULT_EXPORT_OPTIONS,
  FALLBACK_FONTS,
  DEFAULT_SAMPLE_MERMAID,
} from './presets';
import type {
  BuiltInPreset,
  CustomPreset,
  DecorationsConfig,
  DraftSnapshot,
  EdgeOverride,
  ExportFormat,
  ExportOptions,
  NodeOverride,
  SelectedElement,
  StyleConfig,
} from './types';

interface ToastState {
  message: string;
  tone: 'info' | 'success' | 'error';
  filePath?: string;
}

function formatBytes(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export default function App() {
  const [hydrated, setHydrated] = useState(false);
  const [code, setCode] = useState(DEFAULT_SAMPLE_MERMAID);
  const [style, setStyle] = useState<StyleConfig>(BUILT_IN_PRESETS[0].style);
  const [decorations, setDecorations] = useState<DecorationsConfig>(DEFAULT_DECORATIONS);
  const [nodeOverrides, setNodeOverrides] = useState<Record<string, NodeOverride>>({});
  const [edgeOverrides, setEdgeOverrides] = useState<Record<string, EdgeOverride>>({});
  const [customPresets, setCustomPresets] = useState<CustomPreset[]>([]);
  const [snapshots, setSnapshots] = useState<DraftSnapshot[]>([]);
  const [exportOptions, setExportOptions] = useState<ExportOptions>(DEFAULT_EXPORT_OPTIONS);
  const [fonts, setFonts] = useState<string[]>(FALLBACK_FONTS);

  const [rawSvg, setRawSvg] = useState('');
  const [processedSvg, setProcessedSvg] = useState('');
  const [renderError, setRenderError] = useState<string | null>(null);
  const [selected, setSelected] = useState<SelectedElement | null>(null);
  const [activeTab, setActiveTab] = useState<'style' | 'customize' | 'export'>('style');
  const [measuredSize, setMeasuredSize] = useState({ width: 1200, height: 400 });
  const [fitToken, setFitToken] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [copying, setCopying] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const [editorWidth, setEditorWidth] = useState(340);
  const [styleWidth, setStyleWidth] = useState(348);
  const [draggingSplit, setDraggingSplit] = useState<'left' | 'right' | null>(null);

  const renderSeqRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const pendingFitRef = useRef(true);

  const showToast = useCallback((next: ToastState, duration = 4500) => {
    setToast(next);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, duration);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  // Load persisted state & Windows system fonts
  useEffect(() => {
    const bridge = window.mermaidStudio;
    if (!bridge) {
      setHydrated(true);
      return;
    }
    bridge
      .getSystemFonts()
      .then((list) => {
        if (Array.isArray(list) && list.length > 0) setFonts(list);
      })
      .catch(() => undefined);
    bridge
      .loadState()
      .then((saved) => {
        if (saved && typeof saved === 'object') {
          if (typeof saved.code === 'string' && saved.code.trim()) setCode(saved.code);
          if (saved.style && typeof saved.style === 'object') {
            setStyle((prev) => ({ ...prev, ...(saved.style as Partial<StyleConfig>) }));
          }
          if (saved.decorations && typeof saved.decorations === 'object') {
            setDecorations((prev) => ({ ...prev, ...(saved.decorations as Partial<DecorationsConfig>) }));
          }
          if (saved.nodeOverrides && typeof saved.nodeOverrides === 'object') {
            setNodeOverrides(saved.nodeOverrides as Record<string, NodeOverride>);
          }
          if (saved.edgeOverrides && typeof saved.edgeOverrides === 'object') {
            setEdgeOverrides(saved.edgeOverrides as Record<string, EdgeOverride>);
          }
          if (Array.isArray(saved.customPresets)) {
            setCustomPresets(saved.customPresets as CustomPreset[]);
          }
          if (Array.isArray(saved.snapshots)) {
            setSnapshots(saved.snapshots as DraftSnapshot[]);
          }
          if (saved.exportOptions && typeof saved.exportOptions === 'object') {
            setExportOptions((prev) => ({ ...prev, ...(saved.exportOptions as Partial<ExportOptions>) }));
          }
        }
      })
      .catch(() => undefined)
      .finally(() => setHydrated(true));
  }, []);

  // Debounced auto-save
  useEffect(() => {
    if (!hydrated || !window.mermaidStudio) return;
    const t = window.setTimeout(() => {
      window.mermaidStudio?.saveState({
        code,
        style,
        decorations,
        nodeOverrides,
        edgeOverrides,
        customPresets,
        snapshots,
        exportOptions,
      });
    }, 600);
    return () => window.clearTimeout(t);
  }, [hydrated, code, style, decorations, nodeOverrides, edgeOverrides, customPresets, snapshots, exportOptions]);

  // Render Mermaid SVG whenever code or layout/theme config changes
  useEffect(() => {
    const seq = ++renderSeqRef.current;
    const timer = window.setTimeout(async () => {
      const renderId = `ms-diag-${seq}`;
      try {
        const effectiveCode = applyDirectionOverride(code, style.direction);
        mermaid.initialize(buildMermaidConfig(style, true));
        const { svg } = await mermaid.render(renderId, effectiveCode);
        if (seq !== renderSeqRef.current) return;
        setRawSvg(svg);
        setRenderError(null);
      } catch (err) {
        if (seq !== renderSeqRef.current) return;
        setRenderError(err instanceof Error ? err.message : String(err));
      } finally {
        // Always clean up Mermaid's temporary container, even if superseded by a newer render seq.
        document.getElementById(`d${renderId}`)?.remove();
        const stray = document.getElementById(renderId);
        if (stray && !stray.closest('.svg-mount')) {
          stray.remove();
        }
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [
    code,
    style.look,
    style.direction,
    style.fontFamily,
    style.fontSize,
    style.nodeFill,
    style.nodeBorder,
    style.nodeBorderWidth,
    style.nodeTextColor,
    style.diamondFill,
    style.diamondBorder,
    style.edgeColor,
    style.edgeCurve,
    style.edgeLabelBg,
    style.edgeLabelColor,
    style.clusterFill,
    style.clusterBorder,
    style.nodeSpacing,
    style.rankSpacing,
    style.backgroundColor,
    style.transparentBg,
  ]);

  // Post-process SVG with global refinements & per-element overrides (instant, no Mermaid re-layout!)
  useEffect(() => {
    if (!rawSvg) return;
    const next = postProcessSvg(
      rawSvg,
      style,
      nodeOverrides,
      edgeOverrides,
      selected ? { kind: selected.kind, id: selected.id } : null
    );
    setProcessedSvg(next);
    if (pendingFitRef.current) {
      let raf1 = 0;
      let raf2 = 0;
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          pendingFitRef.current = false;
          setFitToken((n) => n + 1);
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
  }, [rawSvg, style, nodeOverrides, edgeOverrides, selected]);

  // Resizable panel splitters
  useEffect(() => {
    if (!draggingSplit) return;
    const onMove = (e: MouseEvent) => {
      if (draggingSplit === 'left') {
        setEditorWidth(Math.max(240, Math.min(640, e.clientX)));
      } else {
        setStyleWidth(Math.max(290, Math.min(520, window.innerWidth - e.clientX)));
      }
    };
    const onUp = () => setDraggingSplit(null);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [draggingSplit]);

  const handleSelectElement = useCallback((el: SelectedElement | null) => {
    setSelected(el);
    if (el) setActiveTab('customize');
  }, []);

  const handleApplyBuiltInPreset = useCallback((preset: BuiltInPreset) => {
    setStyle((prev) => ({ ...preset.style, direction: prev.direction }));
    setDecorations((prev) => ({
      ...prev,
      titleColor: preset.titleColor,
      subtitleColor: preset.subtitleColor,
      watermarkColor: preset.watermarkColor,
    }));
  }, []);

  const handleUpdateStyle = useCallback((patch: Partial<StyleConfig>) => {
    setStyle((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleUpdateDecorations = useCallback((patch: Partial<DecorationsConfig>) => {
    setDecorations((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleUpdateNodeOverride = useCallback((id: string, patch: Partial<NodeOverride>) => {
    setNodeOverrides((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || { id }), ...patch, id },
    }));
  }, []);

  const handleRemoveNodeOverride = useCallback((id: string) => {
    setNodeOverrides((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const handleUpdateEdgeOverride = useCallback((id: string, patch: Partial<EdgeOverride>) => {
    setEdgeOverrides((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || { id }), ...patch, id },
    }));
  }, []);

  const handleRemoveEdgeOverride = useCallback((id: string) => {
    setEdgeOverrides((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const handleClearAllOverrides = useCallback(() => {
    setNodeOverrides({});
    setEdgeOverrides({});
    setSelected(null);
  }, []);

  const handleSaveCustomPreset = useCallback(
    (name: string) => {
      const preset: CustomPreset = {
        id: `cp-${Date.now()}`,
        name,
        createdAt: Date.now(),
        style: { ...style },
        decorations: {
          titleColor: decorations.titleColor,
          subtitleColor: decorations.subtitleColor,
          watermarkColor: decorations.watermarkColor,
          watermarkEnabled: decorations.watermarkEnabled,
          watermarkText: decorations.watermarkText,
          watermarkOpacity: decorations.watermarkOpacity,
          watermarkAngle: decorations.watermarkAngle,
          watermarkSize: decorations.watermarkSize,
          watermarkMode: decorations.watermarkMode,
        },
      };
      setCustomPresets((prev) => [preset, ...prev]);
      showToast({ message: `已保存预设「${name}」`, tone: 'success' });
    },
    [style, decorations, showToast]
  );

  const handleApplyCustomPreset = useCallback(
    (preset: CustomPreset) => {
      setStyle((prev) => ({ ...prev, ...preset.style }));
      if (preset.decorations) {
        setDecorations((prev) => ({ ...prev, ...preset.decorations }));
      }
      showToast({ message: `已应用预设「${preset.name}」`, tone: 'info' });
    },
    [showToast]
  );

  const handleDeleteCustomPreset = useCallback((id: string) => {
    setCustomPresets((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const handleImportPresetJson = useCallback(async () => {
    if (!window.mermaidStudio) return;
    const res = await window.mermaidStudio.openTextFile([
      { name: '样式预设 JSON', extensions: ['json'] },
    ]);
    if (res.canceled || !res.content) return;
    try {
      const parsed = JSON.parse(res.content) as Partial<CustomPreset> & { style?: StyleConfig };
      if (!parsed.style) throw new Error('JSON 中缺少 style 字段');
      setStyle((prev) => ({ ...prev, ...parsed.style }));
      if (parsed.decorations) setDecorations((prev) => ({ ...prev, ...parsed.decorations }));
      const imported: CustomPreset = {
        id: `cp-${Date.now()}`,
        name: parsed.name || '导入的预设',
        createdAt: Date.now(),
        style: { ...style, ...parsed.style },
        decorations: parsed.decorations,
      };
      setCustomPresets((prev) => [imported, ...prev]);
      showToast({ message: `已导入并应用「${imported.name}」`, tone: 'success' });
    } catch (err) {
      showToast({
        message: `导入失败：${err instanceof Error ? err.message : String(err)}`,
        tone: 'error',
      });
    }
  }, [style, showToast]);

  const handleExportPresetJson = useCallback(async () => {
    if (!window.mermaidStudio) return;
    const payload = JSON.stringify(
      {
        name: exportOptions.fileName || 'custom-preset',
        style,
        decorations,
      },
      null,
      2
    );
    const res = await window.mermaidStudio.saveTextFile({
      suggestedName: `${exportOptions.fileName || 'mermaid-preset'}.json`,
      content: payload,
      filters: [{ name: '样式预设 JSON', extensions: ['json'] }],
    });
    if (!res.canceled && res.savedPath) {
      showToast({ message: '样式预设已导出', tone: 'success', filePath: res.savedPath });
    }
  }, [exportOptions.fileName, style, decorations, showToast]);

  const handleImportMmd = useCallback(async () => {
    if (!window.mermaidStudio) return;
    const res = await window.mermaidStudio.openTextFile([
      { name: 'Mermaid / Markdown', extensions: ['mmd', 'mermaid', 'md', 'txt'] },
    ]);
    if (res.canceled || !res.content) return;
    let nextCode = res.content.trim();
    const fence = nextCode.match(/```mermaid\s*([\s\S]*?)```/i);
    if (fence) nextCode = fence[1].trim();
    setCode(nextCode);
    setFitToken((n) => n + 1);
    showToast({ message: '已导入 Mermaid 代码', tone: 'success' });
  }, [showToast]);

  const handleExportMmd = useCallback(async () => {
    if (!window.mermaidStudio) return;
    const res = await window.mermaidStudio.saveTextFile({
      suggestedName: `${exportOptions.fileName || 'mermaid-diagram'}.mmd`,
      content: code,
      filters: [{ name: 'Mermaid 源码', extensions: ['mmd', 'mermaid', 'txt'] }],
    });
    if (!res.canceled && res.savedPath) {
      showToast({ message: 'Mermaid 源码已保存', tone: 'success', filePath: res.savedPath });
    }
  }, [code, exportOptions.fileName, showToast]);

  const handleSaveSnapshot = useCallback(() => {
    const firstLine = (code.split(/\r?\n/).find((l) => l.trim()) || '草稿').trim().slice(0, 26);
    const snap: DraftSnapshot = {
      id: `snap-${Date.now()}`,
      name: decorations.showTitle && decorations.title.trim() ? decorations.title.trim().slice(0, 24) : firstLine,
      code,
      style: { ...style },
      nodeOverrides: { ...nodeOverrides },
      edgeOverrides: { ...edgeOverrides },
      decorations: { ...decorations, legendItems: decorations.legendItems.map((i) => ({ ...i })) },
      updatedAt: Date.now(),
    };
    setSnapshots((prev) => [snap, ...prev].slice(0, 30));
    showToast({ message: '已保存快照到本地历史', tone: 'success' });
  }, [code, style, nodeOverrides, edgeOverrides, decorations, showToast]);

  const handleRestoreSnapshot = useCallback(
    (snap: DraftSnapshot) => {
      setCode(snap.code);
      setStyle(snap.style);
      setNodeOverrides(snap.nodeOverrides);
      setEdgeOverrides(snap.edgeOverrides);
      setDecorations(snap.decorations);
      setSelected(null);
      setFitToken((n) => n + 1);
      showToast({ message: `已恢复快照「${snap.name}」`, tone: 'info' });
    },
    [showToast]
  );

  const handleDeleteSnapshot = useCallback((id: string) => {
    setSnapshots((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const buildSvgForExport = useCallback(async (): Promise<string> => {
    if (!exportOptions.svgCompatMode) {
      return buildCompositeSvg(stripSelectionClasses(processedSvg), style, decorations);
    }
    // Re-render Mermaid with htmlLabels: false for pure SVG text (PowerPoint/Figma/Illustrator friendly)
    const effectiveCode = applyDirectionOverride(code, style.direction);
    mermaid.initialize(buildMermaidConfig(style, false));
    const compatDirective = `%%{init: {"htmlLabels": false, "flowchart": {"htmlLabels": false}}}%%\n`;
    const compatId = `ms-svg-compat-${Date.now()}`;
    try {
      const { svg } = await mermaid.render(compatId, compatDirective + effectiveCode);
      const styledCompat = postProcessSvg(svg, style, nodeOverrides, edgeOverrides, null);
      return buildCompositeSvg(stripSelectionClasses(styledCompat), style, decorations);
    } finally {
      document.getElementById(`d${compatId}`)?.remove();
      const stray = document.getElementById(compatId);
      if (stray && !stray.closest('.svg-mount')) {
        stray.remove();
      }
    }
  }, [exportOptions.svgCompatMode, processedSvg, code, style, decorations, nodeOverrides, edgeOverrides]);

  const handleExport = useCallback(
    async (formatOverride?: ExportFormat) => {
      const fmt = formatOverride || exportOptions.format;
      if (!processedSvg) {
        showToast({ message: '当前没有可导出的图表', tone: 'error' });
        return;
      }
      if (!window.mermaidStudio) {
        showToast({ message: '请在桌面端应用中执行导出', tone: 'error' });
        return;
      }

      setExporting(true);
      try {
        const baseName = exportOptions.fileName.trim() || 'mermaid-diagram';
        if (fmt === 'svg') {
          const svgContent = await buildSvgForExport();
          const res = await window.mermaidStudio.saveExport({
            format: 'svg',
            suggestedName: baseName,
            svgContent,
          });
          if (!res.canceled) {
            if (res.error) throw new Error(res.error);
            showToast({
              message: `SVG 导出成功（${formatBytes(res.fileSize)}）`,
              tone: 'success',
              filePath: res.savedPath,
            });
          }
          return;
        }

        const forceOpaque = fmt === 'pdf' || fmt === 'jpg';
        const html = buildExportHtml(processedSvg, style, decorations, {
          forceOpaqueBackground: forceOpaque,
        });
        const res = await window.mermaidStudio.saveExport({
          format: fmt,
          suggestedName: baseName,
          html,
          scale: exportOptions.scale,
          quality: exportOptions.quality,
          transparent: !forceOpaque && style.transparentBg,
          backgroundColor: style.backgroundColor,
        });

        if (!res.canceled) {
          if (res.error) throw new Error(res.error);
          const clampNote = res.clampedFromScale
            ? `（已自动从 ${res.clampedFromScale}x 调整至 ${res.effectiveScale}x）`
            : '';
          const sizeText =
            fmt === 'pdf'
              ? `单页矢量 ${res.width}×${res.height}px`
              : `${res.pixelWidth}×${res.pixelHeight}px`;
          showToast({
            message: `${fmt.toUpperCase()} 导出成功 · ${sizeText} · ${formatBytes(res.fileSize)}${clampNote}`,
            tone: 'success',
            filePath: res.savedPath,
          });
        }
      } catch (err) {
        showToast({
          message: `导出失败：${err instanceof Error ? err.message : String(err)}`,
          tone: 'error',
        });
      } finally {
        setExporting(false);
      }
    },
    [exportOptions, processedSvg, style, decorations, buildSvgForExport, showToast]
  );

  const handleCopyPng = useCallback(async () => {
    if (!processedSvg) {
      showToast({ message: '当前没有可复制的图表', tone: 'error' });
      return;
    }
    if (!window.mermaidStudio) {
      showToast({ message: '请在桌面端应用中执行复制', tone: 'error' });
      return;
    }
    setCopying(true);
    try {
      const forceOpaque = exportOptions.clipboardOpaqueFallback;
      const html = buildExportHtml(processedSvg, style, decorations, {
        forceOpaqueBackground: forceOpaque,
      });
      const res = await window.mermaidStudio.copyPng({
        html,
        scale: exportOptions.scale,
        transparent: !forceOpaque && style.transparentBg,
        backgroundColor: style.backgroundColor,
      });
      if (!res.ok) throw new Error(res.error || '复制失败');
      showToast({
        message: `已复制 PNG 到剪贴板（${res.pixelWidth}×${res.pixelHeight}px）`,
        tone: 'success',
      });
    } catch (err) {
      showToast({
        message: `复制失败：${err instanceof Error ? err.message : String(err)}`,
        tone: 'error',
      });
    } finally {
      setCopying(false);
    }
  }, [processedSvg, exportOptions, style, decorations, showToast]);

  return (
    <div className="studio-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">M</div>
          <span className="brand-name">Mermaid Studio</span>
          <span className="brand-tag">离线桌面版</span>
        </div>

        <div className="topbar-group">
          <div className="dir-pill-group" title="快速切换流程图方向">
            {(
              [
                ['auto', '自动'],
                ['LR', 'LR'],
                ['TD', 'TD'],
                ['RL', 'RL'],
                ['BT', 'BT'],
              ] as const
            ).map(([dir, label]) => (
              <button
                key={dir}
                className={`dir-pill ${style.direction === dir ? 'active' : ''}`}
                onClick={() => {
                  pendingFitRef.current = true;
                  handleUpdateStyle({ direction: dir });
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            className={`btn ${style.look === 'handDrawn' ? 'btn-soft' : ''}`}
            onClick={() =>
              handleUpdateStyle({ look: style.look === 'handDrawn' ? 'classic' : 'handDrawn' })
            }
            title="切换经典 / 手绘草稿风格"
          >
            <Sparkles size={13} />
            {style.look === 'handDrawn' ? '手绘中' : '手绘风'}
          </button>
          <button className="btn" onClick={() => setFitToken((n) => n + 1)} title="自适应画布居中">
            <Maximize2 size={13} />
            适应画布
          </button>
        </div>

        <div className="topbar-group">
          <button className="btn" disabled={copying} onClick={handleCopyPng}>
            <Copy size={13} />
            {copying ? '复制中…' : '复制 PNG'}
          </button>
          <button className="btn btn-primary" disabled={exporting} onClick={() => handleExport('pdf')}>
            <Download size={13} />
            {exporting ? '导出中…' : '导出 PDF'}
          </button>
        </div>
      </header>

      <main className="workspace">
        <EditorPane
          code={code}
          width={editorWidth}
          error={renderError}
          snapshots={snapshots}
          onChangeCode={setCode}
          onImportMmd={handleImportMmd}
          onExportMmd={handleExportMmd}
          onSaveSnapshot={handleSaveSnapshot}
          onRestoreSnapshot={handleRestoreSnapshot}
          onDeleteSnapshot={handleDeleteSnapshot}
        />

        <div
          className={`splitter ${draggingSplit === 'left' ? 'dragging' : ''}`}
          onMouseDown={() => setDraggingSplit('left')}
        />

        <PreviewPane
          renderedSvg={processedSvg}
          style={style}
          decorations={decorations}
          selected={selected}
          fitToken={fitToken}
          onSelectElement={handleSelectElement}
          onMeasuredSize={setMeasuredSize}
        />

        <div
          className={`splitter ${draggingSplit === 'right' ? 'dragging' : ''}`}
          onMouseDown={() => setDraggingSplit('right')}
        />

        <StylePanel
          width={styleWidth}
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          style={style}
          fonts={fonts}
          decorations={decorations}
          nodeOverrides={nodeOverrides}
          edgeOverrides={edgeOverrides}
          selected={selected}
          customPresets={customPresets}
          exportOptions={exportOptions}
          measuredSize={measuredSize}
          exporting={exporting}
          copying={copying}
          onApplyBuiltInPreset={handleApplyBuiltInPreset}
          onUpdateStyle={handleUpdateStyle}
          onUpdateDecorations={handleUpdateDecorations}
          onUpdateNodeOverride={handleUpdateNodeOverride}
          onRemoveNodeOverride={handleRemoveNodeOverride}
          onUpdateEdgeOverride={handleUpdateEdgeOverride}
          onRemoveEdgeOverride={handleRemoveEdgeOverride}
          onClearAllOverrides={handleClearAllOverrides}
          onSelectElement={handleSelectElement}
          onSaveCustomPreset={handleSaveCustomPreset}
          onApplyCustomPreset={handleApplyCustomPreset}
          onDeleteCustomPreset={handleDeleteCustomPreset}
          onImportPresetJson={handleImportPresetJson}
          onExportPresetJson={handleExportPresetJson}
          onUpdateExportOptions={(patch) => setExportOptions((p) => ({ ...p, ...patch }))}
          onExport={handleExport}
          onCopyPng={handleCopyPng}
        />
      </main>

      {toast && (
        <div className={`toast ${toast.tone}`}>
          <span>{toast.message}</span>
          {toast.filePath && (
            <button
              className="toast-action"
              onClick={() => window.mermaidStudio?.showInFolder(toast.filePath!)}
            >
              打开文件夹
            </button>
          )}
        </div>
      )}
    </div>
  );
}
