import type { MermaidConfig } from 'mermaid';
import type { DecorationsConfig, DirectionOption, EdgeOverride, NodeOverride, StyleConfig } from './types';

export function buildFontStack(fontFamily: string): string {
  const safe = fontFamily.includes(' ') ? `"${fontFamily}"` : fontFamily;
  return `${safe}, "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Segoe UI", Arial, sans-serif`;
}

const ALLOWED_HTML_TAGS = new Set([
  'br', 'b', 'i', 'u', 's', 'em', 'strong', 'code', 'sub', 'sup', 'small', 'span', 'div', 'p',
]);

/**
 * Escapes unknown angle-bracket tokens like <version> or <user_id> inside Mermaid node/edge labels
 * so Mermaid's HTML label sanitizer does not silently strip them.
 */
export function escapeAngleBracketsInLabels(code: string): string {
  return code.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9_-]*)([^>]*)>/g, (full, slash: string, tag: string, rest: string) => {
    if (ALLOWED_HTML_TAGS.has(tag.toLowerCase())) {
      return full;
    }
    return `&lt;${slash}${tag}${rest}&gt;`;
  });
}

export function applyDirectionOverride(code: string, direction: DirectionOption): string {
  const escaped = escapeAngleBracketsInLabels(code);
  if (direction === 'auto') return escaped;
  const lines = escaped.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('%%')) continue;
    const match = trimmed.match(/^(flowchart|graph)\s+(TB|TD|BT|RL|LR)\b(.*)$/i);
    if (match) {
      lines[i] = lines[i].replace(
        /^((\s*)(?:flowchart|graph)\s+)(?:TB|TD|BT|RL|LR)\b/i,
        `$1${direction}`
      );
      break;
    }
    if (/^(flowchart|graph)\s*$/i.test(trimmed)) {
      lines[i] = lines[i].replace(/^((\s*)(?:flowchart|graph))\s*$/i, `$1 ${direction}`);
      break;
    }
    break;
  }
  return lines.join('\n');
}

export function buildMermaidConfig(
  style: StyleConfig,
  htmlLabels: boolean
): MermaidConfig {
  const fontStack = buildFontStack(style.fontFamily);
  return {
    startOnLoad: false,
    securityLevel: 'loose',
    look: style.look,
    theme: 'base',
    htmlLabels,
    fontFamily: fontStack,
    themeVariables: {
      fontFamily: fontStack,
      fontSize: `${style.fontSize}px`,
      background: style.transparentBg ? 'transparent' : style.backgroundColor,
      primaryColor: style.nodeFill,
      primaryBorderColor: style.nodeBorder,
      primaryTextColor: style.nodeTextColor,
      secondaryColor: style.diamondFill,
      secondaryBorderColor: style.diamondBorder,
      secondaryTextColor: style.nodeTextColor,
      tertiaryColor: style.clusterFill,
      tertiaryBorderColor: style.clusterBorder,
      tertiaryTextColor: style.nodeTextColor,
      lineColor: style.edgeColor,
      textColor: style.nodeTextColor,
      mainBkg: style.nodeFill,
      nodeBorder: style.nodeBorder,
      clusterBkg: style.clusterFill,
      clusterBorder: style.clusterBorder,
      titleColor: style.nodeTextColor,
      edgeLabelBackground: style.edgeLabelBg,
      actorBkg: style.nodeFill,
      actorBorder: style.nodeBorder,
      actorTextColor: style.nodeTextColor,
      actorLineColor: style.edgeColor,
      signalColor: style.edgeColor,
      signalTextColor: style.nodeTextColor,
      labelBoxBkgColor: style.diamondFill,
      labelBoxBorderColor: style.diamondBorder,
      labelTextColor: style.nodeTextColor,
      noteBkgColor: style.diamondFill,
      noteBorderColor: style.diamondBorder,
      noteTextColor: style.nodeTextColor,
    },
    flowchart: {
      htmlLabels,
      curve: style.edgeCurve,
      nodeSpacing: style.nodeSpacing,
      rankSpacing: style.rankSpacing,
      padding: Math.max(10, Math.round(style.fontSize * 0.95)),
      useMaxWidth: false,
      wrappingWidth: 280,
    },
    sequence: {
      useMaxWidth: false,
      boxMargin: 12,
      messageMargin: 36,
    },
    state: {
      useMaxWidth: false,
    },
    er: {
      useMaxWidth: false,
    },
    class: {
      useMaxWidth: false,
    },
  };
}

function strokeDashArray(strokeStyle?: 'solid' | 'dashed' | 'dotted'): string {
  if (strokeStyle === 'dashed') return '7 5';
  if (strokeStyle === 'dotted') return '2.2 4';
  return 'none';
}

export function extractNodeKey(el: Element): string {
  const dataId = el.getAttribute('data-id');
  if (dataId) return dataId;
  const rawId = el.getAttribute('id') || '';
  const flowMatch = rawId.match(/(?:^|-)flowchart-(.+)-\d+$/);
  if (flowMatch) return flowMatch[1];
  const stateMatch = rawId.match(/(?:^|-)state-(.+)-\d+$/);
  if (stateMatch) return stateMatch[1];
  return rawId;
}

export function extractEdgeKey(el: Element): string {
  const dataId = el.getAttribute('data-id');
  if (dataId) return dataId;
  return el.getAttribute('id') || '';
}

export function getElementReadableLabel(el: Element, fallback: string): string {
  const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
  if (!text) return fallback;
  return text.length > 40 ? text.slice(0, 40) + '…' : text;
}

/**
 * Finds the edge label <g> associated with an edge id (Mermaid v11 puts edge id in class or data-id).
 */
function findEdgeLabelForPath(svg: SVGSVGElement, edgeId: string): Element | null {
  if (!edgeId) return null;
  const byAttr = svg.querySelector(`.edgeLabel [data-id="${CSS.escape(edgeId)}"]`);
  if (byAttr) return byAttr.closest('.edgeLabel') || byAttr;
  const allLabels = svg.querySelectorAll('.edgeLabel');
  for (const label of allLabels) {
    if (label.getAttribute('data-id') === edgeId) return label;
  }
  // Fallback: match by index in L_A_B_0 order vs edgeLabels if id starts with L_
  return null;
}

function cloneMarkerWithColor(svg: SVGSVGElement, markerUrl: string, color: string): string | null {
  const match = markerUrl.match(/url\((?:"|')?#([^)"']+)(?:"|')?\)/);
  if (!match) return null;
  const origId = match[1];
  const safeColor = color.replace(/[^a-zA-Z0-9]/g, '');
  const newId = `${origId}__ovr_${safeColor}`;
  if (svg.querySelector(`[id="${newId}"]`)) {
    return `url(#${newId})`;
  }
  const orig = svg.querySelector(`[id="${origId}"]`);
  if (!orig) return null;
  const clone = orig.cloneNode(true) as Element;
  clone.setAttribute('id', newId);
  clone.querySelectorAll('path, circle, polygon, rect, line').forEach((shape) => {
    const cls = shape.getAttribute('class') || '';
    if (shape.getAttribute('fill') && shape.getAttribute('fill') !== 'none') {
      shape.setAttribute('fill', color);
      (shape as HTMLElement).style.setProperty('fill', color, 'important');
    } else if (cls.includes('arrowMarkerPath')) {
      shape.setAttribute('fill', color);
      (shape as HTMLElement).style.setProperty('fill', color, 'important');
    }
    if (shape.getAttribute('stroke') && shape.getAttribute('stroke') !== 'none') {
      shape.setAttribute('stroke', color);
      (shape as HTMLElement).style.setProperty('stroke', color, 'important');
    }
  });
  orig.parentElement?.appendChild(clone);
  return `url(#${newId})`;
}

/**
 * Applies global style refinements and per-node/per-edge overrides directly onto a rendered SVG string.
 * Runs in DOM using DOMParser + XMLSerializer so live preview and export output stay 100% identical.
 */
export function postProcessSvg(
  rawSvg: string,
  style: StyleConfig,
  nodeOverrides: Record<string, NodeOverride>,
  edgeOverrides: Record<string, EdgeOverride>,
  selectedKey?: { kind: 'node' | 'edge'; id: string } | null
): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawSvg, 'image/svg+xml');
  const svg = doc.querySelector('svg');
  if (!svg) return rawSvg;

  // Ensure crisp explicit dimensions based on viewBox so offscreen rendering never shrinks
  const vbAttr = svg.getAttribute('viewBox');
  if (vbAttr) {
    const parts = vbAttr.trim().split(/\s+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      svg.setAttribute('width', `${Math.ceil(parts[2])}`);
      svg.setAttribute('height', `${Math.ceil(parts[3])}`);
      svg.style.maxWidth = 'none';
      svg.style.height = 'auto';
    }
  }

  const fontStack = buildFontStack(style.fontFamily);
  svg.style.fontFamily = fontStack;
  svg.style.background = 'transparent';

  // Ensure style tag overrides font/line cleanly inside standalone SVG as well
  const extraStyle = doc.createElementNS('http://www.w3.org/2000/svg', 'style');
  extraStyle.textContent = `
    text, tspan, foreignObject div, foreignObject span, foreignObject p {
      font-family: ${fontStack} !important;
      font-size: ${style.fontSize}px;
    }
    .nodeLabel, .label {
      color: ${style.nodeTextColor};
      fill: ${style.nodeTextColor};
    }
    .edgeLabel, .edgeLabel p, .edgeLabel span, .edgeLabel div {
      color: ${style.edgeLabelColor} !important;
      margin: 0 !important;
    }
    .edgeLabel foreignObject {
      overflow: visible !important;
    }
    .edgeLabel .labelBkg {
      background-color: ${style.edgeLabelBg} !important;
      border-radius: 4px !important;
      padding: 1px 6px !important;
      display: inline-block !important;
      line-height: 1.45 !important;
    }
    .edgeLabel span.edgeLabel, .edgeLabel p {
      background-color: transparent !important;
      padding: 0 !important;
      display: inline !important;
    }
    .edgeLabel rect {
      fill: ${style.edgeLabelBg} !important;
    }
    .nodeLabel p {
      margin: 0 !important;
    }
    .node foreignObject {
      overflow: visible !important;
    }
    .node .basic.label-container,
    .node > rect,
    .node > polygon,
    .node > circle,
    .node > ellipse,
    .node > path {
      stroke-width: ${style.nodeBorderWidth}px;
    }
    path.flowchart-link, .edgePath path.path, .transition {
      stroke-width: ${style.edgeWidth}px;
      stroke: ${style.edgeColor};
    }
    .marker, .arrowMarkerPath {
      fill: ${style.edgeColor};
      stroke: ${style.edgeColor};
    }
    .cluster rect {
      fill: ${style.clusterFill} !important;
      stroke: ${style.clusterBorder} !important;
      stroke-width: 1.4px !important;
      rx: ${Math.max(4, style.nodeRadius)}px;
      ry: ${Math.max(4, style.nodeRadius)}px;
    }
    .ms-selected-node > rect,
    .ms-selected-node > polygon,
    .ms-selected-node > circle,
    .ms-selected-node > ellipse,
    .ms-selected-node > path,
    .ms-selected-node .label-container {
      filter: drop-shadow(0 0 0 rgba(0,0,0,0)) drop-shadow(0 0 6px rgba(37,99,235,0.65));
    }
    .ms-selected-edge {
      filter: drop-shadow(0 0 4px rgba(37,99,235,0.75));
    }
  `;
  svg.appendChild(extraStyle);

  // Global node radius & diamond accent
  svg.querySelectorAll('g.node').forEach((node) => {
    const key = extractNodeKey(node);
    const rects = node.querySelectorAll('rect.basic.label-container, rect.label-container, :scope > rect');
    rects.forEach((r) => {
      if (style.look === 'classic') {
        r.setAttribute('rx', String(style.nodeRadius));
        r.setAttribute('ry', String(style.nodeRadius));
      }
      r.setAttribute('stroke-width', String(style.nodeBorderWidth));
    });

    // Diamond shapes get secondary accent fill/border by default
    const polygons = node.querySelectorAll('polygon.label-container, :scope > polygon');
    polygons.forEach((p) => {
      (p as SVGElement).style.setProperty('fill', style.diamondFill, 'important');
      (p as SVGElement).style.setProperty('stroke', style.diamondBorder, 'important');
      (p as SVGElement).style.setProperty('stroke-width', `${style.nodeBorderWidth}px`, 'important');
    });

    // Apply handDrawn rough.js stroke/fill safely if override exists
    const ovr = nodeOverrides[key];
    if (ovr) {
      const shapes = node.querySelectorAll('rect, polygon, circle, ellipse, path');
      shapes.forEach((s) => {
        const el = s as SVGElement;
        const fillAttr = el.getAttribute('fill');
        const strokeAttr = el.getAttribute('stroke');
        const isRoughFill = style.look === 'handDrawn' && fillAttr && fillAttr !== 'none';
        const isNormalShape = style.look !== 'handDrawn' || el.classList.contains('label-container');

        if (ovr.fill && (isNormalShape || isRoughFill)) {
          if (fillAttr !== 'none' || isNormalShape) {
            el.setAttribute('fill', ovr.fill);
            el.style.setProperty('fill', ovr.fill, 'important');
          }
        }
        if (ovr.stroke && (isNormalShape || (strokeAttr && strokeAttr !== 'none'))) {
          el.setAttribute('stroke', ovr.stroke);
          el.style.setProperty('stroke', ovr.stroke, 'important');
        }
        if (ovr.strokeWidth !== undefined) {
          el.setAttribute('stroke-width', String(ovr.strokeWidth));
          el.style.setProperty('stroke-width', `${ovr.strokeWidth}px`, 'important');
        }
        if (ovr.strokeStyle) {
          const dash = strokeDashArray(ovr.strokeStyle);
          el.setAttribute('stroke-dasharray', dash);
          el.style.setProperty('stroke-dasharray', dash, 'important');
        }
      });

      const textEls = node.querySelectorAll('text, tspan, foreignObject div, foreignObject span, foreignObject p');
      textEls.forEach((t) => {
        const el = t as HTMLElement | SVGElement;
        if (ovr.textColor) {
          el.style.setProperty('color', ovr.textColor, 'important');
          el.style.setProperty('fill', ovr.textColor, 'important');
        }
        if (ovr.bold !== undefined) {
          el.style.setProperty('font-weight', ovr.bold ? '700' : '400', 'important');
        }
        if (ovr.fontSize) {
          el.style.setProperty('font-size', `${ovr.fontSize}px`, 'important');
        }
      });
    }

    if (selectedKey?.kind === 'node' && selectedKey.id === key) {
      node.classList.add('ms-selected-node');
    }
  });

  // Edge styling + per-edge overrides + colored arrowhead cloning
  const edgePaths = svg.querySelectorAll('path.flowchart-link, .edgePath path.path, path.transition');
  edgePaths.forEach((edgeEl) => {
    const el = edgeEl as SVGPathElement;
    const key = extractEdgeKey(el);
    el.style.setProperty('stroke', style.edgeColor, 'important');
    el.style.setProperty('stroke-width', `${style.edgeWidth}px`, 'important');

    const ovr = edgeOverrides[key];
    if (ovr) {
      if (ovr.stroke) {
        el.setAttribute('stroke', ovr.stroke);
        el.style.setProperty('stroke', ovr.stroke, 'important');
        const mEnd = el.getAttribute('marker-end');
        if (mEnd) {
          const cloned = cloneMarkerWithColor(svg, mEnd, ovr.stroke);
          if (cloned) el.setAttribute('marker-end', cloned);
        }
        const mStart = el.getAttribute('marker-start');
        if (mStart) {
          const cloned = cloneMarkerWithColor(svg, mStart, ovr.stroke);
          if (cloned) el.setAttribute('marker-start', cloned);
        }
      }
      if (ovr.strokeWidth !== undefined) {
        el.style.setProperty('stroke-width', `${ovr.strokeWidth}px`, 'important');
      }
      if (ovr.strokeStyle) {
        const dash = strokeDashArray(ovr.strokeStyle);
        el.setAttribute('stroke-dasharray', dash);
        el.style.setProperty('stroke-dasharray', dash, 'important');
      }
      const labelGroup = findEdgeLabelForPath(svg, key);
      if (labelGroup) {
        if (ovr.labelColor) {
          labelGroup
            .querySelectorAll('text, tspan, span, p, div')
            .forEach((t) => {
              (t as HTMLElement).style.setProperty('color', ovr.labelColor!, 'important');
              (t as SVGElement).style.setProperty('fill', ovr.labelColor!, 'important');
            });
        }
        if (ovr.labelBg) {
          labelGroup
            .querySelectorAll('rect, .labelBkg')
            .forEach((b) => {
              (b as HTMLElement).style.setProperty('background-color', ovr.labelBg!, 'important');
              (b as SVGElement).style.setProperty('fill', ovr.labelBg!, 'important');
            });
        }
      }
    }

    if (selectedKey?.kind === 'edge' && selectedKey.id === key) {
      el.classList.add('ms-selected-edge');
    }
  });

  // Prevent fixed-size foreignObject from clipping edge labels or CJK descenders
  svg.querySelectorAll('foreignObject').forEach((fo) => {
    fo.setAttribute('overflow', 'visible');
  });

  const serializer = new XMLSerializer();
  return serializer.serializeToString(svg);
}

/**
 * Strips selection highlight classes before exporting.
 */
export function stripSelectionClasses(svgString: string): string {
  return svgString
    .replace(/\bms-selected-node\b/g, '')
    .replace(/\bms-selected-edge\b/g, '');
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Builds a complete standalone SVG (including background, title/subtitle, legend, watermark)
 * suitable for direct import into PowerPoint, Figma, Illustrator, or browsers.
 */
export function buildCompositeSvg(
  cleanSvg: string,
  style: StyleConfig,
  decorations: DecorationsConfig
): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(cleanSvg, 'image/svg+xml');
  const innerSvg = doc.querySelector('svg');
  if (!innerSvg) return cleanSvg;

  const vb = (innerSvg.getAttribute('viewBox') || '').trim().split(/\s+/).map(Number);
  const diagW = vb.length === 4 && vb[2] > 0 ? Math.ceil(vb[2]) : Math.ceil(Number(innerSvg.getAttribute('width')) || 800);
  const diagH = vb.length === 4 && vb[3] > 0 ? Math.ceil(vb[3]) : Math.ceil(Number(innerSvg.getAttribute('height')) || 400);

  const pad = style.padding;
  const hasTitle = decorations.showTitle && (decorations.title.trim() || decorations.subtitle.trim());
  const titleBlockH = hasTitle
    ? (decorations.title.trim() ? decorations.titleSize + 10 : 0) +
      (decorations.subtitle.trim() ? 22 : 0) +
      16
    : 0;

  const hasLegend = decorations.legendEnabled && decorations.legendItems.length > 0;
  const legendTopH = hasLegend && (decorations.legendPosition === 'top' || decorations.legendPosition === 'top-right') ? 40 : 0;
  const legendBottomH = hasLegend && (decorations.legendPosition === 'bottom' || decorations.legendPosition === 'bottom-right') ? 40 : 0;

  const totalW = diagW + pad * 2;
  const totalH = diagH + pad * 2 + titleBlockH + legendTopH + legendBottomH;
  const fontStack = escapeXml(buildFontStack(style.fontFamily));

  // Extract inner content + defs/styles of Mermaid SVG
  const innerViewBox = innerSvg.getAttribute('viewBox') || `0 0 ${diagW} ${diagH}`;
  const serializer = new XMLSerializer();
  const innerContent = Array.from(innerSvg.childNodes)
    .map((n) => serializer.serializeToString(n))
    .join('');

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" font-family="${fontStack}">`
  );

  // Background
  if (!style.transparentBg) {
    parts.push(
      `<rect x="0" y="0" width="${totalW}" height="${totalH}" rx="${style.frameRadius}" ry="${style.frameRadius}" fill="${escapeXml(style.backgroundColor)}"${
        style.frameBorder ? ` stroke="${escapeXml(style.frameBorderColor)}" stroke-width="1.5"` : ''
      } />`
    );
  } else if (style.frameBorder) {
    parts.push(
      `<rect x="0.75" y="0.75" width="${totalW - 1.5}" height="${totalH - 1.5}" rx="${style.frameRadius}" ry="${style.frameRadius}" fill="none" stroke="${escapeXml(style.frameBorderColor)}" stroke-width="1.5" />`
    );
  }

  // Watermark layer (behind content or tiled)
  if (decorations.watermarkEnabled && decorations.watermarkText.trim()) {
    const wmText = escapeXml(decorations.watermarkText.trim());
    const wmColor = escapeXml(decorations.watermarkColor);
    const wmOpacity = Math.max(0.02, Math.min(0.8, decorations.watermarkOpacity));
    const wmSize = decorations.watermarkSize;
    const wmAngle = decorations.watermarkAngle;
    if (decorations.watermarkMode === 'tiled') {
      const stepX = Math.max(220, wmText.length * wmSize * 1.15);
      const stepY = Math.max(130, wmSize * 6);
      parts.push(`<g opacity="${wmOpacity}" pointer-events="none">`);
      for (let y = -stepY; y < totalH + stepY; y += stepY) {
        for (let x = -stepX; x < totalW + stepX; x += stepX) {
          parts.push(
            `<text x="${x}" y="${y}" transform="rotate(${wmAngle} ${x} ${y})" fill="${wmColor}" font-size="${wmSize}" font-family="${fontStack}">${wmText}</text>`
          );
        }
      }
      parts.push(`</g>`);
    } else {
      parts.push(
        `<text x="${totalW - pad}" y="${totalH - 12}" text-anchor="end" opacity="${wmOpacity}" fill="${wmColor}" font-size="${wmSize}" font-family="${fontStack}">${wmText}</text>`
      );
    }
  }

  // Title block
  let cursorY = pad;
  if (hasTitle) {
    const anchor = decorations.titleAlign === 'center' ? 'middle' : decorations.titleAlign === 'right' ? 'end' : 'start';
    const tx = decorations.titleAlign === 'center' ? totalW / 2 : decorations.titleAlign === 'right' ? totalW - pad : pad;
    if (decorations.title.trim()) {
      cursorY += decorations.titleSize;
      parts.push(
        `<text x="${tx}" y="${cursorY}" text-anchor="${anchor}" fill="${escapeXml(decorations.titleColor)}" font-size="${decorations.titleSize}" font-weight="700" font-family="${fontStack}">${escapeXml(decorations.title.trim())}</text>`
      );
      cursorY += 10;
    }
    if (decorations.subtitle.trim()) {
      cursorY += 14;
      parts.push(
        `<text x="${tx}" y="${cursorY}" text-anchor="${anchor}" fill="${escapeXml(decorations.subtitleColor)}" font-size="13" font-family="${fontStack}">${escapeXml(decorations.subtitle.trim())}</text>`
      );
      cursorY += 8;
    }
    cursorY += 16;
  }

  const renderLegendRow = (yBase: number, rightAlign: boolean) => {
    const estWidth = decorations.legendItems.reduce((sum, item) => sum + item.label.length * 13 + 42, 0);
    let lx = rightAlign ? Math.max(pad, totalW - pad - estWidth) : pad;
    const ly = yBase + 16;
    parts.push(`<g font-family="${fontStack}" font-size="12">`);
    for (const item of decorations.legendItems) {
      const c = escapeXml(item.color);
      if (item.shape === 'line') {
        parts.push(`<line x1="${lx}" y1="${ly - 4}" x2="${lx + 18}" y2="${ly - 4}" stroke="${c}" stroke-width="3" stroke-linecap="round" />`);
      } else if (item.shape === 'circle') {
        parts.push(`<circle cx="${lx + 7}" cy="${ly - 4}" r="6" fill="${c}" />`);
      } else {
        parts.push(`<rect x="${lx}" y="${ly - 10}" width="14" height="12" rx="3" fill="${c}" />`);
      }
      parts.push(`<text x="${lx + 22}" y="${ly}" fill="${escapeXml(decorations.subtitleColor)}" font-size="12">${escapeXml(item.label)}</text>`);
      lx += item.label.length * 13 + 42;
    }
    parts.push(`</g>`);
  };

  if (legendTopH > 0) {
    renderLegendRow(cursorY, decorations.legendPosition === 'top-right');
    cursorY += legendTopH;
  }

  // Nested diagram SVG preserving exact viewBox and styles
  parts.push(
    `<svg x="${pad}" y="${cursorY}" width="${diagW}" height="${diagH}" viewBox="${innerViewBox}" overflow="visible">`
  );
  parts.push(innerContent);
  parts.push(`</svg>`);

  if (legendBottomH > 0) {
    renderLegendRow(cursorY + diagH + 10, decorations.legendPosition === 'bottom-right');
  }

  parts.push(`</svg>`);
  return parts.join('\n');
}
