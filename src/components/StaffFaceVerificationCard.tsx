import React, { useState, useEffect, useCallback } from 'react';
import { Shield, ShieldAlert, CheckCircle, Camera, Trash2, Key, Info } from 'lucide-react';
import { StaffFaceCredential } from '../types';
import { StaffFaceModal } from './StaffFaceModal';
import { deleteLocalFaceData } from '../utils/faceBiometrics';

interface StaffFaceVerificationCardProps {
  userId: string;
  onNotify?: (message: string, type: 'success' | 'error' | 'info') => void;
}

export const StaffFaceVerificationCard: React.FC<StaffFaceVerificationCardProps> = ({
  userId,
  onNotify,
}) => {
  const [orgFaceEnabled, setOrgFaceEnabled] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string>('');
  const [credential, setCredential] = useState<StaffFaceCredential | null>(null);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [modalMode, setModalMode] = useState<'enrol' | 'verify'>('enrol');

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      const [resStatus, resCred] = await Promise.all([
        fetch('/api/face/status', { credentials: 'include' }),
        fetch('/api/staff/face/credential', { credentials: 'include' }),
      ]);

      if (resStatus.ok) {
        const dataStatus = await resStatus.json();
        setOrgFaceEnabled(Boolean(dataStatus.face_enabled));
        setStatusNotice(dataStatus.notice || '');
      }

      if (resCred.ok) {
        const dataCred = await resCred.json();
        setCredential(dataCred.credential || null);
      }
    } catch {
      // Benign fallback
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  const handleRevoke = async () => {
    if (!window.confirm('Are you sure you want to delete your local face template and opt out of face verification? You will continue clocking in using password and geofence.')) {
      return;
    }

    try {
      // 1. Delete local template and private key from device IndexedDB
      await deleteLocalFaceData(userId);

      // 2. Notify church server to invalidate public key metadata
      await fetch('/api/staff/face/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      });

      if (onNotify) {
        onNotify('Local face template deleted and credential revoked.', 'info');
      }
      await fetchStatus();
    } catch {
      alert('Failed to revoke face credential.');
    }
  };

  if (loading) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 text-center text-xs text-slate-500">
        Checking biometric verification status...
      </div>
    );
  }

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between pb-3 border-b border-slate-800">
        <div className="flex items-center space-x-2.5">
          <div className={`p-2 rounded-lg ${orgFaceEnabled ? 'bg-emerald-500/10 text-emerald-400' : 'bg-amber-500/10 text-amber-400'}`}>
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">On-Device Face Verification</h3>
            <p className="text-xs text-slate-400">Strictly device-only biometric template</p>
          </div>
        </div>

        <span
          id="staff-face-status-badge"
          className={`px-2.5 py-0.5 text-xs font-semibold rounded-full border ${
            !orgFaceEnabled
              ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
              : credential
              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
              : 'bg-slate-800 text-slate-400 border-slate-700'
          }`}
        >
          {!orgFaceEnabled
            ? 'Disabled'
            : credential
            ? 'Enrolled on this Device'
            : 'Not Enrolled'}
        </span>
      </div>

      {/* When Feature is Disabled by Organisation (Default Production State) */}
      {!orgFaceEnabled ? (
        <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300 flex items-start space-x-2.5">
          <ShieldAlert className="w-4 h-4 flex-shrink-0 mt-0.5 text-amber-400" />
          <div>
            <strong>Face verification is currently disabled. An accountable church administrator must be named before this feature can be activated.</strong>
            <p className="text-[11px] text-amber-400/80 mt-1">
              Your attendance clock-in continues using standard password authentication and church geofence checks. No biometric data is collected.
            </p>
          </div>
        </div>
      ) : (
        /* When Feature is Active for Organisation */
        <div className="space-y-3">
          {credential ? (
            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-300 flex items-start space-x-2">
                <CheckCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-emerald-400" />
                <div>
                  <strong>Enrolled for On-Device Face Clock-In</strong>
                  <p className="text-[11px] text-emerald-400/80 mt-0.5">
                    Your face template is encrypted and stored locally in this browser. The church server holds only your device public key.
                  </p>
                </div>
              </div>

              <div className="bg-slate-950 p-3 rounded-lg text-xs space-y-1.5 text-slate-400 border border-slate-800/80">
                <div className="flex justify-between">
                  <span>Device Key ID:</span>
                  <span className="font-mono text-slate-300">{credential.device_key_id.slice(0, 18)}...</span>
                </div>
                <div className="flex justify-between">
                  <span>Consent Date:</span>
                  <span className="text-slate-300">{new Date(credential.consent_at).toLocaleDateString()}</span>
                </div>
                <div className="flex justify-between">
                  <span>Policy Version:</span>
                  <span className="text-slate-300">{credential.consent_version}</span>
                </div>
                {credential.last_verified_at && (
                  <div className="flex justify-between">
                    <span>Last Verified:</span>
                    <span className="text-slate-300">{new Date(credential.last_verified_at).toLocaleString()}</span>
                  </div>
                )}
              </div>

              <div className="flex items-center space-x-2 pt-1">
                <button
                  id="staff-face-reenrol-button"
                  onClick={() => {
                    setModalMode('enrol');
                    setShowModal(true);
                  }}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white text-xs font-medium rounded-lg transition"
                >
                  Re-Enrol Face
                </button>
                <button
                  id="staff-face-revoke-button"
                  onClick={handleRevoke}
                  className="px-3 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 text-xs font-medium rounded-lg transition inline-flex items-center space-x-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Template & Opt Out</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-300 space-y-1.5">
                <div className="flex items-center space-x-1.5 text-emerald-400 font-medium">
                  <Info className="w-4 h-4" />
                  <span>Voluntary On-Device Biometric Verification</span>
                </div>
                <p>
                  You may opt in to use on-device face verification for attendance clock-ins.
                  Your face template is encrypted and stored <strong>only on this device</strong>.
                </p>
                <p className="text-slate-400">
                  If you decline, you can continue using password and geofence with zero penalty.
                </p>
              </div>

              <button
                id="staff-face-opt-in-button"
                onClick={() => {
                  setModalMode('enrol');
                  setShowModal(true);
                }}
                className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg shadow transition flex items-center justify-center space-x-2"
              >
                <Camera className="w-4 h-4" />
                <span>Opt In & Enrol on this Device</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Modal */}
      {showModal && (
        <StaffFaceModal
          mode={modalMode}
          userId={userId}
          onSuccess={async () => {
            setShowModal(false);
            if (onNotify) {
              onNotify('Face verification registered successfully on this device.', 'success');
            }
            await fetchStatus();
          }}
          onClose={() => setShowModal(false)}
        />
      )}
    </div>
  );
};
