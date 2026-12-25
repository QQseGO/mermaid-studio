import { useState } from 'react';
import {
  Palette,
  Sliders,
  Download,
  Copy,
  Plus,
  Trash2,
  RotateCcw,
  BookmarkPlus,
  FileUp,
  FileDown,
  Loader2,
} from 'lucide-react';
import {
  BUILT_IN_PRESETS,
  QUICK_EDGE_SWATCHES,
  QUICK_NODE_SWATCHES,
} from '../presets';
import type {
  BuiltInPreset,
  CustomPreset,
  DecorationsConfig,
  EdgeCurve,
  EdgeOverride,
  ExportFormat,
  ExportOptions,
  LegendShape,
  NodeOverride,
  SelectedElement,
  StrokeStyle,
  StyleConfig,
} from '../types';

function ColorField({
  value,
  onChange,
  title,
}: {
  value: string;
  onChange: (hex: string) => void;
  title?: string;
}) {
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#000000';
  return (
    <div className="color-field" title={title}>
      <input type="color" value={safeColor} onChange={(e) => onChange(e.target.value)} />
      <input
        className="color-hex"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={9}
      />
    </div>
  );
}

interface StylePanelProps {
  width: number;
  activeTab: 'style' | 'customize' | 'export';
  onChangeTab: (tab: 'style' | 'customize' | 'export') => void;
  style: StyleConfig;
  fonts: string[];
  decorations: DecorationsConfig;
  nodeOverrides: Record<string, NodeOverride>;
  edgeOverrides: Record<string, EdgeOverride>;
  selected: SelectedElement | null;
  customPresets: CustomPreset[];
  exportOptions: ExportOptions;
  measuredSize: { width: number; height: number };
  exporting: boolean;
  copying: boolean;
  onApplyBuiltInPreset: (preset: BuiltInPreset) => void;
  onUpdateStyle: (patch: Partial<StyleConfig>) => void;
  onUpdateDecorations: (patch: Partial<DecorationsConfig>) => void;
  onUpdateNodeOverride: (id: string, patch: Partial<NodeOverride>) => void;
  onRemoveNodeOverride: (id: string) => void;
  onUpdateEdgeOverride: (id: string, patch: Partial<EdgeOverride>) => void;
  onRemoveEdgeOverride: (id: string) => void;
  onClearAllOverrides: () => void;
  onSelectElement: (el: SelectedElement | null) => void;
  onSaveCustomPreset: (name: string) => void;
  onApplyCustomPreset: (preset: CustomPreset) => void;
  onDeleteCustomPreset: (id: string) => void;
  onImportPresetJson: () => void;
  onExportPresetJson: () => void;
  onUpdateExportOptions: (patch: Partial<ExportOptions>) => void;
  onExport: (format?: ExportFormat) => void;
  onCopyPng: () => void;
}

export function StylePanel({
  width,
  activeTab,
  onChangeTab,
  style,
  fonts,
  decorations,
  nodeOverrides,
  edgeOverrides,
  selected,
  customPresets,
  exportOptions,
  measuredSize,
  exporting,
  copying,
  onApplyBuiltInPreset,
  onUpdateStyle,
  onUpdateDecorations,
  onUpdateNodeOverride,
  onRemoveNodeOverride,
  onUpdateEdgeOverride,
  onRemoveEdgeOverride,
  onClearAllOverrides,
  onSelectElement,
  onSaveCustomPreset,
  onApplyCustomPreset,
  onDeleteCustomPreset,
  onImportPresetJson,
  onExportPresetJson,
  onUpdateExportOptions,
  onExport,
  onCopyPng,
}: StylePanelProps) {
  const [newPresetName, setNewPresetName] = useState('');

  const overrideCount = Object.keys(nodeOverrides).length + Object.keys(edgeOverrides).length;
  const activeNodeOvr = selected?.kind === 'node' ? nodeOverrides[selected.id] : undefined;
  const activeEdgeOvr = selected?.kind === 'edge' ? edgeOverrides[selected.id] : undefined;

  const estW = Math.round(measuredSize.width * exportOptions.scale);
  const estH = Math.round(measuredSize.height * exportOptions.scale);
  const pdfWmm = ((measuredSize.width / 96) * 25.4).toFixed(0);
  const pdfHmm = ((measuredSize.height / 96) * 25.4).toFixed(0);

  const handleSavePreset = () => {
    const name = newPresetName.trim() || `我的样式 ${customPresets.length + 1}`;
    onSaveCustomPreset(name);
    setNewPresetName('');
  };

  return (
    <aside className="pane-style" style={{ width, flexShrink: 0 }}>
      <div className="tabs">
        <button
          className={`tab-btn ${activeTab === 'style' ? 'active' : ''}`}
          onClick={() => onChangeTab('style')}
        >
          <Palette size={13} />
          样式
        </button>
        <button
          className={`tab-btn ${activeTab === 'customize' ? 'active' : ''}`}
          onClick={() => onChangeTab('customize')}
        >
          <Sliders size={13} />
          定制
          {overrideCount > 0 && <span className="badge-count">{overrideCount}</span>}
        </button>
        <button
          className={`tab-btn ${activeTab === 'export' ? 'active' : ''}`}
          onClick={() => onChangeTab('export')}
        >
          <Download size={13} />
          导出
        </button>
      </div>

      <div className="style-scroll">
        {activeTab === 'style' && (
          <>
            <div className="section">
              <div className="section-title">内置主题预设</div>
              <div className="preset-grid">
                {BUILT_IN_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    className={`preset-card ${style.presetId === p.id ? 'active' : ''}`}
                    onClick={() => onApplyBuiltInPreset(p)}
                  >
                    <div className="preset-swatches">
                      {p.swatch.map((c, idx) => (
                        <span key={idx} className="preset-dot" style={{ background: c }} />
                      ))}
                    </div>
                    <div className="preset-name">{p.name}</div>
                    <div className="preset-desc">{p.description}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="section">
              <div className="section-title">风格与方向</div>
              <div className="field-row">
                <span className="field-label">渲染风格</span>
                <div className="seg-group" style={{ width: 156 }}>
                  <button
                    className={`seg-btn ${style.look === 'classic' ? 'active' : ''}`}
                    onClick={() => onUpdateStyle({ look: 'classic' })}
                  >
                    经典矢量
                  </button>
                  <button
                    className={`seg-btn ${style.look === 'handDrawn' ? 'active' : ''}`}
                    onClick={() => onUpdateStyle({ look: 'handDrawn' })}
                  >
                    手绘草稿
                  </button>
                </div>
              </div>
              <div className="field-col">
                <span className="field-label">流程图方向（不改动源代码）</span>
                <div className="seg-group">
                  {(
                    [
                      ['auto', '自动'],
                      ['LR', 'LR'],
                      ['RL', 'RL'],
                      ['TD', 'TD'],
                      ['BT', 'BT'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      className={`seg-btn ${style.direction === val ? 'active' : ''}`}
                      onClick={() => onUpdateStyle({ direction: val })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="section">
              <div className="section-title">字体与排版</div>
              <div className="field-col">
                <span className="field-label">字体（已自动读取本机中英文字体）</span>
                <select
                  className="select"
                  value={style.fontFamily}
                  onChange={(e) => onUpdateStyle({ fontFamily: e.target.value })}
                >
                  {!fonts.includes(style.fontFamily) && (
                    <option value={style.fontFamily}>{style.fontFamily}</option>
                  )}
                  {fonts.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div className="range-row">
                <div className="field-row">
                  <span className="field-label">字号</span>
                  <span className="field-value">{style.fontSize} px</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={24}
                  step={1}
                  value={style.fontSize}
                  onChange={(e) => onUpdateStyle({ fontSize: Number(e.target.value) })}
                />
              </div>
            </div>

            <div className="section">
              <div className="section-title">节点与判断框</div>
              <div className="field-grid-2">
                <div className="field-col">
                  <span className="field-label">节点填充</span>
                  <ColorField value={style.nodeFill} onChange={(v) => onUpdateStyle({ nodeFill: v })} />
                </div>
                <div className="field-col">
                  <span className="field-label">节点边框</span>
                  <ColorField value={style.nodeBorder} onChange={(v) => onUpdateStyle({ nodeBorder: v })} />
                </div>
                <div className="field-col">
                  <span className="field-label">文字颜色</span>
                  <ColorField value={style.nodeTextColor} onChange={(v) => onUpdateStyle({ nodeTextColor: v })} />
                </div>
                <div className="field-col">
                  <span className="field-label">菱形填充</span>
                  <ColorField value={style.diamondFill} onChange={(v) => onUpdateStyle({ diamondFill: v })} />
                </div>
              </div>
              <div className="field-col">
                <span className="field-label">菱形边框</span>
                <ColorField value={style.diamondBorder} onChange={(v) => onUpdateStyle({ diamondBorder: v })} />
              </div>
              <div className="field-grid-2">
                <div className="range-row">
                  <div className="field-row">
                    <span className="field-label">边框粗细</span>
                    <span className="field-value">{style.nodeBorderWidth}px</span>
                  </div>
                  <input
                    type="range"
                    min={0.8}
                    max={4}
                    step={0.1}
                    value={style.nodeBorderWidth}
                    onChange={(e) => onUpdateStyle({ nodeBorderWidth: Number(e.target.value) })}
                  />
                </div>
                <div className="range-row">
                  <div className="field-row">
                    <span className="field-label">圆角</span>
                    <span className="field-value">{style.nodeRadius}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    step={1}
                    value={style.nodeRadius}
                    onChange={(e) => onUpdateStyle({ nodeRadius: Number(e.target.value) })}
                  />
                </div>
              </div>
            </div>

            <div className="section">
              <div className="section-title">连线与标签</div>
              <div className="field-col">
                <span className="field-label">连线曲直</span>
                <select
                  className="select"
                  value={style.edgeCurve}
                  onChange={(e) => onUpdateStyle({ edgeCurve: e.target.value as EdgeCurve })}
                >
                  <option value="basis">平滑曲线 (Basis)</option>
                  <option value="monotoneX">单调曲线 (MonotoneX)</option>
                  <option value="catmullRom">柔顺曲线 (CatmullRom)</option>
                  <option value="linear">直线折线 (Linear)</option>
                  <option value="stepBefore">直角折线前拐 (StepBefore)</option>
                  <option value="stepAfter">直角折线后拐 (StepAfter)</option>
                </select>
              </div>
              <div className="field-grid-2">
                <div className="field-col">
                  <span className="field-label">连线颜色</span>
                  <ColorField value={style.edgeColor} onChange={(v) => onUpdateStyle({ edgeColor: v })} />
                </div>
                <div className="field-col">
                  <span className="field-label">标签文字</span>
                  <ColorField value={style.edgeLabelColor} onChange={(v) => onUpdateStyle({ edgeLabelColor: v })} />
                </div>
                <div className="field-col">
                  <span className="field-label">标签底色</span>
                  <ColorField value={style.edgeLabelBg} onChange={(v) => onUpdateStyle({ edgeLabelBg: v })} />
                </div>
                <div className="range-row">
                  <div className="field-row">
                    <span className="field-label">连线粗细</span>
                    <span className="field-value">{style.edgeWidth}px</span>
                  </div>
                  <input
                    type="range"
                    min={0.8}
                    max={4.5}
                    step={0.1}
                    value={style.edgeWidth}
                    onChange={(e) => onUpdateStyle({ edgeWidth: Number(e.target.value) })}
                  />
                </div>
              </div>
            </div>

            <div className="section">
              <div className="section-title">间距与画布背景</div>
              <div className="range-row">
                <div className="field-row">
                  <span className="field-label">节点间距 (nodeSpacing)</span>
                  <span className="field-value">{style.nodeSpacing} px</span>
                </div>
                <input
                  type="range"
                  min={16}
                  max={120}
                  step={2}
                  value={style.nodeSpacing}
                  onChange={(e) => onUpdateStyle({ nodeSpacing: Number(e.target.value) })}
                />
              </div>
              <div className="range-row">
                <div className="field-row">
                  <span className="field-label">层级间距 (rankSpacing)</span>
                  <span className="field-value">{style.rankSpacing} px</span>
                </div>
                <input
                  type="range"
                  min={24}
                  max={160}
                  step={2}
                  value={style.rankSpacing}
                  onChange={(e) => onUpdateStyle({ rankSpacing: Number(e.target.value) })}
                />
              </div>
              <div className="range-row">
                <div className="field-row">
                  <span className="field-label">画布留白边距</span>
                  <span className="field-value">{style.padding} px</span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={120}
                  step={2}
                  value={style.padding}
                  onChange={(e) => onUpdateStyle({ padding: Number(e.target.value) })}
                />
              </div>
              <label className="switch-row">
                <span className="field-label">透明背景（PNG/WebP/SVG 生效）</span>
                <input
                  type="checkbox"
                  checked={style.transparentBg}
                  onChange={(e) => onUpdateStyle({ transparentBg: e.target.checked })}
                />
              </label>
              <div className="field-grid-2">
                <div className="field-col">
                  <span className="field-label">画布底色</span>
                  <ColorField
                    value={style.backgroundColor}
                    onChange={(v) => onUpdateStyle({ backgroundColor: v })}
                  />
                </div>
                <div className="range-row">
                  <div className="field-row">
                    <span className="field-label">画布圆角</span>
                    <span className="field-value">{style.frameRadius}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={28}
                    step={1}
                    value={style.frameRadius}
                    onChange={(e) => onUpdateStyle({ frameRadius: Number(e.target.value) })}
                  />
                </div>
              </div>
              <label className="switch-row">
                <span className="field-label">显示外框描边</span>
                <input
                  type="checkbox"
                  checked={style.frameBorder}
                  onChange={(e) => onUpdateStyle({ frameBorder: e.target.checked })}
                />
              </label>
              {style.frameBorder && (
                <div className="field-col">
                  <span className="field-label">外框颜色</span>
                  <ColorField
                    value={style.frameBorderColor}
                    onChange={(v) => onUpdateStyle({ frameBorderColor: v })}
                  />
                </div>
              )}
              <div className="field-grid-2">
                <div className="field-col">
                  <span className="field-label">分组底色</span>
                  <ColorField value={style.clusterFill} onChange={(v) => onUpdateStyle({ clusterFill: v })} />
                </div>
                <div className="field-col">
                  <span className="field-label">分组边框</span>
                  <ColorField value={style.clusterBorder} onChange={(v) => onUpdateStyle({ clusterBorder: v })} />
                </div>
              </div>
            </div>
          </>
        )}

        {activeTab === 'customize' && (
          <>
            <div className="section">
              <div className="section-title">
                <span>单元素定制（节点 / 连线）</span>
                {overrideCount > 0 && (
                  <button className="btn btn-sm btn-danger-ghost" onClick={onClearAllOverrides}>
                    清空全部
                  </button>
                )}
              </div>

              {!selected && (
                <div className="empty-hint">
                  在中间预览画布中<strong>直接点击任意节点或箭头连线</strong>，即可单独修改它的颜色、粗细、虚实线和字重（例如把高风险节点标红、未通过分支标橙）。
                </div>
              )}

              {selected?.kind === 'node' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                  <div className="field-row">
                    <span className="field-label" style={{ fontWeight: 600, color: '#1e3a8a', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      节点：{selected.label}
                    </span>
                    {activeNodeOvr && (
                      <button
                        className="btn btn-sm btn-danger-ghost"
                        onClick={() => onRemoveNodeOverride(selected.id)}
                        title="恢复默认样式"
                      >
                        <RotateCcw size={11} /> 重置
                      </button>
                    )}
                  </div>
                  <div className="chip-row">
                    {QUICK_NODE_SWATCHES.map((sw) => (
                      <button
                        key={sw.name}
                        className="swatch-chip"
                        onClick={() =>
                          onUpdateNodeOverride(selected.id, {
                            label: selected.label,
                            fill: sw.fill,
                            stroke: sw.stroke,
                            textColor: sw.textColor,
                          })
                        }
                      >
                        <span className="swatch-dot" style={{ background: sw.stroke }} />
                        {sw.name}
                      </button>
                    ))}
                  </div>
                  <div className="field-grid-2">
                    <div className="field-col">
                      <span className="field-label">填充色</span>
                      <ColorField
                        value={activeNodeOvr?.fill || style.nodeFill}
                        onChange={(v) => onUpdateNodeOverride(selected.id, { label: selected.label, fill: v })}
                      />
                    </div>
                    <div className="field-col">
                      <span className="field-label">边框色</span>
                      <ColorField
                        value={activeNodeOvr?.stroke || style.nodeBorder}
                        onChange={(v) => onUpdateNodeOverride(selected.id, { label: selected.label, stroke: v })}
                      />
                    </div>
                    <div className="field-col">
                      <span className="field-label">文字色</span>
                      <ColorField
                        value={activeNodeOvr?.textColor || style.nodeTextColor}
                        onChange={(v) => onUpdateNodeOverride(selected.id, { label: selected.label, textColor: v })}
                      />
                    </div>
                    <div className="field-col">
                      <span className="field-label">边框线型</span>
                      <select
                        className="select"
                        value={activeNodeOvr?.strokeStyle || 'solid'}
                        onChange={(e) =>
                          onUpdateNodeOverride(selected.id, {
                            label: selected.label,
                            strokeStyle: e.target.value as StrokeStyle,
                          })
                        }
                      >
                        <option value="solid">实线</option>
                        <option value="dashed">虚线</option>
                        <option value="dotted">点线</option>
                      </select>
                    </div>
                  </div>
                  <div className="field-grid-2">
                    <div className="range-row">
                      <div className="field-row">
                        <span className="field-label">描边粗细</span>
                        <span className="field-value">{activeNodeOvr?.strokeWidth ?? style.nodeBorderWidth}px</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={5}
                        step={0.2}
                        value={activeNodeOvr?.strokeWidth ?? style.nodeBorderWidth}
                        onChange={(e) =>
                          onUpdateNodeOverride(selected.id, {
                            label: selected.label,
                            strokeWidth: Number(e.target.value),
                          })
                        }
                      />
                    </div>
                    <div className="range-row">
                      <div className="field-row">
                        <span className="field-label">节点字号</span>
                        <span className="field-value">{activeNodeOvr?.fontSize ?? style.fontSize}px</span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={26}
                        step={1}
                        value={activeNodeOvr?.fontSize ?? style.fontSize}
                        onChange={(e) =>
                          onUpdateNodeOverride(selected.id, {
                            label: selected.label,
                            fontSize: Number(e.target.value),
                          })
                        }
                      />
                    </div>
                  </div>
                  <label className="switch-row">
                    <span className="field-label">文字加粗</span>
                    <input
                      type="checkbox"
                      checked={Boolean(activeNodeOvr?.bold)}
                      onChange={(e) =>
                        onUpdateNodeOverride(selected.id, { label: selected.label, bold: e.target.checked })
                      }
                    />
                  </label>
                </div>
              )}

              {selected?.kind === 'edge' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                  <div className="field-row">
                    <span className="field-label" style={{ fontWeight: 600, color: '#1e3a8a' }}>
                      {selected.label}
                    </span>
                    {activeEdgeOvr && (
                      <button
                        className="btn btn-sm btn-danger-ghost"
                        onClick={() => onRemoveEdgeOverride(selected.id)}
                      >
                        <RotateCcw size={11} /> 重置
                      </button>
                    )}
                  </div>
                  <div className="chip-row">
                    {QUICK_EDGE_SWATCHES.map((sw) => (
                      <button
                        key={sw.name}
                        className="swatch-chip"
                        onClick={() =>
                          onUpdateEdgeOverride(selected.id, {
                            label: selected.label,
                            stroke: sw.stroke,
                            labelColor: sw.stroke,
                          })
                        }
                      >
                        <span className="swatch-dot" style={{ background: sw.stroke }} />
                        {sw.name}
                      </button>
                    ))}
                  </div>
                  <div className="field-grid-2">
                    <div className="field-col">
                      <span className="field-label">线条颜色</span>
                      <ColorField
                        value={activeEdgeOvr?.stroke || style.edgeColor}
                        onChange={(v) => onUpdateEdgeOverride(selected.id, { label: selected.label, stroke: v })}
                      />
                    </div>
                    <div className="field-col">
                      <span className="field-label">线型</span>
                      <select
                        className="select"
                        value={activeEdgeOvr?.strokeStyle || 'solid'}
                        onChange={(e) =>
                          onUpdateEdgeOverride(selected.id, {
                            label: selected.label,
                            strokeStyle: e.target.value as StrokeStyle,
                          })
                        }
                      >
                        <option value="solid">实线</option>
                        <option value="dashed">虚线</option>
                        <option value="dotted">点线</option>
                      </select>
                    </div>
                    <div className="field-col">
                      <span className="field-label">标签文字色</span>
                      <ColorField
                        value={activeEdgeOvr?.labelColor || style.edgeLabelColor}
                        onChange={(v) => onUpdateEdgeOverride(selected.id, { label: selected.label, labelColor: v })}
                      />
                    </div>
                    <div className="field-col">
                      <span className="field-label">标签底色</span>
                      <ColorField
                        value={activeEdgeOvr?.labelBg || style.edgeLabelBg}
                        onChange={(v) => onUpdateEdgeOverride(selected.id, { label: selected.label, labelBg: v })}
                      />
                    </div>
                  </div>
                  <div className="range-row">
                    <div className="field-row">
                      <span className="field-label">连线粗细</span>
                      <span className="field-value">{activeEdgeOvr?.strokeWidth ?? style.edgeWidth}px</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={6}
                      step={0.2}
                      value={activeEdgeOvr?.strokeWidth ?? style.edgeWidth}
                      onChange={(e) =>
                        onUpdateEdgeOverride(selected.id, {
                          label: selected.label,
                          strokeWidth: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                </div>
              )}

              {overrideCount > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, borderTop: '1px solid #f1f5f9', paddingTop: 8 }}>
                  <span className="field-value">已定制元素（点击定位）：</span>
                  {Object.values(nodeOverrides).map((ovr) => (
                    <div key={`n-${ovr.id}`} className="custom-preset-row">
                      <button
                        className="btn btn-sm"
                        style={{ border: 'none', background: 'transparent', padding: '0 2px', flex: 1, justifyContent: 'flex-start', overflow: 'hidden' }}
                        onClick={() => onSelectElement({ kind: 'node', id: ovr.id, label: ovr.label || ovr.id })}
                      >
                        <span className="swatch-dot" style={{ background: ovr.stroke || ovr.fill || style.nodeBorder }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {ovr.label || ovr.id}
                        </span>
                      </button>
                      <button
                        className="btn btn-icon btn-sm btn-danger-ghost"
                        onClick={() => onRemoveNodeOverride(ovr.id)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                  {Object.values(edgeOverrides).map((ovr) => (
                    <div key={`e-${ovr.id}`} className="custom-preset-row">
                      <button
                        className="btn btn-sm"
                        style={{ border: 'none', background: 'transparent', padding: '0 2px', flex: 1, justifyContent: 'flex-start' }}
                        onClick={() => onSelectElement({ kind: 'edge', id: ovr.id, label: ovr.label || ovr.id })}
                      >
                        <span className="swatch-dot" style={{ background: ovr.stroke || style.edgeColor }} />
                        <span>{ovr.label || ovr.id}</span>
                      </button>
                      <button
                        className="btn btn-icon btn-sm btn-danger-ghost"
                        onClick={() => onRemoveEdgeOverride(ovr.id)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="section">
              <label className="switch-row section-title">
                <span>标题与副标题</span>
                <input
                  type="checkbox"
                  checked={decorations.showTitle}
                  onChange={(e) => onUpdateDecorations({ showTitle: e.target.checked })}
                />
              </label>
              {decorations.showTitle && (
                <>
                  <input
                    className="input"
                    placeholder="主标题"
                    value={decorations.title}
                    onChange={(e) => onUpdateDecorations({ title: e.target.value })}
                  />
                  <input
                    className="input"
                    placeholder="副标题（可选）"
                    value={decorations.subtitle}
                    onChange={(e) => onUpdateDecorations({ subtitle: e.target.value })}
                  />
                  <div className="field-row">
                    <span className="field-label">对齐</span>
                    <div className="seg-group" style={{ width: 140 }}>
                      {(
                        [
                          ['left', '左'],
                          ['center', '中'],
                          ['right', '右'],
                        ] as const
                      ).map(([v, label]) => (
                        <button
                          key={v}
                          className={`seg-btn ${decorations.titleAlign === v ? 'active' : ''}`}
                          onClick={() => onUpdateDecorations({ titleAlign: v })}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="range-row">
                    <div className="field-row">
                      <span className="field-label">标题字号</span>
                      <span className="field-value">{decorations.titleSize} px</span>
                    </div>
                    <input
                      type="range"
                      min={14}
                      max={40}
                      step={1}
                      value={decorations.titleSize}
                      onChange={(e) => onUpdateDecorations({ titleSize: Number(e.target.value) })}
                    />
                  </div>
                  <div className="field-grid-2">
                    <div className="field-col">
                      <span className="field-label">标题色</span>
                      <ColorField
                        value={decorations.titleColor}
                        onChange={(v) => onUpdateDecorations({ titleColor: v })}
                      />
                    </div>
                    <div className="field-col">
                      <span className="field-label">副标题色</span>
                      <ColorField
                        value={decorations.subtitleColor}
                        onChange={(v) => onUpdateDecorations({ subtitleColor: v })}
                      />
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="section">
              <label className="switch-row section-title">
                <span>图例</span>
                <input
                  type="checkbox"
                  checked={decorations.legendEnabled}
                  onChange={(e) => onUpdateDecorations({ legendEnabled: e.target.checked })}
                />
              </label>
              {decorations.legendEnabled && (
                <>
                  <div className="field-row">
                    <span className="field-label">位置</span>
                    <select
                      className="select"
                      style={{ width: 132 }}
                      value={decorations.legendPosition}
                      onChange={(e) =>
                        onUpdateDecorations({
                          legendPosition: e.target.value as DecorationsConfig['legendPosition'],
                        })
                      }
                    >
                      <option value="bottom">底部左对齐</option>
                      <option value="bottom-right">底部右对齐</option>
                      <option value="top">顶部左对齐</option>
                      <option value="top-right">顶部右对齐</option>
                    </select>
                  </div>
                  {decorations.legendItems.map((item) => (
                    <div key={item.id} className="legend-item-row">
                      <input
                        type="color"
                        className="legend-color-mini"
                        value={item.color}
                        onChange={(e) =>
                          onUpdateDecorations({
                            legendItems: decorations.legendItems.map((it) =>
                              it.id === item.id ? { ...it, color: e.target.value } : it
                            ),
                          })
                        }
                      />
                      <select
                        className="select"
                        style={{ height: 26, padding: '0 4px', fontSize: 11 }}
                        value={item.shape}
                        onChange={(e) =>
                          onUpdateDecorations({
                            legendItems: decorations.legendItems.map((it) =>
                              it.id === item.id ? { ...it, shape: e.target.value as LegendShape } : it
                            ),
                          })
                        }
                      >
                        <option value="box">方块</option>
                        <option value="circle">圆点</option>
                        <option value="line">线条</option>
                      </select>
                      <input
                        className="input"
                        style={{ height: 26, fontSize: 11.5 }}
                        value={item.label}
                        onChange={(e) =>
                          onUpdateDecorations({
                            legendItems: decorations.legendItems.map((it) =>
                              it.id === item.id ? { ...it, label: e.target.value } : it
                            ),
                          })
                        }
                      />
                      <button
                        className="btn btn-icon btn-sm btn-danger-ghost"
                        onClick={() =>
                          onUpdateDecorations({
                            legendItems: decorations.legendItems.filter((it) => it.id !== item.id),
                          })
                        }
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      onUpdateDecorations({
                        legendItems: [
                          ...decorations.legendItems,
                          {
                            id: `leg-${Date.now()}`,
                            color: '#2563eb',
                            label: '新图例项',
                            shape: 'box',
                          },
                        ],
                      })
                    }
                  >
                    <Plus size={12} /> 添加图例项
                  </button>
                </>
              )}
            </div>

            <div className="section">
              <label className="switch-row section-title">
                <span>水印</span>
                <input
                  type="checkbox"
                  checked={decorations.watermarkEnabled}
                  onChange={(e) => onUpdateDecorations({ watermarkEnabled: e.target.checked })}
                />
              </label>
              {decorations.watermarkEnabled && (
                <>
                  <input
                    className="input"
                    placeholder="水印文字"
                    value={decorations.watermarkText}
                    onChange={(e) => onUpdateDecorations({ watermarkText: e.target.value })}
                  />
                  <div className="field-row">
                    <span className="field-label">模式</span>
                    <div className="seg-group" style={{ width: 136 }}>
                      <button
                        className={`seg-btn ${decorations.watermarkMode === 'tiled' ? 'active' : ''}`}
                        onClick={() => onUpdateDecorations({ watermarkMode: 'tiled' })}
                      >
                        平铺
                      </button>
                      <button
                        className={`seg-btn ${decorations.watermarkMode === 'corner' ? 'active' : ''}`}
                        onClick={() => onUpdateDecorations({ watermarkMode: 'corner' })}
                      >
                        右下角
                      </button>
                    </div>
                  </div>
                  <div className="field-grid-2">
                    <div className="field-col">
                      <span className="field-label">颜色</span>
                      <ColorField
                        value={decorations.watermarkColor}
                        onChange={(v) => onUpdateDecorations({ watermarkColor: v })}
                      />
                    </div>
                    <div className="range-row">
                      <div className="field-row">
                        <span className="field-label">字号</span>
                        <span className="field-value">{decorations.watermarkSize}px</span>
                      </div>
                      <input
                        type="range"
                        min={12}
                        max={42}
                        step={1}
                        value={decorations.watermarkSize}
                        onChange={(e) => onUpdateDecorations({ watermarkSize: Number(e.target.value) })}
                      />
                    </div>
                  </div>
                  <div className="range-row">
                    <div className="field-row">
                      <span className="field-label">透明度</span>
                      <span className="field-value">{Math.round(decorations.watermarkOpacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.03}
                      max={0.5}
                      step={0.01}
                      value={decorations.watermarkOpacity}
                      onChange={(e) => onUpdateDecorations({ watermarkOpacity: Number(e.target.value) })}
                    />
                  </div>
                  {decorations.watermarkMode === 'tiled' && (
                    <div className="range-row">
                      <div className="field-row">
                        <span className="field-label">倾斜角度</span>
                        <span className="field-value">{decorations.watermarkAngle}°</span>
                      </div>
                      <input
                        type="range"
                        min={-45}
                        max={45}
                        step={1}
                        value={decorations.watermarkAngle}
                        onChange={(e) => onUpdateDecorations({ watermarkAngle: Number(e.target.value) })}
                      />
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="section">
              <div className="section-title">
                <span>自定义预设</span>
                <div className="topbar-group">
                  <button className="btn btn-icon btn-sm" title="导入预设 JSON" onClick={onImportPresetJson}>
                    <FileUp size={12} />
                  </button>
                  <button className="btn btn-icon btn-sm" title="导出预设 JSON" onClick={onExportPresetJson}>
                    <FileDown size={12} />
                  </button>
                </div>
              </div>
              <div className="field-row">
                <input
                  className="input"
                  placeholder="预设名称，如「组内周报蓝」"
                  value={newPresetName}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSavePreset();
                  }}
                />
                <button className="btn btn-soft" onClick={handleSavePreset} title="保存当前样式为预设">
                  <BookmarkPlus size={13} />
                  保存
                </button>
              </div>
              {customPresets.length === 0 ? (
                <div className="empty-hint">把常用的配色、字体、标题/图例样式存成预设，下次一键套用。</div>
              ) : (
                customPresets.map((cp) => (
                  <div key={cp.id} className="custom-preset-row">
                    <span className="swatch-dot" style={{ background: cp.style.nodeBorder }} />
                    <span
                      style={{
                        flex: 1,
                        fontSize: 12,
                        fontWeight: 500,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        cursor: 'pointer',
                      }}
                      onClick={() => onApplyCustomPreset(cp)}
                    >
                      {cp.name}
                    </span>
                    <button className="btn btn-sm" onClick={() => onApplyCustomPreset(cp)}>
                      应用
                    </button>
                    <button
                      className="btn btn-icon btn-sm btn-danger-ghost"
                      onClick={() => onDeleteCustomPreset(cp.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {activeTab === 'export' && (
          <>
            <div className="section">
              <div className="section-title">导出格式</div>
              <div className="format-grid">
                {(['pdf', 'png', 'jpg', 'webp', 'svg'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    className={`format-card ${exportOptions.format === fmt ? 'active' : ''}`}
                    onClick={() => onUpdateExportOptions({ format: fmt })}
                  >
                    {fmt.toUpperCase()}
                  </button>
                ))}
              </div>

              <div className="field-col">
                <span className="field-label">默认文件名</span>
                <input
                  className="input"
                  value={exportOptions.fileName}
                  onChange={(e) => onUpdateExportOptions({ fileName: e.target.value })}
                  placeholder="mermaid-diagram"
                />
              </div>

              {exportOptions.format === 'pdf' && (
                <div className="info-box">
                  <strong>自适应画布单页 · 真矢量 PDF</strong>
                  <br />
                  页面尺寸自动跟随图表宽高（含标题/图例/水印/边距）：约{' '}
                  <strong>
                    {measuredSize.width} × {measuredSize.height} px
                  </strong>{' '}
                  （{pdfWmm} × {pdfHmm} mm）。文字可选中，无限放大不糊。
                </div>
              )}

              {(exportOptions.format === 'png' ||
                exportOptions.format === 'jpg' ||
                exportOptions.format === 'webp') && (
                <>
                  <div className="field-col">
                    <span className="field-label">清晰度倍率</span>
                    <div className="seg-group">
                      {[1, 2, 3, 4].map((s) => (
                        <button
                          key={s}
                          className={`seg-btn ${exportOptions.scale === s ? 'active' : ''}`}
                          onClick={() => onUpdateExportOptions({ scale: s })}
                        >
                          {s}x
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="info-box">
                    预计输出尺寸：<strong>{estW} × {estH} px</strong>
                    {Math.max(estW, estH) > 16000 && (
                      <div style={{ color: '#b45309', marginTop: 4 }}>
                        超出 Chromium 单边 16000px 上限，导出时会自动等比降倍率以防空白。
                      </div>
                    )}
                  </div>
                </>
              )}

              {(exportOptions.format === 'jpg' || exportOptions.format === 'webp') && (
                <div className="range-row">
                  <div className="field-row">
                    <span className="field-label">图像质量</span>
                    <span className="field-value">{exportOptions.quality}%</span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={100}
                    step={1}
                    value={exportOptions.quality}
                    onChange={(e) => onUpdateExportOptions({ quality: Number(e.target.value) })}
                  />
                </div>
              )}

              {(exportOptions.format === 'png' ||
                exportOptions.format === 'webp' ||
                exportOptions.format === 'svg') && (
                <label className="switch-row">
                  <span className="field-label">导出时透明背景</span>
                  <input
                    type="checkbox"
                    checked={style.transparentBg}
                    onChange={(e) => onUpdateStyle({ transparentBg: e.target.checked })}
                  />
                </label>
              )}

              {exportOptions.format === 'svg' && (
                <label className="switch-row">
                  <span className="field-label">PPT / Figma 兼容模式（纯 SVG 文字）</span>
                  <input
                    type="checkbox"
                    checked={exportOptions.svgCompatMode}
                    onChange={(e) => onUpdateExportOptions({ svgCompatMode: e.target.checked })}
                  />
                </label>
              )}

              <button
                className="btn btn-primary"
                style={{ height: 36, fontSize: 13 }}
                disabled={exporting}
                onClick={() => onExport()}
              >
                {exporting ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
                {exporting ? '正在渲染导出…' : `导出 ${exportOptions.format.toUpperCase()}`}
              </button>
            </div>

            <div className="section">
              <div className="section-title">快捷剪贴板</div>
              <div className="field-col">
                <span className="field-label">复制 PNG 倍率（{estW} × {estH} px）</span>
                <div className="seg-group">
                  {[1, 2, 3].map((s) => (
                    <button
                      key={s}
                      className={`seg-btn ${exportOptions.scale === s ? 'active' : ''}`}
                      onClick={() => onUpdateExportOptions({ scale: s })}
                    >
                      {s}x
                    </button>
                  ))}
                </div>
              </div>
              <label className="switch-row">
                <span className="field-label">复制时填充底色（防飞书/微信黑底）</span>
                <input
                  type="checkbox"
                  checked={exportOptions.clipboardOpaqueFallback}
                  onChange={(e) =>
                    onUpdateExportOptions({ clipboardOpaqueFallback: e.target.checked })
                  }
                />
              </label>
              <button
                className="btn btn-soft"
                style={{ height: 34 }}
                disabled={copying}
                onClick={onCopyPng}
              >
                <Copy size={14} />
                {copying ? '正在生成并复制…' : '一键复制 PNG 到剪贴板'}
              </button>
            </div>

            <div className="section">
              <div className="section-title">全部格式一键导出</div>
              <div className="chip-row">
                {(['pdf', 'png', 'jpg', 'webp', 'svg'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    className="btn btn-sm"
                    disabled={exporting}
                    onClick={() => onExport(fmt)}
                  >
                    {fmt.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
