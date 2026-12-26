import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Wrench } from 'lucide-react';
import type { ToolTraceEntry } from '../types';

interface Props {
  calls: ToolTraceEntry[];
}

export const ToolTrace: React.FC<Props> = ({ calls }) => {
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (!calls || calls.length === 0) return null;

  const hasError = calls.some((c) => c.status === 'error');
  const totalMs = calls.reduce((s, c) => s + (c.latency_ms || 0), 0);

  return (
    <div className="mb-2.5 rounded-xl border border-slate-200/80 bg-slate-50/90 overflow-hidden text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-100/80 transition cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Wrench className="w-3.5 h-3.5 text-[#FC8019] shrink-0" />
          <span className="font-semibold text-slate-700 truncate">
            {calls.length} MCP tool call{calls.length > 1 ? 's' : ''}
          </span>
          <span className="text-slate-400 font-mono text-[10px]">
            {calls.map((c) => c.tool).join(' → ')}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {hasError ? (
            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
              Guardrail
            </span>
          ) : (
            <span className="text-[10px] text-slate-400 font-mono">{totalMs}ms</span>
          )}
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          )}
        </div>
      </button>

      {open && (
        <div className="border-t border-slate-200/70 divide-y divide-slate-200/60 bg-white">
          {calls.map((c) => {
            const expanded = selectedId === c.id;
            return (
              <div key={c.id} className="px-3 py-2">
                <button
                  type="button"
                  onClick={() => setSelectedId(expanded ? null : c.id)}
                  className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {c.status === 'ok' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                    )}
                    <code className="font-mono font-semibold text-slate-800">{c.tool}</code>
                    <span className="text-slate-500 truncate">{c.summary}</span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400 shrink-0">
                    {c.latency_ms}ms
                  </span>
                </button>
                {expanded && (
                  <div className="mt-2 space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Arguments
                    </div>
                    <pre className="p-2 rounded-lg bg-slate-900 text-emerald-300 font-mono text-[10px] overflow-x-auto max-h-36">
                      {JSON.stringify(c.args, null, 2)}
                    </pre>
                    {c.result && (
                      <>
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                          MCP Output
                        </div>
                        <pre className="p-2 rounded-lg bg-slate-900 text-slate-200 font-mono text-[10px] overflow-x-auto max-h-48">
                          {JSON.stringify(c.result, null, 2).slice(0, 1800)}
                        </pre>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
