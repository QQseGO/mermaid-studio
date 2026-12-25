import { BuiltInPreset, DecorationsConfig, ExportOptions } from './types';

const IS_MAC =
  typeof navigator !== 'undefined' &&
  /Mac/i.test(navigator.platform || navigator.userAgent);

const DEFAULT_SANS_FONT = IS_MAC ? 'PingFang SC' : 'Microsoft YaHei UI';
const DEFAULT_SERIF_FONT = IS_MAC ? 'Songti SC' : 'SimSun';
const DEFAULT_SKETCH_FONT = IS_MAC ? 'Kaiti SC' : 'KaiTi';

export const DEFAULT_SAMPLE_MERMAID = `flowchart LR
    A["代码提交 / Pull Request"] --> B["拉取干净构建环境"]
    B --> C["依赖安装与静态检查（Lint / Typecheck）"]
    C --> D["单元测试与集成门禁"]
    D -->|未通过| E["阻断合入并通知修复"]
    D -->|通过| F["构建产物与安全扫描"]
    F --> G{"发布级别判定"}
    G -->|常规版本| H["自动部署预发环境（Staging）"]
    G -->|重大变更 / 架构升级| I["推送 release/<version> 候选分支"]
    H --> J["灰度放量与健康巡检"]
    I --> K["变更评审会人工审批"]
    J --> L["人工确认发布生产 → 标签归档"]
    L --> M["持续观测告警，异常时一键回滚并通知负责人"]`;

export const SAMPLE_TEMPLATES: Array<{ id: string; name: string; code: string }> = [
  {
    id: 'cicd-release',
    name: 'CI/CD 分级发布流程（示例）',
    code: DEFAULT_SAMPLE_MERMAID,
  },
  {
    id: 'arch-subgraph',
    name: '分层系统架构图',
    code: `flowchart TB
    subgraph Client["客户端层"]
      Web["Web 管理端"]
      App["移动端 / 小程序"]
    end
    subgraph Gateway["网关与鉴权"]
      GW["API 网关（限流 / 灰度）"]
      Auth["统一认证中心"]
    end
    subgraph Core["核心业务域"]
      Order["订单服务"]
      Pay["支付结算"]
      Notify["消息通知"]
    end
    subgraph Data["数据与观测"]
      DB[("PostgreSQL 主从")]
      MQ[["Kafka 消息队列"]]
      Obs["日志与指标观测"]
    end
    Web --> GW
    App --> GW
    GW --> Auth
    GW --> Order
    Order --> Pay
    Order --> MQ
    MQ --> Notify
    Order --> DB
    Pay --> DB
    Core -.-> Obs`,
  },
  {
    id: 'sequence',
    name: '时序交互图',
    code: `sequenceDiagram
    autonumber
    participant D as 研发工程师
    participant G as 代码托管平台
    participant C as CI 流水线
    participant R as 制品仓库
    D->>G: 发起 Pull Request
    G->>C: 触发自动构建 Webhook
    C->>C: Lint / 类型检查 / 单元测试
    alt 门禁通过
      C->>R: 推送签名制品与版本号
      R-->>G: 回写构建状态与预览地址
      G-->>D: 通知评审与发布确认
    else 门禁失败
      C-->>D: 返回错误日志并阻断合并
    end`,
  },
  {
    id: 'state',
    name: '任务生命周期状态图',
    code: `stateDiagram-v2
    [*] --> OPEN: 创建任务
    OPEN --> IN_PROGRESS: 开始研发
    IN_PROGRESS --> IN_REVIEW: 提交评审
    IN_REVIEW --> REJECTED: 检查未通过
    REJECTED --> IN_PROGRESS: 修改补充
    IN_REVIEW --> READY: 审批通过
    READY --> RELEASED: 发布上线
    RELEASED --> REOPENED: 线上回归问题
    REOPENED --> OPEN: 指派跟进`,
  },
];

export const BUILT_IN_PRESETS: BuiltInPreset[] = [
  {
    id: 'clean',
    name: '简约白',
    description: '清爽耐看，适合技术文档与周报',
    swatch: ['#ffffff', '#e2e8f0', '#0f172a'],
    titleColor: '#0f172a',
    subtitleColor: '#64748b',
    watermarkColor: '#64748b',
    style: {
      presetId: 'clean',
      look: 'classic',
      direction: 'auto',
      fontFamily: DEFAULT_SANS_FONT,
      fontSize: 14,
      nodeFill: '#f8fafc',
      nodeBorder: '#94a3b8',
      nodeBorderWidth: 1.5,
      nodeTextColor: '#0f172a',
      nodeRadius: 8,
      diamondFill: '#eff6ff',
      diamondBorder: '#3b82f6',
      edgeColor: '#475569',
      edgeWidth: 1.6,
      edgeCurve: 'basis',
      edgeLabelBg: '#ffffff',
      edgeLabelColor: '#334155',
      clusterFill: '#f1f5f9',
      clusterBorder: '#cbd5e1',
      nodeSpacing: 46,
      rankSpacing: 60,
      padding: 36,
      backgroundColor: '#ffffff',
      transparentBg: false,
      frameBorder: false,
      frameBorderColor: '#e2e8f0',
      frameRadius: 12,
    },
  },
  {
    id: 'business',
    name: '商务蓝',
    description: '稳重清晰，适合评审 PPT 与汇报',
    swatch: ['#eef4ff', '#2563eb', '#1e3a8a'],
    titleColor: '#1e3a8a',
    subtitleColor: '#475569',
    watermarkColor: '#3b82f6',
    style: {
      presetId: 'business',
      look: 'classic',
      direction: 'auto',
      fontFamily: DEFAULT_SANS_FONT,
      fontSize: 14,
      nodeFill: '#eff6ff',
      nodeBorder: '#2563eb',
      nodeBorderWidth: 1.8,
      nodeTextColor: '#1e3a8a',
      nodeRadius: 6,
      diamondFill: '#dbeafe',
      diamondBorder: '#1d4ed8',
      edgeColor: '#1e40af',
      edgeWidth: 1.8,
      edgeCurve: 'monotoneX',
      edgeLabelBg: '#f8fafc',
      edgeLabelColor: '#1e3a8a',
      clusterFill: '#f0f7ff',
      clusterBorder: '#93c5fd',
      nodeSpacing: 48,
      rankSpacing: 64,
      padding: 40,
      backgroundColor: '#ffffff',
      transparentBg: false,
      frameBorder: true,
      frameBorderColor: '#dbeafe',
      frameRadius: 12,
    },
  },
  {
    id: 'dark',
    name: '科技深色',
    description: '深色画布，适合开发者分享与幻灯片',
    swatch: ['#0f172a', '#38bdf8', '#e2e8f0'],
    titleColor: '#f8fafc',
    subtitleColor: '#94a3b8',
    watermarkColor: '#64748b',
    style: {
      presetId: 'dark',
      look: 'classic',
      direction: 'auto',
      fontFamily: DEFAULT_SANS_FONT,
      fontSize: 14,
      nodeFill: '#1e293b',
      nodeBorder: '#38bdf8',
      nodeBorderWidth: 1.5,
      nodeTextColor: '#f1f5f9',
      nodeRadius: 8,
      diamondFill: '#172554',
      diamondBorder: '#818cf8',
      edgeColor: '#7dd3fc',
      edgeWidth: 1.7,
      edgeCurve: 'basis',
      edgeLabelBg: '#0f172a',
      edgeLabelColor: '#e2e8f0',
      clusterFill: '#0b1220',
      clusterBorder: '#334155',
      nodeSpacing: 48,
      rankSpacing: 62,
      padding: 40,
      backgroundColor: '#0f172a',
      transparentBg: false,
      frameBorder: true,
      frameBorderColor: '#1e293b',
      frameRadius: 12,
    },
  },
  {
    id: 'forest',
    name: '森林青',
    description: '低饱和护眼，适合架构与流程说明',
    swatch: ['#ecfdf5', '#059669', '#064e3b'],
    titleColor: '#064e3b',
    subtitleColor: '#4b5563',
    watermarkColor: '#10b981',
    style: {
      presetId: 'forest',
      look: 'classic',
      direction: 'auto',
      fontFamily: DEFAULT_SANS_FONT,
      fontSize: 14,
      nodeFill: '#ecfdf5',
      nodeBorder: '#059669',
      nodeBorderWidth: 1.6,
      nodeTextColor: '#064e3b',
      nodeRadius: 10,
      diamondFill: '#fef3c7',
      diamondBorder: '#d97706',
      edgeColor: '#047857',
      edgeWidth: 1.6,
      edgeCurve: 'basis',
      edgeLabelBg: '#f6fef9',
      edgeLabelColor: '#065f46',
      clusterFill: '#f0fdf4',
      clusterBorder: '#86efac',
      nodeSpacing: 48,
      rankSpacing: 60,
      padding: 36,
      backgroundColor: '#fcfffd',
      transparentBg: false,
      frameBorder: false,
      frameBorderColor: '#d1fae5',
      frameRadius: 12,
    },
  },
  {
    id: 'soft',
    name: '柔光暖色',
    description: '温润明快，适合产品方案与 Notion',
    swatch: ['#fff7ed', '#ea580c', '#431407'],
    titleColor: '#431407',
    subtitleColor: '#78716c',
    watermarkColor: '#a8a29e',
    style: {
      presetId: 'soft',
      look: 'classic',
      direction: 'auto',
      fontFamily: DEFAULT_SANS_FONT,
      fontSize: 14,
      nodeFill: '#fff7ed',
      nodeBorder: '#fb923c',
      nodeBorderWidth: 1.6,
      nodeTextColor: '#431407',
      nodeRadius: 14,
      diamondFill: '#fef9c3',
      diamondBorder: '#eab308',
      edgeColor: '#9a3412',
      edgeWidth: 1.5,
      edgeCurve: 'catmullRom',
      edgeLabelBg: '#fffbf5',
      edgeLabelColor: '#7c2d12',
      clusterFill: '#fef3c7',
      clusterBorder: '#fcd34d',
      nodeSpacing: 50,
      rankSpacing: 62,
      padding: 38,
      backgroundColor: '#fffdf9',
      transparentBg: false,
      frameBorder: false,
      frameBorderColor: '#fed7aa',
      frameRadius: 12,
    },
  },
  {
    id: 'academic',
    name: '学术黑白',
    description: '高对比无彩色，适合论文与打印 PDF',
    swatch: ['#ffffff', '#111827', '#000000'],
    titleColor: '#111827',
    subtitleColor: '#4b5563',
    watermarkColor: '#9ca3af',
    style: {
      presetId: 'academic',
      look: 'classic',
      direction: 'auto',
      fontFamily: DEFAULT_SERIF_FONT,
      fontSize: 14,
      nodeFill: '#ffffff',
      nodeBorder: '#111827',
      nodeBorderWidth: 1.4,
      nodeTextColor: '#111827',
      nodeRadius: 0,
      diamondFill: '#f3f4f6',
      diamondBorder: '#111827',
      edgeColor: '#111827',
      edgeWidth: 1.3,
      edgeCurve: 'linear',
      edgeLabelBg: '#ffffff',
      edgeLabelColor: '#111827',
      clusterFill: '#f9fafb',
      clusterBorder: '#374151',
      nodeSpacing: 44,
      rankSpacing: 58,
      padding: 36,
      backgroundColor: '#ffffff',
      transparentBg: false,
      frameBorder: false,
      frameBorderColor: '#d1d5db',
      frameRadius: 0,
    },
  },
  {
    id: 'sketch',
    name: '手绘草稿',
    description: '白板草图质感，适合头脑风暴与演讲',
    swatch: ['#fdfbf7', '#374151', '#1f2937'],
    titleColor: '#1f2937',
    subtitleColor: '#6b7280',
    watermarkColor: '#9ca3af',
    style: {
      presetId: 'sketch',
      look: 'handDrawn',
      direction: 'auto',
      fontFamily: DEFAULT_SKETCH_FONT,
      fontSize: 15,
      nodeFill: '#fefce8',
      nodeBorder: '#374151',
      nodeBorderWidth: 1.8,
      nodeTextColor: '#1f2937',
      nodeRadius: 8,
      diamondFill: '#e0f2fe',
      diamondBorder: '#1e3a8a',
      edgeColor: '#374151',
      edgeWidth: 1.8,
      edgeCurve: 'basis',
      edgeLabelBg: '#fdfbf7',
      edgeLabelColor: '#1f2937',
      clusterFill: '#f5f0e6',
      clusterBorder: '#9ca3af',
      nodeSpacing: 50,
      rankSpacing: 64,
      padding: 40,
      backgroundColor: '#fdfbf7',
      transparentBg: false,
      frameBorder: true,
      frameBorderColor: '#e5dfd1',
      frameRadius: 10,
    },
  },
];

export const DEFAULT_DECORATIONS: DecorationsConfig = {
  showTitle: false,
  title: 'CI/CD 自动化构建与分级发布流程',
  subtitle: '常规变更自动灰度验证 · 重大变更经候选分支人工审批',
  titleAlign: 'left',
  titleSize: 22,
  titleColor: '#0f172a',
  subtitleColor: '#64748b',
  watermarkEnabled: false,
  watermarkText: '内部资料 · 请勿外传',
  watermarkColor: '#64748b',
  watermarkOpacity: 0.1,
  watermarkAngle: -24,
  watermarkSize: 18,
  watermarkMode: 'tiled',
  legendEnabled: false,
  legendPosition: 'bottom',
  legendItems: [
    { id: 'leg-1', color: '#2563eb', label: '构建与质量门禁', shape: 'box' },
    { id: 'leg-2', color: '#059669', label: '常规版本灰度发布', shape: 'box' },
    { id: 'leg-3', color: '#dc2626', label: '重大变更人工审批', shape: 'box' },
  ],
};

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  format: 'pdf',
  scale: 2,
  quality: 92,
  transparent: false,
  svgCompatMode: true,
  clipboardOpaqueFallback: true,
  fileName: 'mermaid-diagram',
};

export const QUICK_NODE_SWATCHES: Array<{ name: string; fill: string; stroke: string; textColor: string }> = [
  { name: '危险红', fill: '#fef2f2', stroke: '#dc2626', textColor: '#991b1b' },
  { name: '警告橙', fill: '#fff7ed', stroke: '#ea580c', textColor: '#9a3412' },
  { name: '通过绿', fill: '#ecfdf5', stroke: '#059669', textColor: '#065f46' },
  { name: '重点蓝', fill: '#eff6ff', stroke: '#2563eb', textColor: '#1e3a8a' },
  { name: '强调紫', fill: '#f5f3ff', stroke: '#7c3aed', textColor: '#5b21b6' },
  { name: '中性灰', fill: '#f3f4f6', stroke: '#6b7280', textColor: '#1f2937' },
];

export const QUICK_EDGE_SWATCHES: Array<{ name: string; stroke: string }> = [
  { name: '红', stroke: '#dc2626' },
  { name: '橙', stroke: '#ea580c' },
  { name: '绿', stroke: '#059669' },
  { name: '蓝', stroke: '#2563eb' },
  { name: '紫', stroke: '#7c3aed' },
  { name: '灰', stroke: '#64748b' },
];

export const FALLBACK_FONTS = IS_MAC
  ? [
      'PingFang SC',
      'Hiragino Sans GB',
      'Songti SC',
      'Kaiti SC',
      'Heiti SC',
      'STHeiti',
      'Noto Sans SC',
      'SF Pro Text',
      'Helvetica Neue',
      'Menlo',
      'SF Mono',
      'JetBrains Mono',
      'Monaco',
      'Arial',
    ]
  : [
      'Microsoft YaHei UI',
      'Microsoft YaHei',
      'PingFang SC',
      'Noto Sans SC',
      'Source Han Sans SC',
      'SimHei',
      'SimSun',
      'KaiTi',
      'FangSong',
      'Segoe UI',
      'Inter',
      'Arial',
      'Consolas',
      'JetBrains Mono',
      'Cascadia Code',
    ];
