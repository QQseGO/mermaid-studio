import { buildFontStack, stripSelectionClasses } from './mermaidUtils';
import type { DecorationsConfig, StyleConfig } from './types';

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildExportHtml(
  svgString: string,
  style: StyleConfig,
  decorations: DecorationsConfig,
  options: { forceOpaqueBackground?: boolean } = {}
): string {
  const cleanSvg = stripSelectionClasses(svgString);
  const fontStack = buildFontStack(style.fontFamily);
  const useTransparent = !options.forceOpaqueBackground && style.transparentBg;
  const bg = useTransparent ? 'transparent' : style.backgroundColor;

  const hasTitle = decorations.showTitle && (decorations.title.trim() || decorations.subtitle.trim());
  const hasLegend = decorations.legendEnabled && decorations.legendItems.length > 0;
  const legendTop = hasLegend && (decorations.legendPosition === 'top' || decorations.legendPosition === 'top-right');
  const legendBottom = hasLegend && (decorations.legendPosition === 'bottom' || decorations.legendPosition === 'bottom-right');
  const legendAlign =
    decorations.legendPosition === 'top-right' || decorations.legendPosition === 'bottom-right'
      ? 'flex-end'
      : 'flex-start';

  const legendHtml = hasLegend
    ? `<div class="ms-legend" style="justify-content:${legendAlign}; ${legendTop ? 'margin-bottom:16px;' : 'margin-top:16px;'}">
        ${decorations.legendItems
          .map((item) => {
            const swatch =
              item.shape === 'line'
                ? `<span class="ms-leg-line" style="background:${esc(item.color)}"></span>`
                : item.shape === 'circle'
                  ? `<span class="ms-leg-circle" style="background:${esc(item.color)}"></span>`
                  : `<span class="ms-leg-box" style="background:${esc(item.color)}"></span>`;
            return `<span class="ms-leg-item">${swatch}<span>${esc(item.label)}</span></span>`;
          })
          .join('')}
      </div>`
    : '';

  const titleHtml = hasTitle
    ? `<div class="ms-header" style="text-align:${decorations.titleAlign};">
        ${
          decorations.title.trim()
            ? `<div class="ms-title" style="font-size:${decorations.titleSize}px; color:${esc(decorations.titleColor)};">${esc(decorations.title.trim())}</div>`
            : ''
        }
        ${
          decorations.subtitle.trim()
            ? `<div class="ms-subtitle" style="color:${esc(decorations.subtitleColor)};">${esc(decorations.subtitle.trim())}</div>`
            : ''
        }
      </div>`
    : '';

  const wmText = decorations.watermarkText.trim();
  let watermarkHtml = '';
  if (decorations.watermarkEnabled && wmText) {
    if (decorations.watermarkMode === 'tiled') {
      const tileW = Math.max(220, Math.round(wmText.length * decorations.watermarkSize * 1.35 + 60));
      const tileH = Math.max(130, Math.round(decorations.watermarkSize * 7));
      const svgTile = `<svg xmlns="http://www.w3.org/2000/svg" width="${tileW}" height="${tileH}"><text x="${tileW / 2}" y="${tileH / 2}" text-anchor="middle" dominant-baseline="middle" transform="rotate(${decorations.watermarkAngle} ${tileW / 2} ${tileH / 2})" fill="${esc(decorations.watermarkColor)}" fill-opacity="${Math.max(0.02, Math.min(0.8, decorations.watermarkOpacity))}" font-size="${decorations.watermarkSize}" font-weight="500" font-family="${esc(fontStack)}">${esc(wmText)}</text></svg>`;
      const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgTile)}`;
      watermarkHtml = `<div class="ms-wm-tiled" style="background-image:url('${dataUrl}');"></div>`;
    } else {
      watermarkHtml = `<div class="ms-wm-corner" style="opacity:${Math.max(0.02, Math.min(0.8, decorations.watermarkOpacity))}; color:${esc(decorations.watermarkColor)}; font-size:${decorations.watermarkSize}px;">${esc(wmText)}</div>`;
    }
  }

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: ${bg};
    font-family: ${fontStack};
    -webkit-font-smoothing: antialiased;
  }
  #export-root {
    position: relative;
    display: inline-flex;
    flex-direction: column;
    align-items: stretch;
    padding: ${style.padding}px;
    background: ${bg};
    border-radius: ${style.frameRadius}px;
    ${style.frameBorder ? `border: 1.5px solid ${style.frameBorderColor};` : ''}
    overflow: hidden;
    font-family: ${fontStack};
  }
  .ms-header {
    position: relative;
    z-index: 2;
    margin-bottom: 18px;
  }
  .ms-title {
    font-weight: 700;
    line-height: 1.3;
    letter-spacing: -0.01em;
  }
  .ms-subtitle {
    margin-top: 4px;
    font-size: 13px;
    line-height: 1.45;
  }
  .ms-diagram {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .ms-diagram svg {
    display: block;
    max-width: none !important;
    height: auto;
  }
  .ms-legend {
    position: relative;
    z-index: 2;
    display: flex;
    flex-wrap: wrap;
    gap: 14px 20px;
    font-size: 12px;
    color: ${esc(decorations.subtitleColor)};
  }
  .ms-leg-item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }
  .ms-leg-box {
    width: 12px;
    height: 12px;
    border-radius: 3px;
    display: inline-block;
  }
  .ms-leg-circle {
    width: 11px;
    height: 11px;
    border-radius: 999px;
    display: inline-block;
  }
  .ms-leg-line {
    width: 18px;
    height: 3px;
    border-radius: 999px;
    display: inline-block;
  }
  .ms-wm-tiled {
    position: absolute;
    inset: 0;
    z-index: 1;
    pointer-events: none;
    background-repeat: repeat;
    background-position: 0 0;
  }
  .ms-wm-corner {
    position: absolute;
    right: ${Math.max(12, Math.round(style.padding * 0.6))}px;
    bottom: 10px;
    z-index: 3;
    pointer-events: none;
    white-space: nowrap;
    font-weight: 500;
  }
</style>
</head>
<body>
  <div id="export-root">
    ${watermarkHtml}
    ${titleHtml}
    ${legendTop ? legendHtml : ''}
    <div class="ms-diagram">${cleanSvg}</div>
    ${legendBottom ? legendHtml : ''}
  </div>
</body>
</html>`;
}
