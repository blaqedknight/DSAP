import React, { useState, useEffect } from 'react';
import {
  OfflineSettingsState,
  OfflineEventItem,
  OfflineDeviceKeyItem,
} from '../types';

interface AdminOfflineReviewProps {
  onBack?: () => void;
  onRefreshCount?: () => void;
}

export const AdminOfflineReview: React.FC<AdminOfflineReviewProps> = ({
  onRefreshCount,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'events' | 'keys' | 'settings'>('events');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [events, setEvents] = useState<OfflineEventItem[]>([]);
  const [deviceKeys, setDeviceKeys] = useState<OfflineDeviceKeyItem[]>([]);
  const [settings, setSettings] = useState<OfflineSettingsState | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Rejection Modal State
  const [rejectingEvent, setRejectingEvent] = useState<OfflineEventItem | null>(null);
  const [rejectionNote, setRejectionNote] = useState<string>('');
  const [actionLoading, setActionLoading] = useState<boolean>(false);

  // Settings form state
  const [settingsEnabled, setSettingsEnabled] = useState<boolean>(false);
  const [settingsMaxAge, setSettingsMaxAge] = useState<number>(24);
  const [savingSettings, setSavingSettings] = useState<boolean>(false);

  const fetchEvents = async () => {
    setLoading(true);
    try {
      const url = statusFilter === 'all'
        ? '/api/admin/offline/events'
        : `/api/admin/offline/events?status=${statusFilter}`;
      const res = await fetch(url);
      const data = await res.json();
      if (data.ok) {
        setEvents(data.events || []);
      }
    } catch (err: any) {
      console.error('Failed to fetch offline events:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchDeviceKeys = async () => {
    try {
      const res = await fetch('/api/admin/offline/device-keys');
      const data = await res.json();
      if (data.ok) {
        setDeviceKeys(data.device_keys || []);
      }
    } catch (err: any) {
      console.error('Failed to fetch device keys:', err);
    }
  };

  const fetchSettings = async () => {
    try {
      const res = await fetch('/api/admin/offline/settings');
      const data = await res.json();
      if (data.ok && data.settings) {
        setSettings(data.settings);
        setSettingsEnabled(Boolean(data.settings.offline_capture_enabled));
        setSettingsMaxAge(Number(data.settings.offline_max_age_hours) || 24);
      }
    } catch (err: any) {
      console.error('Failed to fetch offline settings:', err);
    }
  };

  useEffect(() => {
    fetchEvents();
    fetchDeviceKeys();
    fetchSettings();
  }, [statusFilter]);

  const handleApprove = async (event: OfflineEventItem) => {
    if (!window.confirm(`Approve offline ${event.action.replace('_', ' ')} for ${event.staff_name || 'staff member'}? This will promote it to confirmed attendance and append it to the integrity chain.`)) {
      return;
    }

    setActionLoading(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/offline/events/${event.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve' }),
      });
      const data = await res.json();
      if (data.ok) {
        setMessage({ type: 'success', text: `Event approved successfully. Promoted to confirmed attendance and chained.` });
        fetchEvents();
        if (onRefreshCount) onRefreshCount();
      } else {
        setMessage({ type: 'error', text: data.error || 'Failed to approve event.' });
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Server error while approving event.' });
    } finally {
      setActionLoading(false);
    }
  };

  const submitReject = async () => {
    if (!rejectingEvent) return;
    if (!rejectionNote.trim()) {
      setMessage({ type: 'error', text: 'A review note is strictly required when rejecting an offline event.' });
      return;
    }

    setActionLoading(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/offline/events/${rejectingEvent.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reject',
          review_note: rejectionNote.trim(),
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setMessage({ type: 'success', text: `Event rejected. Safe rejection reason preserved in review record.` });
        setRejectingEvent(null);
        setRejectionNote('');
        fetchEvents();
        if (onRefreshCount) onRefreshCount();
      } else {
        setMessage({ type: 'error', text: data.error || 'Failed to reject event.' });
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Server error while rejecting event.' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleRevokeKey = async (key: OfflineDeviceKeyItem) => {
    const reason = window.prompt(`Revoke event-signing key for ${key.staff_name || 'staff member'}? Enter revocation reason:`, 'Administrative key revocation');
    if (reason === null) return;

    try {
      const res = await fetch(`/api/admin/offline/device-keys/${key.device_key_id}/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      const data = await res.json();
      if (data.ok) {
        setMessage({ type: 'success', text: `Device key ${key.device_key_id} revoked.` });
        fetchDeviceKeys();
      } else {
        setMessage({ type: 'error', text: data.error || 'Failed to revoke key.' });
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Server error revoking key.' });
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setMessage(null);
    try {
      const res = await fetch('/api/admin/offline/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          offline_capture_enabled: settingsEnabled,
          offline_max_age_hours: Number(settingsMaxAge),
          offline_review_required: true,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setMessage({ type: 'success', text: 'Offline capture policy updated successfully.' });
        setSettings(data.settings);
      } else {
        setMessage({ type: 'error', text: data.error || 'Failed to update settings.' });
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Server error updating settings.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const pendingCount = events.filter((e) => e.status === 'pending').length;

  return (
    <div className="space-y-6">
      {/* Policy Mandate Banner */}
      <div className="bg-amber-950/40 border border-amber-500/40 rounded-xl p-4 text-amber-200 text-sm flex items-start gap-3 shadow-md">
        <span className="text-xl">⚠️</span>
        <div className="space-y-1">
          <p className="font-semibold text-amber-300">
            SAA Provisional Attendance Model & Policy
          </p>
          <p className="text-xs text-amber-200/90 leading-relaxed">
            “Offline clocking is provisional. When the connection returns, the event will be checked and must be reviewed by an administrator before it is included in final payroll.”
            Pending offline events are strictly excluded from final worked hours and marked with provisional labels.
          </p>
        </div>
      </div>

      {message && (
        <div
          className={`p-4 rounded-xl border text-sm flex items-center justify-between ${
            message.type === 'success'
              ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-950/40 border-rose-500/40 text-rose-200'
          }`}
        >
          <span>{message.text}</span>
          <button
            onClick={() => setMessage(null)}
            className="text-xs opacity-75 hover:opacity-100 underline ml-4"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Sub tabs */}
      <div className="flex border-b border-fort-mint/20 space-x-2">
        <button
          onClick={() => setActiveSubTab('events')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${
            activeSubTab === 'events'
              ? 'border-fort-mint text-fort-mint'
              : 'border-transparent text-gray-400 hover:text-gray-200'
          }`}
        >
          <span>Provisional Events Review</span>
          {pendingCount > 0 && (
            <span className="bg-amber-500/30 text-amber-300 text-xs px-2 py-0.5 rounded-full border border-amber-500/40">
              {pendingCount} pending
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveSubTab('keys')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${
            activeSubTab === 'keys'
              ? 'border-fort-mint text-fort-mint'
              : 'border-transparent text-gray-400 hover:text-gray-200'
          }`}
        >
          <span>Device Event Keys</span>
          <span className="bg-fort-mint/10 text-fort-mint text-xs px-2 py-0.5 rounded-full">
            {deviceKeys.length}
          </span>
        </button>

        <button
          onClick={() => setActiveSubTab('settings')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeSubTab === 'settings'
              ? 'border-fort-mint text-fort-mint'
              : 'border-transparent text-gray-400 hover:text-gray-200'
          }`}
        >
          Offline Settings
        </button>
      </div>

      {/* SUB-TAB 1: EVENTS REVIEW */}
      {activeSubTab === 'events' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 bg-fort-slate/40 p-3 rounded-xl border border-fort-mint/10">
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-400 uppercase font-semibold">Filter Status:</span>
              {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1 text-xs rounded-lg font-medium transition-colors ${
                    statusFilter === st
                      ? 'bg-fort-mint text-fort-dark font-semibold shadow-sm'
                      : 'bg-fort-slate/80 text-gray-300 hover:bg-fort-slate border border-fort-mint/10'
                  }`}
                >
                  {st.toUpperCase()}
                </button>
              ))}
            </div>

            <button
              onClick={() => fetchEvents()}
              disabled={loading}
              className="px-3 py-1.5 bg-fort-slate text-xs text-gray-300 hover:text-white rounded-lg border border-fort-mint/20 hover:bg-fort-slate/80 transition-colors"
            >
              {loading ? 'Refreshing...' : '↻ Refresh List'}
            </button>
          </div>

          {events.length === 0 ? (
            <div className="text-center py-12 bg-fort-slate/20 rounded-xl border border-fort-mint/10 text-gray-400">
              <p className="text-sm">No offline attendance events found matching "{statusFilter}".</p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-fort-mint/20 shadow-lg">
              <table className="w-full text-left text-xs text-gray-300">
                <thead className="bg-fort-slate/90 text-gray-300 uppercase tracking-wider font-semibold border-b border-fort-mint/20">
                  <tr>
                    <th className="py-3 px-3">Staff Member</th>
                    <th className="py-3 px-3">Event Type</th>
                    <th className="py-3 px-3">Client Time (WAT)</th>
                    <th className="py-3 px-3">Server Sync</th>
                    <th className="py-3 px-3">Geofence Status</th>
                    <th className="py-3 px-3">Accuracy</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3 text-right">Review Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-fort-mint/10 bg-fort-dark/60">
                  {events.map((ev) => {
                    const clientTime = new Date(ev.client_event_time);
                    const serverTime = new Date(ev.server_received_at);
                    const delaySec = Math.max(0, Math.round((serverTime.getTime() - clientTime.getTime()) / 1000));
                    const delayMin = Math.round(delaySec / 60);

                    return (
                      <tr key={ev.id} className="hover:bg-fort-mint/5 transition-colors">
                        <td className="py-3 px-3">
                          <div className="font-semibold text-white">{ev.staff_name || 'Staff Member'}</div>
                          <div className="text-[10px] text-gray-400">{ev.staff_email}</div>
                          <div className="text-[10px] text-gray-500 font-mono mt-0.5">Key: {ev.device_key_id.slice(0, 14)}...</div>
                        </td>
                        <td className="py-3 px-3 font-semibold">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                              ev.action === 'clock_in'
                                ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/30'
                                : 'bg-blue-950/80 text-blue-300 border border-blue-500/30'
                            }`}
                          >
                            {ev.action === 'clock_in' ? 'CLOCK IN' : 'CLOCK OUT'}
                          </span>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div>{ev.work_date}</div>
                          <div className="text-gray-400 font-mono">{clientTime.toLocaleTimeString()}</div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-mono text-gray-300">{serverTime.toLocaleTimeString()}</div>
                          <div className="text-[10px] text-amber-400/80">+{delayMin} min latency</div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-2 h-2 rounded-full ${
                                ev.inside_geofence ? 'bg-emerald-400' : 'bg-rose-400'
                              }`}
                            />
                            <span>{ev.inside_geofence ? 'Inside Site' : 'Outside Geofence'}</span>
                          </div>
                          <div className="text-[10px] text-gray-400 font-mono">
                            {ev.server_calculated_distance_m.toFixed(1)}m from site
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono text-gray-300 whitespace-nowrap">
                          ±{ev.accuracy.toFixed(1)}m
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {ev.status === 'pending' && (
                            <div className="space-y-1">
                              <span className="inline-block bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold px-2 py-0.5 rounded">
                                OFFLINE CAPTURE (PROVISIONAL)
                              </span>
                              <div className="text-[10px] text-gray-400 font-medium">PENDING REVIEW</div>
                              <div className="text-[9px] text-rose-400/90 font-mono">EXCLUDED FROM PAYROLL</div>
                            </div>
                          )}
                          {ev.status === 'approved' && (
                            <div className="space-y-1">
                              <span className="inline-block bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold px-2 py-0.5 rounded">
                                APPROVED
                              </span>
                              {ev.reviewed_at && (
                                <div className="text-[9px] text-gray-400">
                                  Approved {new Date(ev.reviewed_at).toLocaleDateString()}
                                </div>
                              )}
                            </div>
                          )}
                          {ev.status === 'rejected' && (
                            <div className="space-y-1">
                              <span className="inline-block bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-bold px-2 py-0.5 rounded">
                                REJECTED
                              </span>
                              {ev.rejection_reason && (
                                <div className="text-[10px] text-rose-300/90 italic max-w-xs truncate">
                                  "{ev.rejection_reason}"
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          {ev.status === 'pending' ? (
                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={() => handleApprove(ev)}
                                disabled={actionLoading}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded text-xs transition-colors shadow-sm"
                              >
                                Approve
                              </button>
                              <button
                                onClick={() => {
                                  setRejectingEvent(ev);
                                  setRejectionNote('');
                                }}
                                disabled={actionLoading}
                                className="px-2.5 py-1 bg-rose-700/80 hover:bg-rose-600 text-white font-semibold rounded text-xs transition-colors shadow-sm"
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span className="text-gray-500 text-xs italic">Reviewed</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: DEVICE EVENT KEYS */}
      {activeSubTab === 'keys' && (
        <div className="space-y-4">
          <div className="bg-fort-slate/40 p-4 rounded-xl border border-fort-mint/10 text-xs text-gray-300">
            <h4 className="font-semibold text-fort-mint mb-1">ECDSA Device Signing Keys (Public-Key Cryptography)</h4>
            <p className="text-gray-400 leading-relaxed">
              When staff sign in online, the browser generates an ECDSA P-256 keypair locally in hardware-isolated IndexedDB storage.
              Only the public key is sent to the server. Private keys never leave the staff member's device.
              If a device is lost or compromised, administrators can revoke the key immediately.
            </p>
          </div>

          <div className="overflow-x-auto rounded-xl border border-fort-mint/20 shadow-lg">
            <table className="w-full text-left text-xs text-gray-300">
              <thead className="bg-fort-slate/90 text-gray-300 uppercase tracking-wider font-semibold border-b border-fort-mint/20">
                <tr>
                  <th className="py-3 px-3">Staff Member</th>
                  <th className="py-3 px-3">Device Key ID</th>
                  <th className="py-3 px-3">Device Name</th>
                  <th className="py-3 px-3">Algorithm</th>
                  <th className="py-3 px-3">Registered At</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Revocation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-fort-mint/10 bg-fort-dark/60">
                {deviceKeys.map((dk) => (
                  <tr key={dk.id} className="hover:bg-fort-mint/5 transition-colors">
                    <td className="py-3 px-3">
                      <div className="font-semibold text-white">{dk.staff_name || 'Staff Member'}</div>
                      <div className="text-[10px] text-gray-400">{dk.staff_email}</div>
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-fort-mint">
                      {dk.device_key_id}
                    </td>
                    <td className="py-3 px-3 text-gray-300">
                      {dk.device_name || 'Generic Device'}
                    </td>
                    <td className="py-3 px-3 font-mono text-[10px] text-gray-400">
                      {dk.algorithm}
                    </td>
                    <td className="py-3 px-3 text-gray-400 whitespace-nowrap">
                      {new Date(dk.created_at).toLocaleDateString()}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {dk.status === 'active' ? (
                        <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold px-2 py-0.5 rounded">
                          ACTIVE
                        </span>
                      ) : (
                        <span className="bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-bold px-2 py-0.5 rounded">
                          REVOKED
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right">
                      {dk.status === 'active' ? (
                        <button
                          onClick={() => handleRevokeKey(dk)}
                          className="px-2.5 py-1 bg-rose-900/60 hover:bg-rose-700 text-rose-200 border border-rose-500/30 rounded text-xs transition-colors"
                        >
                          Revoke Key
                        </button>
                      ) : (
                        <span className="text-[10px] text-gray-500 italic">
                          {dk.revocation_reason ? `Revoked: ${dk.revocation_reason}` : 'Revoked'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: OFFLINE SETTINGS */}
      {activeSubTab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="bg-fort-slate/30 border border-fort-mint/20 rounded-xl p-6 space-y-6 max-w-xl">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-white">Organisation Offline Capture Settings</h3>
            <p className="text-xs text-gray-400">
              Configure parameters governing offline attendance acceptance and maximum event age.
            </p>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between p-3.5 bg-fort-slate/60 rounded-lg border border-fort-mint/10">
              <div className="space-y-0.5">
                <label className="text-sm font-medium text-white block">
                  Enable Offline Clocking
                </label>
                <p className="text-xs text-gray-400">
                  Allows staff members with provisioned event keys to queue attendance when disconnected.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settingsEnabled}
                onChange={(e) => setSettingsEnabled(e.target.checked)}
                className="w-5 h-5 text-fort-mint rounded border-gray-600 focus:ring-fort-mint bg-fort-dark cursor-pointer"
              />
            </div>

            <div className="space-y-1.5 p-3.5 bg-fort-slate/60 rounded-lg border border-fort-mint/10">
              <label className="text-sm font-medium text-white block">
                Maximum Event Age (Hours)
              </label>
              <p className="text-xs text-gray-400">
                Events older than this threshold when received by the server are automatically rejected.
              </p>
              <input
                type="number"
                min="1"
                max="168"
                value={settingsMaxAge}
                onChange={(e) => setSettingsMaxAge(Number(e.target.value))}
                className="w-full mt-2 px-3 py-2 bg-fort-dark border border-fort-mint/20 rounded-lg text-white text-sm focus:outline-none focus:border-fort-mint"
              />
            </div>

            <div className="p-3.5 bg-fort-slate/60 rounded-lg border border-fort-mint/10 flex items-center justify-between">
              <div className="space-y-0.5">
                <span className="text-sm font-medium text-white block">
                  Mandatory Administrator Review
                </span>
                <p className="text-xs text-gray-400">
                  Per church owner decision, offline events are strictly provisional and must be reviewed by an administrator.
                </p>
              </div>
              <span className="text-xs font-mono font-bold text-emerald-400 bg-emerald-950/60 px-2 py-1 rounded border border-emerald-500/30">
                ENFORCED (TRUE)
              </span>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingSettings}
              className="px-5 py-2.5 bg-fort-mint text-fort-dark font-bold text-sm rounded-lg hover:bg-fort-mint/90 transition-colors shadow-md disabled:opacity-50"
            >
              {savingSettings ? 'Saving...' : 'Save Offline Settings'}
            </button>
          </div>
        </form>
      )}

      {/* REJECTION REASON MODAL */}
      {rejectingEvent && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-fort-dark border border-fort-mint/30 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <span className="text-rose-400">⛔</span> Reject Offline Attendance Event
              </h3>
              <p className="text-xs text-gray-400">
                Rejection permanently marks the provisional event as rejected and preserves the reason in the review record.
              </p>
            </div>

            <div className="bg-fort-slate/40 p-3 rounded-xl border border-fort-mint/10 text-xs space-y-1 text-gray-300">
              <div><span className="text-gray-400">Staff:</span> {rejectingEvent.staff_name}</div>
              <div><span className="text-gray-400">Action:</span> {rejectingEvent.action.toUpperCase()}</div>
              <div><span className="text-gray-400">Client Time:</span> {new Date(rejectingEvent.client_event_time).toLocaleString()}</div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-gray-300 block">
                Review Note / Rejection Reason (Mandatory):
              </label>
              <textarea
                value={rejectionNote}
                onChange={(e) => setRejectionNote(e.target.value)}
                placeholder="e.g. Attendance was already recorded manually; staff was marked on approved leave; GPS distance discrepancy."
                rows={3}
                className="w-full px-3 py-2 bg-fort-slate/80 border border-fort-mint/20 rounded-lg text-white text-xs focus:outline-none focus:border-rose-400"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setRejectingEvent(null);
                  setRejectionNote('');
                }}
                disabled={actionLoading}
                className="px-4 py-2 bg-fort-slate hover:bg-fort-slate/80 text-gray-300 rounded-lg text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={submitReject}
                disabled={actionLoading || !rejectionNote.trim()}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-bold disabled:opacity-50"
              >
                {actionLoading ? 'Rejecting...' : 'Confirm Rejection'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
