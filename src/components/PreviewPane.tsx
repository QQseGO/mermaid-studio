import { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { buildFontStack, extractEdgeKey, extractNodeKey, getElementReadableLabel } from '../mermaidUtils';
import type { DecorationsConfig, SelectedElement, StyleConfig } from '../types';

interface PreviewPaneProps {
  renderedSvg: string;
  style: StyleConfig;
  decorations: DecorationsConfig;
  selected: SelectedElement | null;
  fitToken: number;
  onSelectElement: (el: SelectedElement | null) => void;
  onMeasuredSize: (size: { width: number; height: number }) => void;
}

export function PreviewPane({
  renderedSvg,
  style,
  decorations,
  selected,
  fitToken,
  onSelectElement,
  onMeasuredSize,
}: PreviewPaneProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number; moved: boolean }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
    moved: false,
  });

  const [transform, setTransform] = useState({ x: 32, y: 32, scale: 1 });
  const [panning, setPanning] = useState(false);
  const didAutoFitRef = useRef(false);

  const fitToView = useCallback(() => {
    const vp = viewportRef.current;
    const card = cardRef.current;
    if (!vp || !card) return;
    const vw = vp.clientWidth;
    const vh = vp.clientHeight;
    const cw = Math.max(card.offsetWidth, card.scrollWidth, 1);
    const ch = Math.max(card.offsetHeight, card.scrollHeight, 1);
    if (cw <= 1 || ch <= 1 || vw <= 1 || vh <= 1) return;
    onMeasuredSize({ width: Math.ceil(cw), height: Math.ceil(ch) });
    const pad = 48;
    const nextScale = Math.max(0.12, Math.min(2.0, Math.min((vw - pad) / cw, (vh - pad) / ch)));
    const x = (vw - cw * nextScale) / 2;
    const y = (vh - ch * nextScale) / 2;
    setTransform({ x, y, scale: nextScale });
  }, [onMeasuredSize]);

  useEffect(() => {
    if (!renderedSvg) return;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        const card = cardRef.current;
        if (card) {
          const cw = Math.max(card.offsetWidth, card.scrollWidth);
          const ch = Math.max(card.offsetHeight, card.scrollHeight);
          if (cw > 10 && ch > 10) {
            onMeasuredSize({ width: Math.ceil(cw), height: Math.ceil(ch) });
            if (!didAutoFitRef.current) {
              didAutoFitRef.current = true;
              fitToView();
            }
          }
        }
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [renderedSvg, style, decorations, onMeasuredSize, fitToView]);

  useEffect(() => {
    if (fitToken === 0) return;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(fitToView);
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [fitToken, fitToView]);

  // Wheel zoom around cursor
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = vp.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      setTransform((prev) => {
        const nextScale = Math.max(0.1, Math.min(5, prev.scale * factor));
        const ratio = nextScale / prev.scale;
        return {
          scale: nextScale,
          x: mx - (mx - prev.x) * ratio,
          y: my - (my - prev.y) * ratio,
        };
      });
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, []);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: transform.x,
      origY: transform.y,
      moved: false,
    };
    setPanning(true);
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic pointer events
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragRef.current.moved = true;
    }
    setTransform((prev) => ({
      ...prev,
      x: dragRef.current.origX + dx,
      y: dragRef.current.origY + dy,
    }));
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    setPanning(false);
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (!wasMoved) {
      // Hit test clicked node or edge
      const target = document.elementFromPoint(e.clientX, e.clientY);
      if (target && cardRef.current?.contains(target)) {
        const edgeEl = target.closest('path.flowchart-link, .edgePath path.path, path.transition');
        if (edgeEl) {
          const id = extractEdgeKey(edgeEl);
          if (id) {
            onSelectElement({ kind: 'edge', id, label: `连线 ${id}` });
            return;
          }
        }
        const nodeEl = target.closest('g.node');
        if (nodeEl) {
          const id = extractNodeKey(nodeEl);
          if (id) {
            onSelectElement({ kind: 'node', id, label: getElementReadableLabel(nodeEl, id) });
            return;
          }
        }
      }
      if (selected) onSelectElement(null);
    }
  };

  const fontStack = buildFontStack(style.fontFamily);
  const hasTitle = decorations.showTitle && (decorations.title.trim() || decorations.subtitle.trim());
  const hasLegend = decorations.legendEnabled && decorations.legendItems.length > 0;
  const legendTop = hasLegend && (decorations.legendPosition === 'top' || decorations.legendPosition === 'top-right');
  const legendBottom = hasLegend && (decorations.legendPosition === 'bottom' || decorations.legendPosition === 'bottom-right');
  const legendAlign =
    decorations.legendPosition === 'top-right' || decorations.legendPosition === 'bottom-right'
      ? 'flex-end'
      : 'flex-start';

  const wmText = decorations.watermarkText.trim();
  const tiledWmBg = (() => {
    if (!decorations.watermarkEnabled || !wmText || decorations.watermarkMode !== 'tiled') return null;
    const tileW = Math.max(220, Math.round(wmText.length * decorations.watermarkSize * 1.35 + 60));
    const tileH = Math.max(130, Math.round(decorations.watermarkSize * 7));
    const safeText = wmText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const safeFont = fontStack.replace(/"/g, '&apos;');
    const svgTile = `<svg xmlns="http://www.w3.org/2000/svg" width="${tileW}" height="${tileH}"><text x="${tileW / 2}" y="${tileH / 2}" text-anchor="middle" dominant-baseline="middle" transform="rotate(${decorations.watermarkAngle} ${tileW / 2} ${tileH / 2})" fill="${decorations.watermarkColor}" fill-opacity="${Math.max(0.02, Math.min(0.8, decorations.watermarkOpacity))}" font-size="${decorations.watermarkSize}" font-weight="500" font-family="${safeFont}">${safeText}</text></svg>`;
    return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgTile)}")`;
  })();

  const renderLegend = (marginStyle: React.CSSProperties) => (
    <div
      style={{
        position: 'relative',
        zIndex: 2,
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: legendAlign,
        gap: '14px 20px',
        fontSize: 12,
        color: decorations.subtitleColor,
        ...marginStyle,
      }}
    >
      {decorations.legendItems.map((item) => (
        <span key={item.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
          {item.shape === 'line' ? (
            <span style={{ width: 18, height: 3, borderRadius: 999, background: item.color, display: 'inline-block' }} />
          ) : item.shape === 'circle' ? (
            <span style={{ width: 11, height: 11, borderRadius: 999, background: item.color, display: 'inline-block' }} />
          ) : (
            <span style={{ width: 12, height: 12, borderRadius: 3, background: item.color, display: 'inline-block' }} />
          )}
          <span>{item.label}</span>
        </span>
      ))}
    </div>
  );

  return (
    <section className="pane-preview">
      <div
        ref={viewportRef}
        className={`preview-viewport ${panning ? 'panning' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <div
          className="preview-stage"
          style={{
            transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
          }}
        >
          <div
            ref={cardRef}
            className={`canvas-card ${style.transparentBg ? 'checkerboard' : ''}`}
            style={{
              padding: style.padding,
              backgroundColor: style.transparentBg ? undefined : style.backgroundColor,
              borderRadius: style.frameRadius,
              border: style.frameBorder ? `1.5px solid ${style.frameBorderColor}` : undefined,
              fontFamily: fontStack,
            }}
          >
            {tiledWmBg && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  zIndex: 1,
                  pointerEvents: 'none',
                  backgroundImage: tiledWmBg,
                  backgroundRepeat: 'repeat',
                }}
              />
            )}
            {decorations.watermarkEnabled && wmText && decorations.watermarkMode === 'corner' && (
              <div
                style={{
                  position: 'absolute',
                  right: Math.max(12, Math.round(style.padding * 0.6)),
                  bottom: 10,
                  zIndex: 3,
                  pointerEvents: 'none',
                  color: decorations.watermarkColor,
                  opacity: Math.max(0.02, Math.min(0.8, decorations.watermarkOpacity)),
                  fontSize: decorations.watermarkSize,
                  fontWeight: 500,
                  whiteSpace: 'nowrap',
                }}
              >
                {wmText}
              </div>
            )}

            {hasTitle && (
              <div style={{ position: 'relative', zIndex: 2, marginBottom: 18, textAlign: decorations.titleAlign }}>
                {decorations.title.trim() && (
                  <div
                    style={{
                      fontSize: decorations.titleSize,
                      fontWeight: 700,
                      lineHeight: 1.3,
                      color: decorations.titleColor,
                    }}
                  >
                    {decorations.title.trim()}
                  </div>
                )}
                {decorations.subtitle.trim() && (
                  <div
                    style={{
                      marginTop: 4,
                      fontSize: 13,
                      lineHeight: 1.45,
                      color: decorations.subtitleColor,
                    }}
                  >
                    {decorations.subtitle.trim()}
                  </div>
                )}
              </div>
            )}

            {legendTop && renderLegend({ marginBottom: 16 })}

            <div
              className="svg-mount"
              style={{ position: 'relative', zIndex: 2 }}
              dangerouslySetInnerHTML={{ __html: renderedSvg }}
            />

            {legendBottom && renderLegend({ marginTop: 16 })}
          </div>
        </div>

        {selected && (
          <div className="selected-banner" onPointerDown={(e) => e.stopPropagation()}>
            <span>
              已选中{selected.kind === 'node' ? '节点' : '连线'}：<strong>{selected.label}</strong>
            </span>
            <button onClick={() => onSelectElement(null)}>取消</button>
          </div>
        )}

        <div className="preview-hint-bar">滚轮缩放 · 拖动平移 · 点击节点或连线可单独调色</div>

        <div className="preview-zoom-bar" onPointerDown={(e) => e.stopPropagation()}>
          <button
            className="btn btn-icon btn-sm"
            style={{ border: 'none' }}
            title="缩小"
            onClick={() => setTransform((p) => ({ ...p, scale: Math.max(0.1, p.scale / 1.2) }))}
          >
            <ZoomOut size={13} />
          </button>
          <span className="zoom-readout">{Math.round(transform.scale * 100)}%</span>
          <button
            className="btn btn-icon btn-sm"
            style={{ border: 'none' }}
            title="放大"
            onClick={() => setTransform((p) => ({ ...p, scale: Math.min(5, p.scale * 1.2) }))}
          >
            <ZoomIn size={13} />
          </button>
          <button
            className="btn btn-icon btn-sm"
            style={{ border: 'none' }}
            title="重置为 100%"
            onClick={() => setTransform((p) => ({ ...p, scale: 1 }))}
          >
            <RotateCcw size={12} />
          </button>
          <button
            className="btn btn-icon btn-sm"
            style={{ border: 'none' }}
            title="自适应居中"
            onClick={fitToView}
          >
            <Maximize2 size={12} />
          </button>
        </div>
      </div>
    </section>
  );
}
