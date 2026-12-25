export type DirectionOption = 'auto' | 'LR' | 'RL' | 'TD' | 'BT';
export type EdgeCurve = 'basis' | 'linear' | 'monotoneX' | 'stepBefore' | 'stepAfter' | 'catmullRom';
export type LookStyle = 'classic' | 'handDrawn';
export type StrokeStyle = 'solid' | 'dashed' | 'dotted';
export type LegendPosition = 'bottom' | 'top' | 'bottom-right' | 'top-right';
export type LegendShape = 'box' | 'line' | 'circle';
export type ExportFormat = 'pdf' | 'png' | 'jpg' | 'webp' | 'svg';

export interface StyleConfig {
  presetId: string;
  look: LookStyle;
  direction: DirectionOption;
  fontFamily: string;
  fontSize: number;
  nodeFill: string;
  nodeBorder: string;
  nodeBorderWidth: number;
  nodeTextColor: string;
  nodeRadius: number;
  diamondFill: string;
  diamondBorder: string;
  edgeColor: string;
  edgeWidth: number;
  edgeCurve: EdgeCurve;
  edgeLabelBg: string;
  edgeLabelColor: string;
  clusterFill: string;
  clusterBorder: string;
  nodeSpacing: number;
  rankSpacing: number;
  padding: number;
  backgroundColor: string;
  transparentBg: boolean;
  frameBorder: boolean;
  frameBorderColor: string;
  frameRadius: number;
}

export interface NodeOverride {
  id: string;
  label?: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeStyle?: StrokeStyle;
  textColor?: string;
  bold?: boolean;
  fontSize?: number;
}

export interface EdgeOverride {
  id: string;
  label?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeStyle?: StrokeStyle;
  labelColor?: string;
  labelBg?: string;
}

export interface LegendItem {
  id: string;
  color: string;
  label: string;
  shape: LegendShape;
}

export interface DecorationsConfig {
  showTitle: boolean;
  title: string;
  subtitle: string;
  titleAlign: 'left' | 'center' | 'right';
  titleSize: number;
  titleColor: string;
  subtitleColor: string;
  watermarkEnabled: boolean;
  watermarkText: string;
  watermarkColor: string;
  watermarkOpacity: number;
  watermarkAngle: number;
  watermarkSize: number;
  watermarkMode: 'tiled' | 'corner';
  legendEnabled: boolean;
  legendPosition: LegendPosition;
  legendItems: LegendItem[];
}

export interface CustomPreset {
  id: string;
  name: string;
  createdAt: number;
  style: StyleConfig;
  decorations?: Partial<DecorationsConfig>;
}

export interface DraftSnapshot {
  id: string;
  name: string;
  code: string;
  style: StyleConfig;
  nodeOverrides: Record<string, NodeOverride>;
  edgeOverrides: Record<string, EdgeOverride>;
  decorations: DecorationsConfig;
  updatedAt: number;
}

export interface ExportOptions {
  format: ExportFormat;
  scale: number;
  quality: number;
  transparent: boolean;
  svgCompatMode: boolean;
  clipboardOpaqueFallback: boolean;
  fileName: string;
}

export interface SelectedElement {
  kind: 'node' | 'edge';
  id: string;
  label: string;
}

export interface BuiltInPreset {
  id: string;
  name: string;
  description: string;
  swatch: [string, string, string];
  style: StyleConfig;
  titleColor: string;
  subtitleColor: string;
  watermarkColor: string;
}
