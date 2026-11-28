import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  CheckCircle,
  Eye,
  RefreshCw,
  Filter,
  FileText,
  Clock,
  MapPin,
  X,
  MessageSquare,
  AlertOctagon,
  UserCheck,
} from 'lucide-react';
import {
  AttendanceAnomaly,
  IntegrityVerificationResult,
  AnomalySummary,
  AnomalyStatus,
  AnomalySeverity,
  AnomalyType,
} from '../types';

export const AdminIntegrityDashboard: React.FC = () => {
  const [integrityResult, setIntegrityResult] = useState<IntegrityVerificationResult | null>(null);
  const [summary, setSummary] = useState<AnomalySummary | null>(null);
  const [anomalies, setAnomalies] = useState<AttendanceAnomaly[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [verifying, setVerifying] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>('open');
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');

  // Selected anomaly for viewing evidence
  const [selectedAnomaly, setSelectedAnomaly] = useState<AttendanceAnomaly | null>(null);

  // Modal states for action notes
  const [actionModal, setActionModal] = useState<{
    anomaly: AttendanceAnomaly;
    action: 'resolve' | 'dismiss';
  } | null>(null);
  const [reviewNoteInput, setReviewNoteInput] = useState<string>('');
  const [submittingAction, setSubmittingAction] = useState<boolean>(false);

  const fetchIntegrityStatus = useCallback(async () => {
    setVerifying(true);
    try {
      const res = await fetch('/api/admin/integrity/verify');
      const data = await res.json();
      if (res.ok && data.ok) {
        setIntegrityResult(data);
      } else {
        setError(data.error || 'Failed to verify chain integrity.');
      }
    } catch {
      setError('Network error verifying chain integrity.');
    } finally {
      setVerifying(false);
    }
  }, []);

  const fetchSummary = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/anomalies/summary');
      const data = await res.json();
      if (res.ok && data.ok) {
        setSummary(data);
      }
    } catch {
      // Ignore
    }
  }, []);

  const fetchAnomalies = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (severityFilter !== 'all') params.set('severity', severityFilter);
      if (typeFilter !== 'all') params.set('type', typeFilter);

      const res = await fetch(`/api/admin/anomalies?${params.toString()}`);
      const data = await res.json();
      if (res.ok && data.ok) {
        setAnomalies(data.anomalies || []);
      } else {
        setError(data.error || 'Failed to fetch anomalies.');
      }
    } catch {
      setError('Network error fetching anomalies.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, severityFilter, typeFilter]);

  const loadAll = useCallback(async () => {
    await Promise.all([fetchIntegrityStatus(), fetchSummary(), fetchAnomalies()]);
  }, [fetchIntegrityStatus, fetchSummary, fetchAnomalies]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAcknowledge = async (anomaly: AttendanceAnomaly) => {
    try {
      const res = await fetch(`/api/admin/anomalies/${anomaly.id}/acknowledge`, {
        method: 'POST',
      });
      if (res.ok) {
        await Promise.all([fetchSummary(), fetchAnomalies()]);
      } else {
        const data = await res.json();
        alert(data.error || 'Failed to acknowledge anomaly');
      }
    } catch {
      alert('Network error acknowledging anomaly');
    }
  };

  const handleOpenActionModal = (anomaly: AttendanceAnomaly, action: 'resolve' | 'dismiss') => {
    setActionModal({ anomaly, action });
    setReviewNoteInput('');
  };

  const handleConfirmAction = async () => {
    if (!actionModal) return;
    const { anomaly, action } = actionModal;

    if (action === 'dismiss' && !reviewNoteInput.trim()) {
      alert('A review note is required when dismissing an anomaly.');
      return;
    }

    setSubmittingAction(true);
    try {
      const res = await fetch(`/api/admin/anomalies/${anomaly.id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ review_note: reviewNoteInput.trim() }),
      });
      if (res.ok) {
        setActionModal(null);
        await Promise.all([fetchSummary(), fetchAnomalies()]);
      } else {
        const data = await res.json();
        alert(data.error || `Failed to ${action} anomaly`);
      }
    } catch {
      alert(`Network error submitting ${action}`);
    } finally {
      setSubmittingAction(false);
    }
  };

  const getSeverityBadge = (severity: AnomalySeverity) => {
    switch (severity) {
      case 'critical':
        return <span className="px-2 py-0.5 text-xs font-semibold rounded bg-red-100 text-red-800 border border-red-200">CRITICAL</span>;
      case 'high':
        return <span className="px-2 py-0.5 text-xs font-semibold rounded bg-orange-100 text-orange-800 border border-orange-200">HIGH</span>;
      case 'medium':
        return <span className="px-2 py-0.5 text-xs font-semibold rounded bg-amber-100 text-amber-800 border border-amber-200">MEDIUM</span>;
      case 'low':
      default:
        return <span className="px-2 py-0.5 text-xs font-semibold rounded bg-slate-100 text-slate-700 border border-slate-200">LOW</span>;
    }
  };

  const getStatusBadge = (status: AnomalyStatus) => {
    switch (status) {
      case 'open':
        return <span className="px-2 py-0.5 text-xs font-semibold rounded bg-red-50 text-red-700 border border-red-200">OPEN</span>;
      case 'acknowledged':
        return <span className="px-2 py-0.5 text-xs font-semibold rounded bg-blue-50 text-blue-700 border border-blue-200">ACKNOWLEDGED</span>;
      case 'resolved':
        return <span className="px-2 py-0.5 text-xs font-semibold rounded bg-emerald-50 text-emerald-700 border border-emerald-200">RESOLVED</span>;
      case 'dismissed':
        return <span className="px-2 py-0.5 text-xs font-semibold rounded bg-slate-100 text-slate-600 border border-slate-200">DISMISSED</span>;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 text-emerald-600" />
            Attendance Trust Pack & Cryptographic Integrity
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Tamper-evident append-only chain verification and anomaly review flags (immutable history).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={fetchIntegrityStatus}
            disabled={verifying}
            className="inline-flex items-center gap-2 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-medium transition disabled:opacity-50"
            title="Perform read-only cryptographic verification of organisation chain"
          >
            <RefreshCw className={`h-4 w-4 ${verifying ? 'animate-spin' : ''}`} />
            {verifying ? 'Verifying Chain...' : 'Verify Integrity'}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800 flex items-center gap-2">
          <AlertOctagon className="h-5 w-5 text-red-600 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Chain Status Card */}
      {integrityResult && (
        <div
          className={`p-5 rounded-xl border ${
            integrityResult.chain_status === 'intact'
              ? 'bg-emerald-50/50 border-emerald-200'
              : 'bg-red-50/70 border-red-300'
          }`}
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              {integrityResult.chain_status === 'intact' ? (
                <div className="p-2.5 bg-emerald-100 text-emerald-700 rounded-lg">
                  <ShieldCheck className="h-7 w-7" />
                </div>
              ) : (
                <div className="p-2.5 bg-red-100 text-red-700 rounded-lg">
                  <ShieldAlert className="h-7 w-7" />
                </div>
              )}
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Chain Status:
                  </span>
                  <span
                    id="admin-integrity-chain-status"
                    className={`text-sm font-extrabold px-2.5 py-0.5 rounded-full ${
                      integrityResult.chain_status === 'intact'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-red-600 text-white animate-pulse'
                    }`}
                  >
                    {integrityResult.chain_status === 'intact' ? 'INTACT (VERIFIED)' : 'BROKEN / TAMPERED'}
                  </span>
                </div>
                <p className="text-sm font-medium text-slate-800 mt-1">{integrityResult.details}</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Organisation: <code className="font-mono font-semibold">{integrityResult.org_id}</code> | Last
                  Verified Timestamp: {integrityResult.last_verified_timestamp || 'N/A'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-white/80 p-3 rounded-lg border border-slate-200 text-xs">
              <div>
                <span className="text-slate-400 block">Expected Shifts</span>
                <span className="font-bold text-slate-800 text-base">
                  {integrityResult.attendance_records_expected}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Chained Blocks</span>
                <span className="font-bold text-slate-800 text-base">
                  {integrityResult.chain_entries_count}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Last Sequence</span>
                <span className="font-bold text-slate-800 text-base">
                  #{integrityResult.last_verified_sequence}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Mismatches</span>
                <span
                  className={`font-bold text-base ${
                    integrityResult.snapshot_mismatches.length > 0 ? 'text-red-600' : 'text-emerald-600'
                  }`}
                >
                  {integrityResult.snapshot_mismatches.length}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Metrics Summary Cards */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="p-3.5 bg-white border border-slate-200 rounded-xl shadow-xs">
            <span className="text-xs font-medium text-slate-500 block">Open Flags</span>
            <span
              id="admin-open-anomalies-count"
              className="text-2xl font-extrabold text-red-600 block mt-1"
            >
              {summary.open_count}
            </span>
          </div>

          <div className="p-3.5 bg-white border border-slate-200 rounded-xl shadow-xs">
            <span className="text-xs font-medium text-slate-500 block">High/Critical</span>
            <span className="text-2xl font-extrabold text-orange-600 block mt-1">
              {(summary.by_severity.critical || 0) + (summary.by_severity.high || 0)}
            </span>
          </div>

          <div className="p-3.5 bg-white border border-slate-200 rounded-xl shadow-xs">
            <span className="text-xs font-medium text-slate-500 block">Medium</span>
            <span className="text-2xl font-extrabold text-amber-600 block mt-1">
              {summary.by_severity.medium || 0}
            </span>
          </div>

          <div className="p-3.5 bg-white border border-slate-200 rounded-xl shadow-xs">
            <span className="text-xs font-medium text-slate-500 block">Auto-Closed</span>
            <span className="text-2xl font-extrabold text-slate-700 block mt-1">
              {summary.auto_closed_count}
            </span>
          </div>

          <div className="p-3.5 bg-white border border-slate-200 rounded-xl shadow-xs">
            <span className="text-xs font-medium text-slate-500 block">Flagged Records</span>
            <span className="text-2xl font-extrabold text-slate-700 block mt-1">
              {summary.flagged_attendance_count}
            </span>
          </div>

          <div className="p-3.5 bg-white border border-slate-200 rounded-xl shadow-xs">
            <span className="text-xs font-medium text-slate-500 block">Resolved / Dismissed</span>
            <span className="text-2xl font-extrabold text-emerald-600 block mt-1">
              {summary.resolved_count + summary.dismissed_count}
            </span>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <Filter className="h-4 w-4" /> Filter:
          </div>

          {/* Status Tabs */}
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-medium">
            {(['open', 'acknowledged', 'resolved', 'dismissed', 'all'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setStatusFilter(s)}
                className={`px-3 py-1.5 rounded-md transition ${
                  statusFilter === s ? 'bg-white text-slate-900 shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {s.toUpperCase()}
              </button>
            ))}
          </div>

          {/* Severity Select */}
          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-slate-700 font-medium"
          >
            <option value="all">All Severities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          {/* Type Select */}
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-slate-700 font-medium"
          >
            <option value="all">All Anomaly Types</option>
            <option value="NEGATIVE_OR_ZERO_DURATION">Negative / Zero Duration</option>
            <option value="IMPOSSIBLE_TRAVEL">Impossible Travel</option>
            <option value="RAPID_DUPLICATE_ATTENDANCE">Rapid Duplicate</option>
            <option value="GEOLOCATION_INCONSISTENCY">Geolocation Inconsistency</option>
            <option value="REPEATED_AUTO_CLOSE">Repeated Auto-Close</option>
            <option value="INTEGRITY_MISMATCH">Integrity Mismatch</option>
          </select>
        </div>

        <button
          onClick={loadAll}
          className="text-xs text-slate-500 hover:text-slate-900 flex items-center gap-1"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh List
        </button>
      </div>

      {/* Anomalies List */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-slate-500 text-sm">Loading anomaly review flags...</div>
        ) : anomalies.length === 0 ? (
          <div className="p-12 text-center">
            <CheckCircle className="h-10 w-10 text-emerald-500 mx-auto mb-2" />
            <h3 className="text-base font-semibold text-slate-800">No matching anomaly records</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              No anomalies found for the selected filter criteria. The tamper-evident audit trail is clean.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Staff / Work Date</th>
                  <th className="py-3 px-4">Anomaly Type</th>
                  <th className="py-3 px-4">Severity</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {anomalies.map((an) => (
                  <tr key={an.id} className="hover:bg-slate-50/70 transition">
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-slate-900">{an.staff_name || 'Staff Member'}</div>
                      <div className="text-xs text-slate-500">{an.staff_email || an.user_id}</div>
                      <div className="text-xs text-slate-400 mt-0.5">Date: {an.work_date || 'N/A'}</div>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs">
                      <span className="font-semibold text-slate-800">{an.anomaly_type}</span>
                      <div className="text-slate-400 text-[10px] mt-0.5">
                        Detected: {new Date(an.detected_at).toLocaleString()}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">{getSeverityBadge(an.severity)}</td>
                    <td className="py-3.5 px-4 max-w-xs">
                      <div className="text-xs text-slate-700 line-clamp-2">{an.description}</div>
                      {an.review_note && (
                        <div className="text-xs text-slate-500 italic mt-1 bg-slate-50 p-1.5 rounded border border-slate-200">
                          Review Note: {an.review_note}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <div>{getStatusBadge(an.status)}</div>
                      {an.reviewed_at && (
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          by {an.reviewer_name || an.reviewed_by || 'Admin'}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right space-x-1 whitespace-nowrap">
                      <button
                        onClick={() => setSelectedAnomaly(an)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition"
                        title="View Evidence & Cryptographic Facts"
                      >
                        Evidence
                      </button>

                      {an.status === 'open' && (
                        <button
                          onClick={() => handleAcknowledge(an)}
                          className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md transition"
                        >
                          Acknowledge
                        </button>
                      )}

                      {an.status !== 'resolved' && (
                        <button
                          onClick={() => handleOpenActionModal(an, 'resolve')}
                          className="px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition"
                        >
                          Resolve
                        </button>
                      )}

                      {an.status !== 'dismissed' && (
                        <button
                          onClick={() => handleOpenActionModal(an, 'dismiss')}
                          className="px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition"
                        >
                          Dismiss
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Evidence Modal */}
      {selectedAnomaly && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-xl border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-500" />
                <h3 className="font-bold text-slate-900 text-base">Anomaly Evidence Details</h3>
              </div>
              <button
                onClick={() => setSelectedAnomaly(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-500 font-mono">ID: {selectedAnomaly.id}</span>
                <span>{getSeverityBadge(selectedAnomaly.severity)}</span>
              </div>

              <div>
                <span className="text-xs text-slate-500 uppercase font-bold tracking-wider block">
                  Staff Member
                </span>
                <span className="font-medium text-slate-800">
                  {selectedAnomaly.staff_name} ({selectedAnomaly.staff_email || selectedAnomaly.user_id})
                </span>
              </div>

              <div>
                <span className="text-xs text-slate-500 uppercase font-bold tracking-wider block">
                  Anomaly Type & Description
                </span>
                <span className="font-mono text-xs font-bold text-slate-900 block">
                  {selectedAnomaly.anomaly_type}
                </span>
                <p className="text-slate-700 mt-1">{selectedAnomaly.description}</p>
              </div>

              <div>
                <span className="text-xs text-slate-500 uppercase font-bold tracking-wider block">
                  Attendance Record Reference
                </span>
                <p className="text-xs font-mono text-slate-600 bg-slate-50 p-2 rounded border border-slate-200">
                  Attendance ID: {selectedAnomaly.attendance_id}
                  <br />
                  Work Date: {selectedAnomaly.work_date || 'N/A'}
                  <br />
                  Clock-in: {selectedAnomaly.clock_in_at || 'N/A'}
                  <br />
                  Clock-out: {selectedAnomaly.clock_out_at || 'N/A'}
                </p>
              </div>

              <div>
                <span className="text-xs text-slate-500 uppercase font-bold tracking-wider block">
                  Evidence Facts (JSON)
                </span>
                <pre className="text-xs font-mono bg-slate-900 text-emerald-400 p-3 rounded-lg overflow-x-auto max-h-48 mt-1">
                  {(() => {
                    try {
                      return JSON.stringify(JSON.parse(selectedAnomaly.evidence_json), null, 2);
                    } catch {
                      return selectedAnomaly.evidence_json;
                    }
                  })()}
                </pre>
              </div>

              {selectedAnomaly.review_note && (
                <div>
                  <span className="text-xs text-slate-500 uppercase font-bold tracking-wider block">
                    Review Note
                  </span>
                  <p className="text-xs text-slate-800 italic bg-amber-50 p-2.5 rounded border border-amber-200 mt-1">
                    {selectedAnomaly.review_note}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Reviewed by: {selectedAnomaly.reviewer_name || selectedAnomaly.reviewed_by} at{' '}
                    {selectedAnomaly.reviewed_at}
                  </p>
                </div>
              )}

              <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-lg text-xs text-blue-900 flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-blue-600 flex-shrink-0 mt-0.5" />
                <span>
                  <strong>SAA Flag-Only Policy:</strong> Attendance records remain permanent and immutable.
                  Resolving or dismissing flags leaves the underlying attendance row intact.
                </span>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                onClick={() => setSelectedAnomaly(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-medium transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Action Review Note Modal */}
      {actionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200">
            <h3 className="font-bold text-slate-900 text-base">
              {actionModal.action === 'resolve' ? 'Resolve Anomaly Flag' : 'Dismiss Anomaly Flag'}
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              {actionModal.action === 'resolve'
                ? 'Mark this anomaly resolved after review. Optional review note.'
                : 'Dismiss this anomaly flag. A review note explaining the dismissal is required.'}
            </p>

            <div className="mt-4">
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Review Note {actionModal.action === 'dismiss' ? '(Required)' : '(Optional)'}
              </label>
              <textarea
                value={reviewNoteInput}
                onChange={(e) => setReviewNoteInput(e.target.value)}
                placeholder={
                  actionModal.action === 'dismiss'
                    ? 'Enter reason for dismissal (e.g. verified church ministry assignment)...'
                    : 'Enter review details or resolution note...'
                }
                rows={3}
                className="w-full text-xs border border-slate-200 rounded-lg p-2.5 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
              />
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setActionModal(null)}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmAction}
                disabled={submittingAction || (actionModal.action === 'dismiss' && !reviewNoteInput.trim())}
                className={`px-4 py-1.5 text-xs font-semibold rounded-lg text-white transition disabled:opacity-50 ${
                  actionModal.action === 'resolve'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-slate-700 hover:bg-slate-800'
                }`}
              >
                {submittingAction ? 'Saving...' : actionModal.action === 'resolve' ? 'Resolve Flag' : 'Dismiss Flag'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
