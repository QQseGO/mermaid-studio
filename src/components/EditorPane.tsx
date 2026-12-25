import { useEffect, useRef, useState } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { StreamLanguage, syntaxHighlighting, HighlightStyle } from '@codemirror/language';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { tags } from '@lezer/highlight';
import { FileCode2, FolderOpen, Save, History, Trash2, RotateCcw } from 'lucide-react';
import { SAMPLE_TEMPLATES } from '../presets';
import type { DraftSnapshot } from '../types';

const mermaidLanguage = StreamLanguage.define({
  token(stream) {
    if (stream.match(/%%.*$/)) return 'comment';
    if (stream.match(/"(?:[^"\\]|\\.)*"/)) return 'string';
    if (stream.match(/-->|-.->|==>|---|-\.-|===|-->>|->>|-->|--x|--o|\|/i)) return 'operator';
    if (stream.match(/\b(flowchart|graph|sequenceDiagram|stateDiagram-v2|stateDiagram|classDiagram|erDiagram|gantt|pie|mindmap|journey|gitGraph|subgraph|end|direction|classDef|class|style|linkStyle|click|participant|actor|alt|else|opt|loop|par|and|Note|autonumber|LR|RL|TD|TB|BT)\b/)) {
      return 'keyword';
    }
    if (stream.match(/[\[\]{}()<>]+/)) return 'bracket';
    if (stream.match(/\b[A-Za-z_][A-Za-z0-9_]*\b/)) return 'variableName';
    if (stream.match(/[0-9]+/)) return 'number';
    stream.next();
    return null;
  },
});

const mermaidHighlight = HighlightStyle.define([
  { tag: tags.comment, color: '#94a3b8', fontStyle: 'italic' },
  { tag: tags.keyword, color: '#2563eb', fontWeight: '600' },
  { tag: tags.string, color: '#047857' },
  { tag: tags.operator, color: '#d97706', fontWeight: '600' },
  { tag: tags.bracket, color: '#64748b' },
  { tag: tags.variableName, color: '#0f172a' },
  { tag: tags.number, color: '#7c3aed' },
]);

interface EditorPaneProps {
  code: string;
  width: number;
  error: string | null;
  snapshots: DraftSnapshot[];
  onChangeCode: (next: string) => void;
  onImportMmd: () => void;
  onExportMmd: () => void;
  onSaveSnapshot: () => void;
  onRestoreSnapshot: (snap: DraftSnapshot) => void;
  onDeleteSnapshot: (id: string) => void;
}

export function EditorPane({
  code,
  width,
  error,
  snapshots,
  onChangeCode,
  onImportMmd,
  onExportMmd,
  onSaveSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
}: EditorPaneProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChangeCode);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    onChangeRef.current = onChangeCode;
  }, [onChangeCode]);

  useEffect(() => {
    if (!hostRef.current) return;
    const state = EditorState.create({
      doc: code,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        history(),
        mermaidLanguage,
        syntaxHighlighting(mermaidHighlight),
        EditorView.lineWrapping,
        keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });
    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  // Sync external updates (templates, import, snapshot restore)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== code) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: code },
      });
    }
  }, [code]);

  const formatTime = (ts: number) => {
    const d = new Date(ts);
    return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(
      d.getHours()
    ).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  return (
    <section className="pane-editor" style={{ width, flexShrink: 0 }}>
      <div className="pane-header">
        <div className="pane-title">
          <FileCode2 size={14} />
          Mermaid 代码
        </div>
        <div className="topbar-group">
          <select
            className="select"
            style={{ width: 138, height: 26, fontSize: 11.5 }}
            value=""
            onChange={(e) => {
              const tpl = SAMPLE_TEMPLATES.find((t) => t.id === e.target.value);
              if (tpl) onChangeCode(tpl.code);
            }}
            title="加载示例模板"
          >
            <option value="">示例模板…</option>
            {SAMPLE_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <button className="btn btn-icon" style={{ width: 26, height: 26 }} onClick={onImportMmd} title="导入 .mmd / .md">
            <FolderOpen size={13} />
          </button>
          <button className="btn btn-icon" style={{ width: 26, height: 26 }} onClick={onExportMmd} title="导出 .mmd 文件">
            <Save size={13} />
          </button>
        </div>
      </div>

      <div className="editor-body" ref={hostRef} />

      {error && (
        <div className="editor-error-banner" role="alert">
          <strong>语法解析提示：</strong>
          {'\n'}
          {error}
        </div>
      )}

      {showHistory && (
        <div className="history-drawer">
          <div
            style={{
              padding: '6px 10px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: '1px solid #e5e7eb',
              background: '#f8fafc',
              fontSize: 11,
              fontWeight: 600,
              color: '#475569',
            }}
          >
            <span>本地快照（{snapshots.length}）</span>
            <button className="btn btn-sm btn-soft" onClick={onSaveSnapshot}>
              + 保存当前快照
            </button>
          </div>
          {snapshots.length === 0 ? (
            <div className="empty-hint" style={{ padding: '10px' }}>
              暂无快照，点击右上角保存当前代码与样式。
            </div>
          ) : (
            snapshots.map((snap) => (
              <div key={snap.id} className="history-item" onClick={() => onRestoreSnapshot(snap)}>
                <div className="history-meta">
                  <div className="history-name">{snap.name}</div>
                  <div className="history-time">{formatTime(snap.updatedAt)}</div>
                </div>
                <button
                  className="btn btn-icon btn-sm"
                  title="恢复"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRestoreSnapshot(snap);
                  }}
                >
                  <RotateCcw size={12} />
                </button>
                <button
                  className="btn btn-icon btn-sm btn-danger-ghost"
                  title="删除"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteSnapshot(snap.id);
                  }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      <div className="editor-footer">
        <span className="field-value">
          {code.split(/\r?\n/).length} 行 · {code.length} 字符
        </span>
        <button
          className={`btn btn-sm ${showHistory ? 'btn-soft' : ''}`}
          onClick={() => setShowHistory((v) => !v)}
        >
          <History size={12} />
          历史快照{snapshots.length > 0 ? ` (${snapshots.length})` : ''}
        </button>
      </div>
    </section>
  );
}
