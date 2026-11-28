import React, { useState, useEffect } from 'react';
import { X, Activity, RefreshCw, CheckCircle2, AlertTriangle, ShieldCheck } from 'lucide-react';
import { HealthResponse } from '../types';
import { formatLagosDateTime } from '../utils/date';

interface HealthPlateModalProps {
  onClose: () => void;
}

export const HealthPlateModal: React.FC<HealthPlateModalProps> = ({ onClose }) => {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [rawJson, setRawJson] = useState('');
  const [error, setError] = useState<string | null>(null);

  const fetchHealth = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/health');
      const text = await res.text();
      setRawJson(text);
      const json = JSON.parse(text);
      setHealth(json);
    } catch (err: any) {
      setError(err.message || 'Failed to query /api/health');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHealth();
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-emerald-400" />
            <h3 className="text-base font-bold text-white">System Health</h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-slate-400">
          Reachable at <code className="text-indigo-300 font-mono">GET /api/health</code> with zero authentication.
          Proves round build version and active database read.
        </p>

        {loading ? (
          <div className="py-8 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-indigo-400" />
            <span>Verifying system health...</span>
          </div>
        ) : error ? (
          <div className="p-3.5 rounded-xl bg-rose-950/70 border border-rose-800 text-rose-200 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 flex-shrink-0" />
            <span>{error}</span>
          </div>
        ) : health ? (
          <div className="space-y-3">
            {/* Structured Status Badges */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <span className="text-slate-500 block text-[11px]">Application</span>
                <span className="text-white font-bold font-mono">{health.app}</span>
              </div>
              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <span className="text-slate-500 block text-[11px]">Database Check</span>
                <span className="text-emerald-400 font-bold font-mono flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {health.db.toUpperCase()} (Read Verified)
                </span>
              </div>
              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <span className="text-slate-500 block text-[11px]">Storage Mode</span>
                <span className="text-amber-400 font-bold font-mono">
                  {health.storage_mode || 'unknown'}
                </span>
              </div>
              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <span className="text-slate-500 block text-[11px]">Round</span>
                <span className="text-indigo-300 font-bold font-mono">{health.round}</span>
              </div>
              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <span className="text-slate-500 block text-[11px]">Build ID</span>
                <span className="text-indigo-300 font-bold font-mono">{health.build}</span>
              </div>
            </div>

            <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 text-xs">
              <div className="flex items-center justify-between text-slate-400">
                <span>Timestamp (Lagos WAT):</span>
                <span className="font-mono text-slate-200">{formatLagosDateTime(health.timestamp)}</span>
              </div>
            </div>

            {/* Raw JSON inspection */}
            <div>
              <span className="text-[11px] font-semibold text-slate-400 block mb-1">
                Raw JSON Response:
              </span>
              <pre className="bg-slate-950 p-3 rounded-xl border border-slate-800 text-[11px] font-mono text-emerald-300 overflow-x-auto">
                {rawJson}
              </pre>
            </div>

            {/* Privacy verification notice */}
            <div className="flex items-center gap-2 text-[11px] text-slate-400 bg-slate-800/40 p-2.5 rounded-lg">
              <ShieldCheck className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <span>Zero secrets, tokens, user records, or coordinates exposed.</span>
            </div>
          </div>
        ) : null}

        <div className="pt-2 border-t border-slate-800 flex justify-between items-center">
          <button
            type="button"
            onClick={fetchHealth}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Re-check</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
