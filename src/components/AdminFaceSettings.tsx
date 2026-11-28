import React, { useState, useEffect, useCallback } from 'react';
import { Shield, ShieldAlert, CheckCircle, AlertTriangle, UserCheck, Key, Lock, Trash2 } from 'lucide-react';
import { OrganisationFaceSettings, StaffFaceCredential } from '../types';

interface AdminFaceSettingsProps {
  onNotify?: (message: string, type: 'success' | 'error' | 'info') => void;
}

export const AdminFaceSettings: React.FC<AdminFaceSettingsProps> = ({ onNotify }) => {
  const [settings, setSettings] = useState<OrganisationFaceSettings | null>(null);
  const [credentials, setCredentials] = useState<StaffFaceCredential[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Activation Gate Form State
  const [accountableName, setAccountableName] = useState('');
  const [policyConsentChecked, setPolicyConsentChecked] = useState(true);
  const [refusalAltChecked, setRefusalAltChecked] = useState(true);
  const [deviceOnlyChecked, setDeviceOnlyChecked] = useState(true);
  const [confirmActivation, setConfirmActivation] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fetchSettingsAndCredentials = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const [resSettings, resCreds] = await Promise.all([
        fetch('/api/admin/face/settings', { credentials: 'include' }),
        fetch('/api/admin/face/credentials', { credentials: 'include' }),
      ]);

      if (resSettings.ok) {
        const data = await resSettings.json();
        setSettings(data.settings);
        setAccountableName(data.settings?.face_accountable_person_name || '');
      }

      if (resCreds.ok) {
        const dataCreds = await resCreds.json();
        setCredentials(dataCreds.credentials || []);
      }
    } catch {
      setErrorMessage('Failed to load face verification settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSettingsAndCredentials();
  }, [fetchSettingsAndCredentials]);

  const handleToggleFaceVerification = async (enable: boolean) => {
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const payload: any = {
        face_enabled: enable,
      };

      if (enable) {
        payload.face_accountable_person_name = accountableName.trim();
        payload.confirm_activation = confirmActivation;
      }

      const res = await fetch('/api/admin/face/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update face verification settings.');
      }

      setSettings(data.settings);
      if (onNotify) {
        onNotify(data.message || (enable ? 'Face verification activated.' : 'Face verification disabled.'), 'success');
      }
      await fetchSettingsAndCredentials();
    } catch (err: any) {
      setErrorMessage(err.message || 'An error occurred.');
      if (onNotify) {
        onNotify(err.message, 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokeCredential = async (userId: string, staffName: string) => {
    if (!window.confirm(`Revoke on-device face verification for ${staffName}? They will continue clocking in using password and geofence.`)) {
      return;
    }

    try {
      const res = await fetch('/api/admin/face/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ user_id: userId, reason: 'admin_manual_revocation' }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to revoke credential.');
      }

      if (onNotify) {
        onNotify(`Face verification revoked for ${staffName}.`, 'success');
      }
      await fetchSettingsAndCredentials();
    } catch (err: any) {
      alert(err.message || 'Failed to revoke credential.');
    }
  };

  if (loading) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 text-center text-slate-400">
        Loading face verification settings...
      </div>
    );
  }

  const isEnabled = Boolean(settings?.face_enabled);

  return (
    <div className="space-y-6">
      {/* Settings Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 shadow-sm">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800 mb-6">
          <div className="flex items-center space-x-3">
            <div className={`p-2 rounded-lg ${isEnabled ? 'bg-emerald-500/10 text-emerald-400' : 'bg-amber-500/10 text-amber-400'}`}>
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white">On-Device Face Verification</h2>
              <p className="text-xs text-slate-400">
                Privacy-preserving biometric attendance verification (Device-Only)
              </p>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            <span
              id="face-settings-status-badge"
              className={`px-3 py-1 text-xs font-semibold rounded-full border ${
                isEnabled
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                  : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
              }`}
            >
              {isEnabled ? 'Active' : 'Disabled (Pending Church Activation)'}
            </span>
          </div>
        </div>

        {/* Error Notice */}
        {errorMessage && (
          <div className="mb-6 p-4 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-start space-x-3 text-rose-400 text-sm">
            <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
            <div>{errorMessage}</div>
          </div>
        )}

        {/* Disabled Notice & Activation Gate */}
        {!isEnabled ? (
          <div className="space-y-6">
            <div className="p-4 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-300 text-sm flex items-start space-x-3">
              <ShieldAlert className="w-5 h-5 flex-shrink-0 mt-0.5 text-amber-400" />
              <div>
                <strong className="block font-medium mb-1">
                  Face verification is currently disabled. An accountable church administrator must be named before this feature can be activated.
                </strong>
                <p className="text-xs text-amber-400/80 leading-relaxed">
                  Under the church biometric policy, face templates remain strictly on staff personal devices and are never uploaded to church or cloud servers. Activation requires naming an accountable church leader and confirming the refusal alternative.
                </p>
              </div>
            </div>

            {/* Activation Gate Form */}
            <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-5 space-y-4">
              <h3 className="text-sm font-semibold text-white uppercase tracking-wider flex items-center space-x-2">
                <Lock className="w-4 h-4 text-emerald-400" />
                <span>Church Activation Gate</span>
              </h3>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Accountable Church Administrator Name <span className="text-rose-400">*</span>
                </label>
                <input
                  id="face-accountable-name-input"
                  type="text"
                  value={accountableName}
                  onChange={(e) => setAccountableName(e.target.value)}
                  placeholder="e.g. Pastor Daniel Akinwunmi / Deacon John Doe"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
                <p className="text-xs text-slate-500 mt-1">
                  The named church leader accountable for biometric oversight and staff consent.
                </p>
              </div>

              {/* Policy Checkboxes */}
              <div className="space-y-2.5 pt-2 border-t border-slate-800">
                <label className="flex items-start space-x-2.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={policyConsentChecked}
                    onChange={(e) => setPolicyConsentChecked(e.target.checked)}
                    className="mt-0.5 rounded border-slate-700 text-emerald-500 focus:ring-emerald-500/30"
                  />
                  <span>
                    <strong>Explicit Staff Opt-In:</strong> Staff must voluntarily enrol on their own device. No automatic or coerced enrolment.
                  </span>
                </label>

                <label className="flex items-start space-x-2.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={refusalAltChecked}
                    onChange={(e) => setRefusalAltChecked(e.target.checked)}
                    className="mt-0.5 rounded border-slate-700 text-emerald-500 focus:ring-emerald-500/30"
                  />
                  <span>
                    <strong>Refusal Alternative:</strong> Staff who decline face verification continue using password + geofence with zero penalty.
                  </span>
                </label>

                <label className="flex items-start space-x-2.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deviceOnlyChecked}
                    onChange={(e) => setDeviceOnlyChecked(e.target.checked)}
                    className="mt-0.5 rounded border-slate-700 text-emerald-500 focus:ring-emerald-500/30"
                  />
                  <span>
                    <strong>Device-Only Retention:</strong> Face templates and camera frames remain exclusively on the user device and are never sent to church servers.
                  </span>
                </label>

                <label className="flex items-start space-x-2.5 text-xs text-emerald-300 font-medium cursor-pointer pt-2">
                  <input
                    id="face-confirm-activation-checkbox"
                    type="checkbox"
                    checked={confirmActivation}
                    onChange={(e) => setConfirmActivation(e.target.checked)}
                    className="mt-0.5 rounded border-slate-700 text-emerald-500 focus:ring-emerald-500/30"
                  />
                  <span>
                    I confirm that the church governance policies are established and authorize activation of face verification.
                  </span>
                </label>
              </div>

              <div className="pt-2">
                <button
                  id="face-activate-button"
                  onClick={() => handleToggleFaceVerification(true)}
                  disabled={
                    submitting ||
                    !accountableName.trim() ||
                    !policyConsentChecked ||
                    !refusalAltChecked ||
                    !deviceOnlyChecked ||
                    !confirmActivation
                  }
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg shadow transition"
                >
                  {submitting ? 'Activating...' : 'Authorize & Activate Face Verification'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-4 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-sm flex items-start space-x-3">
              <CheckCircle className="w-5 h-5 flex-shrink-0 mt-0.5 text-emerald-400" />
              <div>
                <strong className="block font-medium mb-1">
                  Face verification is active for this organisation.
                </strong>
                <p className="text-xs text-emerald-400/80">
                  Accountable Church Administrator: <strong>{settings?.face_accountable_person_name}</strong>  
                  (Activated {settings?.face_enabled_at ? new Date(settings.face_enabled_at).toLocaleDateString() : 'Recently'})
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-3 pt-2">
              <button
                id="face-deactivate-button"
                onClick={() => handleToggleFaceVerification(false)}
                disabled={submitting}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow transition"
              >
                {submitting ? 'Deactivating...' : 'Deactivate Face Verification'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Enrolled Staff Devices Table (Only non-biometric metadata) */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-semibold text-white flex items-center space-x-2">
              <UserCheck className="w-5 h-5 text-emerald-400" />
              <span>Staff Enrolment Status</span>
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Public device key registrations. Biometric templates are stored on staff devices only and are never visible or exported.
            </p>
          </div>
          <span className="text-xs bg-slate-800 text-slate-300 px-2.5 py-1 rounded-md">
            {credentials.filter((c) => c.is_active).length} Active Enrolments
          </span>
        </div>

        {credentials.length === 0 ? (
          <div className="text-center py-8 text-xs text-slate-500 border border-dashed border-slate-800 rounded-lg">
            No staff members have enrolled a device for face verification.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-950 text-slate-400 uppercase font-medium border-b border-slate-800">
                <tr>
                  <th className="py-2.5 px-3">Staff Member</th>
                  <th className="py-2.5 px-3">Device Key ID</th>
                  <th className="py-2.5 px-3">Consent Date</th>
                  <th className="py-2.5 px-3">Last Verified</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {credentials.map((cred) => (
                  <tr key={cred.id || cred.device_key_id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-3 font-medium text-white">
                      <div>{cred.full_name || 'Staff Member'}</div>
                      <div className="text-[11px] text-slate-500">{cred.email}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400">
                      <span className="flex items-center space-x-1">
                        <Key className="w-3 h-3 text-slate-500" />
                        <span>{cred.device_key_id.slice(0, 16)}...</span>
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-400">
                      {cred.consent_at ? new Date(cred.consent_at).toLocaleDateString() : '--'}
                      <span className="text-[10px] text-slate-500 block">ver {cred.consent_version}</span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-400">
                      {cred.last_verified_at ? new Date(cred.last_verified_at).toLocaleDateString() : 'Never'}
                    </td>
                    <td className="py-2.5 px-3">
                      {cred.is_active ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                          Active
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-rose-500/10 text-rose-400 border border-rose-500/20">
                          Revoked
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {cred.is_active && (
                        <button
                          onClick={() => handleRevokeCredential(cred.user_id!, cred.full_name || 'Staff')}
                          className="px-2.5 py-1 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 rounded text-[11px] font-medium transition inline-flex items-center space-x-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Revoke Key</span>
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
    </div>
  );
};
