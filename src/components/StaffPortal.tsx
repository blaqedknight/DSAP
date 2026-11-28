import React, { useState, useEffect, useCallback } from 'react';
import { User, AttendanceRecord, OrganisationBranding } from '../types';
import { LocationSelfTest } from './LocationSelfTest';
import { NdpaConsentModal } from './NdpaConsentModal';
import { PrivacyModal } from './PrivacyModal';
import { MyQRCodeCard } from './MyQRCodeCard';
import { StaffLeave } from './StaffLeave';
import {
  Clock,
  Calendar,
  CalendarDays,
  Shield,
  MapPin,
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Navigation,
  History,
  FileCheck,
} from 'lucide-react';
import { formatLagosTime, formatLagosDate, formatLagosShortTime } from '../utils/time';
import { StaffFaceVerificationCard } from './StaffFaceVerificationCard';
import { StaffFaceModal } from './StaffFaceModal';
import { getLocalFaceTemplate } from '../utils/faceBiometrics';
import {
  enqueueOfflineAttendance,
  syncQueuedEvents,
  getLocalQueuedEvents,
  getOrCreateDeviceKey,
  OfflineStoredEvent,
} from '../utils/offlineQueue';
import { WifiOff, RefreshCw } from 'lucide-react';

interface StaffPortalProps {
  user: User;
  branding?: OrganisationBranding | null;
  onOpenChangePassword: () => void;
}

export const StaffPortal: React.FC<StaffPortalProps> = ({ user, branding, onOpenChangePassword }) => {
  const days = Array.isArray(user.working_days) ? user.working_days : [];

  const [activeShift, setActiveShift] = useState<AttendanceRecord | null>(null);
  const [shiftCompletedToday, setShiftCompletedToday] = useState(false);
  const [history, setHistory] = useState<AttendanceRecord[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);

  // NDPA Consent state
  const [userConsentAt, setUserConsentAt] = useState<string | null>(user.consent_at || null);
  const [showConsentModal, setShowConsentModal] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);

  // Staff Portal sub-tab: attendance, leave, or face verification
  const [staffTab, setStaffTab] = useState<'attendance' | 'leave' | 'face'>('attendance');

  // Face Clock-In Modal state
  const [showFaceModal, setShowFaceModal] = useState(false);
  const [pendingCoords, setPendingCoords] = useState<{
    latitude: number;
    longitude: number;
    accuracy: number;
  } | null>(null);

  // CSAA r2.2: Foreground Geofence Exit Warning & Auto Clock-Out Notice
  const [geofenceWarning, setGeofenceWarning] = useState<string | null>(null);
  const [autoClockOutNotice, setAutoClockOutNotice] = useState<{
    reason: string;
    eventTime: string;
    message?: string;
  } | null>(null);

  // Clocking state
  const [isLocating, setIsLocating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    message: string;
    details?: string;
  } | null>(null);

  // CSAA r2.6 Offline Attendance Queue State
  const [offlineEvents, setOfflineEvents] = useState<OfflineStoredEvent[]>([]);
  const [isSyncingOffline, setIsSyncingOffline] = useState(false);

  const loadOfflineQueue = useCallback(async () => {
    try {
      const local = await getLocalQueuedEvents(user.id);
      setOfflineEvents(local);
    } catch {
      // Benign
    }
  }, [user.id]);

  useEffect(() => {
    if (navigator.onLine) {
      getOrCreateDeviceKey(user).catch(() => {});
    }
    loadOfflineQueue();
  }, [user, loadOfflineQueue]);

  const handleSyncOfflineQueue = async () => {
    setIsSyncingOffline(true);
    try {
      const { synced, failed } = await syncQueuedEvents();
      await loadOfflineQueue();
      await fetchMyAttendance();
      if (synced > 0) {
        setFeedback({
          type: 'success',
          message: `Synchronized ${synced} offline event${synced > 1 ? 's' : ''} to server.`,
          details:
            'Events are stored as Pending Review and will be included in final payroll upon administrator approval.',
        });
      } else if (failed > 0) {
        setFeedback({
          type: 'warning',
          message: `${failed} event${failed > 1 ? 's' : ''} could not be synchronized.`,
          details: 'Please check your connection and retry.',
        });
      }
    } finally {
      setIsSyncingOffline(false);
    }
  };

  // Fetch staff attendance history on mount and after actions
  const fetchMyAttendance = useCallback(async () => {
    try {
      const res = await fetch('/api/my/attendance', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setActiveShift(data.active_shift || null);
        setShiftCompletedToday(Boolean(data.shift_completed_today));
        setHistory(data.records || []);
      }
    } catch {
      // Benign network issue
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    fetchMyAttendance();
  }, [fetchMyAttendance]);

  // Foreground Geofence Monitoring (Honest PWA Subset)
  // ACTIVE ONLY when:
  // 1. Staff is authenticated
  // 2. Staff has an active shift
  // 3. Staff attendance screen is open in the foreground
  // 4. Browser geolocation permission is available
  useEffect(() => {
    if (!activeShift || staffTab !== 'attendance' || !navigator.geolocation) {
      setGeofenceWarning(null);
      return;
    }

    let isMounted = true;

    const checkLocation = () => {
      if (!isMounted || !activeShift) return;

      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          if (!isMounted) return;
          const { latitude, longitude, accuracy } = pos.coords;

          if (accuracy <= 0 || accuracy > 100) {
            return;
          }

          try {
            const res = await fetch('/api/attendance/observation', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({
                latitude,
                longitude,
                accuracy,
                attendance_id: activeShift.id,
              }),
            });

            if (!res.ok) {
              if (res.status === 400 || res.status === 404) {
                const data = await res.json().catch(() => ({}));
                if (data.code === 'NO_ACTIVE_SHIFT' || data.code === 'SHIFT_NOT_FOUND') {
                  await fetchMyAttendance();
                }
              }
              return;
            }

            const data = await res.json();
            if (!isMounted) return;

            if (data.status === 'warning') {
              setGeofenceWarning(
                data.warning ||
                  'You appear to be outside the organisation geofence. Return inside to avoid automatic clock-out.'
              );
            } else if (data.status === 'inside') {
              setGeofenceWarning(null);
            } else if (data.status === 'auto_clocked_out') {
              setGeofenceWarning(null);
              setAutoClockOutNotice({
                reason:
                  data.clock_out_reason === 'sustained_geofence_exit'
                    ? 'Left Organisation Geofence (Sustained Exit)'
                    : 'Scheduled Shift End',
                eventTime: data.event_time,
                message: data.message,
              });
              await fetchMyAttendance();
            }
          } catch {
            // Benign transient failure
          }
        },
        () => {
          // Geolocation error or permission denied in background poll
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 10000,
        }
      );
    };

    // First check after 3 seconds, then every 25 seconds while screen remains open
    const initialTimer = setTimeout(checkLocation, 3000);
    const interval = setInterval(checkLocation, 25000);

    return () => {
      isMounted = false;
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [activeShift?.id, staffTab, fetchMyAttendance]);

  // Primary action button handler: REQUEST LOCATION ONLY ON CLICK
  const handleClockAction = async () => {
    setFeedback(null);

    // If clocking in and consent is not yet given, show consent modal immediately
    if (!activeShift && !userConsentAt) {
      setShowConsentModal(true);
      return;
    }

    if (!navigator.geolocation) {
      setFeedback({
        type: 'error',
        message: 'Geolocation is not supported by your browser.',
        details: 'Please use a modern mobile browser such as Chrome or Safari.',
      });
      return;
    }

    setIsLocating(true);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        setIsLocating(false);
        const { latitude, longitude, accuracy } = pos.coords;

        // Verify GPS accuracy
        if (accuracy <= 0 || accuracy > 100) {
          setFeedback({
            type: 'warning',
            message: `GPS accuracy is too low (${Math.round(accuracy)}m).`,
            details: 'Please move near a window or doorway and try again.',
          });
          return;
        }

        // CSAA r2.3: Check if organisation has face verification enabled AND enrolled on device
        if (!activeShift) {
          try {
            const statusRes = await fetch('/api/face/status', { credentials: 'include' });
            if (statusRes.ok) {
              const statusData = await statusRes.json();
              if (statusData.face_enabled) {
                const localData = await getLocalFaceTemplate(user.id);
                if (localData && localData.templateVector) {
                  setPendingCoords({ latitude, longitude, accuracy });
                  setShowFaceModal(true);
                  return;
                }
              }
            }
          } catch {
            // Benign fallback to password + geofence
          }
        }

        setIsSubmitting(true);

        // If client is currently offline, queue event immediately into encrypted IndexedDB
        if (!navigator.onLine) {
          try {
            await enqueueOfflineAttendance({
              user,
              action: activeShift ? 'clock_out' : 'clock_in',
              latitude,
              longitude,
              accuracy,
              siteId: user.site_id,
            });
            setFeedback({
              type: 'warning',
              message: 'Offline capture recorded (Provisional).',
              details:
                'Offline clocking is provisional. When the connection returns, the event will be checked and must be reviewed by an administrator before it is included in final payroll.',
            });
            await loadOfflineQueue();
          } catch (offlineErr: any) {
            setFeedback({
              type: 'error',
              message: 'Unable to record offline attendance.',
              details:
                offlineErr.message ||
                'Connect to the internet before starting offline attendance.',
            });
          } finally {
            setIsSubmitting(false);
          }
          return;
        }

        const endpoint = activeShift ? '/api/clock-out' : '/api/clock-in';

        try {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              latitude,
              longitude,
              accuracy,
            }),
          });

          const data = await res.json();

          if (res.ok) {
            setFeedback({
              type: 'success',
              message: data.message || (activeShift ? 'Clocked out successfully.' : 'Clocked in successfully.'),
            });
            await fetchMyAttendance();
          } else {
            // Error feedback
            let details = '';
            if (data.code === 'CONSENT_REQUIRED') {
              setShowConsentModal(true);
              details = 'Please review and accept the NDPA privacy notice to clock in.';
            } else if (data.code === 'OUTSIDE_GEOFENCE') {
              details = 'You must be on premises to clock in.';
            } else if (data.code === 'LOCATION_UNUSABLE') {
              details = 'Please move near a window or doorway and try again.';
            } else if (data.code === 'ALREADY_CLOCKED_IN') {
              details = 'You already have an active shift in progress.';
            } else if (data.code === 'SHIFT_ALREADY_COMPLETED') {
              details = 'You have already completed your shift for today (1 shift/day limit).';
            } else if (data.code === 'RATE_LIMITED') {
              details = `Please wait ${data.retry_after_seconds || 60} seconds before retrying.`;
            }

            setFeedback({
              type: 'error',
              message: data.error || 'Clocking action failed.',
              details,
            });
            await fetchMyAttendance();
          }
        } catch {
          // Network failed mid-request: capture in local queue
          try {
            await enqueueOfflineAttendance({
              user,
              action: activeShift ? 'clock_out' : 'clock_in',
              latitude,
              longitude,
              accuracy,
              siteId: user.site_id,
            });
            setFeedback({
              type: 'warning',
              message: 'Offline capture recorded (Provisional).',
              details:
                'Offline clocking is provisional. When the connection returns, the event will be checked and must be reviewed by an administrator before it is included in final payroll.',
            });
            await loadOfflineQueue();
          } catch {
            setFeedback({
              type: 'error',
              message: 'You are offline - actions will need connection',
              details: 'Please check your internet connection and try again.',
            });
          }
        } finally {
          setIsSubmitting(false);
        }
      },
      (error) => {
        setIsLocating(false);
        if (error.code === error.PERMISSION_DENIED) {
          setFeedback({
            type: 'error',
            message: 'Location permission denied.',
            details:
              'Please allow location access in your browser or phone settings so SAA can verify you are on premises, then try again.',
          });
        } else if (error.code === error.POSITION_UNAVAILABLE) {
          setFeedback({
            type: 'error',
            message: 'Location information unavailable.',
            details: 'Please ensure your device GPS is turned on, move outdoors or near a window, and try again.',
          });
        } else if (error.code === error.TIMEOUT) {
          setFeedback({
            type: 'error',
            message: 'GPS location request timed out.',
            details: 'Please move near a window or doorway and try again.',
          });
        } else {
          setFeedback({
            type: 'error',
            message: 'Unable to retrieve location.',
            details: error.message || 'Please try again.',
          });
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0,
      }
    );
  };

  const executeClockIn = async (
    coords: { latitude: number; longitude: number; accuracy: number },
    facePayload?: {
      verification_method: 'face_on_device';
      nonce: string;
      signature: string;
      device_key_id: string;
    }
  ) => {
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const body: any = {
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracy: coords.accuracy,
      };
      if (facePayload) {
        body.verification_method = facePayload.verification_method;
        body.nonce = facePayload.nonce;
        body.signature = facePayload.signature;
        body.device_key_id = facePayload.device_key_id;
      } else {
        body.verification_method = 'password_geofence';
      }

      const res = await fetch('/api/clock-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(body),
      });

      const data = await res.json();
      if (res.ok) {
        setFeedback({
          type: 'success',
          message: data.message || 'Clocked in successfully.',
        });
        await fetchMyAttendance();
      } else {
        let details = '';
        if (data.code === 'OUTSIDE_GEOFENCE') {
          details = 'You must be on premises to clock in.';
        } else if (data.code === 'INVALID_DEVICE_SIGNATURE') {
          details = 'Device cryptographic verification failed. Please try again or use password clock-in.';
        }
        setFeedback({
          type: 'error',
          message: data.error || 'Clock-in failed.',
          details,
        });
        await fetchMyAttendance();
      }
    } catch {
      setFeedback({
        type: 'error',
        message: 'Network error during clock-in. Please try again.',
      });
    } finally {
      setIsSubmitting(false);
      setPendingCoords(null);
      setShowFaceModal(false);
    }
  };

  const isBusy = isLocating || isSubmitting;

  return (
    <div className="max-w-xl mx-auto space-y-6 pb-12">
      {/* Staff Section Tabs */}
      <div className="flex items-center gap-1.5 p-1.5 bg-fort-green-card border border-fort-green-border rounded-xl shadow-md">
        <button
          id="tab-staff-attendance"
          type="button"
          onClick={() => setStaffTab('attendance')}
          className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-display font-semibold transition cursor-pointer ${
            staffTab === 'attendance'
              ? 'bg-fort-green text-fort-gold border border-fort-gold/40 shadow-sm'
              : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>Clock In &amp; Shifts</span>
        </button>

        <button
          id="tab-staff-leave"
          type="button"
          onClick={() => setStaffTab('leave')}
          className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-display font-semibold transition cursor-pointer ${
            staffTab === 'leave'
              ? 'bg-fort-green text-fort-gold border border-fort-gold/40 shadow-sm'
              : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
          }`}
        >
          <CalendarDays className="w-3.5 h-3.5" />
          <span>My Leave</span>
        </button>

        <button
          id="tab-staff-face"
          type="button"
          onClick={() => setStaffTab('face')}
          className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-display font-semibold transition cursor-pointer ${
            staffTab === 'face'
              ? 'bg-fort-green text-fort-gold border border-fort-gold/40 shadow-sm'
              : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
          }`}
        >
          <Shield className="w-3.5 h-3.5" />
          <span>Face Verification</span>
        </button>
      </div>

      {staffTab === 'leave' ? (
        <StaffLeave user={user} />
      ) : staffTab === 'face' ? (
        <StaffFaceVerificationCard
          userId={user.id}
          onNotify={(msg, type) => {
            setFeedback({
              type: type === 'error' ? 'error' : type === 'info' ? 'warning' : 'success',
              message: msg,
            });
          }}
        />
      ) : (
        <>
          {/* 1. CLOCKING SCREEN CARD */}
      <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-xl relative overflow-hidden">
        {/* Status Header */}
        <div className="flex items-center justify-between gap-2 mb-4">
          <span className="text-[11px] font-display font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-fort-green-deep text-fort-gold border border-fort-gold/30 flex items-center gap-1.5">
            <Clock className="w-3 h-3 text-fort-gold" />
            <span>Attendance Clocking</span>
          </span>

          {activeShift ? (
            <span className="text-xs font-display font-bold px-3 py-1 rounded-full bg-emerald-950/80 text-emerald-300 border border-emerald-700/80 flex items-center gap-1.5 animate-pulse">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              <span>Clocked In</span>
            </span>
          ) : shiftCompletedToday ? (
            <span className="text-xs font-display font-bold px-3 py-1 rounded-full bg-fort-green-deep text-fort-gold border border-fort-gold/40 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-fort-gold" />
              <span>Shift Completed Today</span>
            </span>
          ) : (
            <span className="text-xs font-display font-bold px-3 py-1 rounded-full bg-fort-green-deep text-fort-mint/60 border border-fort-green-border flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-slate-500" />
              <span>Not Clocked In</span>
            </span>
          )}
        </div>

        {/* Current State Detail */}
        <div className="my-6 text-center">
          {activeShift ? (
            <div className="space-y-1">
              <p className="text-xs font-display font-semibold uppercase tracking-wider text-fort-gold">
                You are currently clocked in
              </p>
              <h3 className="text-2xl sm:text-3xl font-heading font-bold text-white tracking-tight">
                Since {formatLagosTime(activeShift.clock_in_at)}
              </h3>
              <p className="text-xs text-fort-mint/70 mt-1 font-body">
                Work Date: <span className="font-semibold text-white">{activeShift.work_date}</span>
                {activeShift.site_name && (
                  <> • <span className="text-fort-gold font-medium">{activeShift.site_name}</span></>
                )}
              </p>

              {/* Foreground Geofence Monitoring Notice */}
              <div className="mt-4 p-3 rounded-xl bg-fort-green-deep border border-fort-green-border text-[11px] text-fort-mint/90 flex items-start gap-2.5 text-left font-body">
                <Navigation className="w-4 h-4 text-fort-gold shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-white font-heading">Location checking active:</span> Location checking is active while this attendance screen is open. The app does not track your location in the background.
                </div>
              </div>
            </div>
          ) : shiftCompletedToday ? (
            <div className="space-y-1">
              <p className="text-xs font-display font-bold uppercase tracking-wider text-fort-gold">
                Shift completed for today
              </p>
              <h3 className="text-xl sm:text-2xl font-heading font-bold text-white tracking-tight">
                Thank you for your service today!
              </h3>
              <p className="text-xs text-fort-mint/70 mt-1 font-body">
                SAA enforces one shift per staff member per calendar day.
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              <p className="text-xs font-display font-semibold uppercase tracking-wider text-fort-gold">
                Ready to begin your work day
              </p>
              <h3 className="text-2xl sm:text-3xl font-heading font-bold text-white tracking-tight">
                Not Clocked In
              </h3>
              <p className="text-xs text-fort-mint/70 mt-1 font-body">
                Tap below to verify organisation GPS location and record your clock-in.
              </p>
            </div>
          )}
        </div>

        {/* Geofence Exit Warning Banner (CSAA r2.2) */}
        {geofenceWarning && (
          <div
            id="geofence-exit-warning"
            className="mb-5 p-4 rounded-xl text-xs space-y-1 bg-amber-950/70 border border-amber-500/80 text-amber-200 animate-pulse"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-heading font-bold text-sm text-amber-300">
                  Geofence Exit Warning
                </p>
                <p className="text-xs text-amber-100/90 mt-0.5 font-body leading-relaxed">
                  {geofenceWarning}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Automatic Clock-Out Completed Notice (CSAA r2.2) */}
        {autoClockOutNotice && (
          <div
            id="auto-clock-out-notice"
            className="mb-5 p-4 rounded-xl text-xs space-y-1 bg-sky-950/70 border border-sky-500/80 text-sky-200"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-heading font-bold text-sm text-white">
                  Automatic Clock-Out Completed
                </p>
                <p className="text-xs text-sky-200 font-body">
                  <span className="font-semibold text-sky-300">Reason:</span> {autoClockOutNotice.reason}
                </p>
                {autoClockOutNotice.eventTime && (
                  <p className="text-[11px] text-sky-300/80 font-mono">
                    Event Time: {formatLagosTime(autoClockOutNotice.eventTime)} (WAT)
                  </p>
                )}
                {autoClockOutNotice.message && (
                  <p className="text-[11px] text-sky-200/80 italic font-body">
                    {autoClockOutNotice.message}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Completed Shift Auto-Closure Summary if closed earlier today */}
        {!activeShift && shiftCompletedToday && history.length > 0 && history[0].auto_closed && !autoClockOutNotice && (
          <div
            id="historical-auto-close-summary"
            className="mb-5 p-4 rounded-xl text-xs space-y-1 bg-sky-950/40 border border-sky-500/40 text-sky-200"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-heading font-bold text-sm text-white">
                  Shift Automatically Closed
                </p>
                <p className="text-xs text-sky-200 font-body mt-0.5">
                  <span className="font-semibold text-sky-300">Reason:</span>{' '}
                  {history[0].clock_out_source === 'auto_geofence'
                    ? 'Left Organisation Geofence (Sustained Exit)'
                    : 'Scheduled Shift End'}
                </p>
                {history[0].clock_out_at && (
                  <p className="text-[11px] text-sky-300/80 font-mono mt-0.5">
                    Event Time: {formatLagosTime(history[0].clock_out_at)} (WAT)
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Feedback Banner */}
        {feedback && (
          <div
            className={`mb-5 p-4 rounded-xl text-xs space-y-1 border ${
              feedback.type === 'success'
                ? 'bg-emerald-950/50 border-emerald-800/80 text-emerald-200'
                : feedback.type === 'warning'
                ? 'bg-amber-950/50 border-amber-800/80 text-amber-200'
                : 'bg-rose-950/50 border-rose-800/80 text-rose-200'
            }`}
          >
            <div className="flex items-start gap-2">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : feedback.type === 'warning' ? (
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <p className="font-bold text-sm">{feedback.message}</p>
                {feedback.details && (
                  <p className="opacity-90 leading-relaxed">{feedback.details}</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* NDPA Consent Gate Warning (if not yet accepted) */}
        {!userConsentAt && !activeShift && (
          <div
            id="ndpa-consent-gate-warning"
            className="mb-5 p-4 rounded-xl bg-fort-green-deep border border-fort-gold/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-fort-cream"
          >
            <div className="flex items-start gap-2.5">
              <Shield className="w-4 h-4 text-fort-gold flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-heading font-bold text-white text-xs">
                  NDPA Consent Required Before Clock-In
                </p>
                <p className="text-[11px] text-fort-mint/80 mt-0.5 font-body">
                  Nigeria Data Protection Act 2023 requires your explicit consent for attendance location verification.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowConsentModal(true)}
              className="px-3.5 py-1.5 rounded-lg bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 font-display font-semibold text-xs whitespace-nowrap cursor-pointer transition shadow"
            >
              Review &amp; Accept
            </button>
          </div>
        )}

        {/* Big Thumb-Friendly Primary Button */}
        {activeShift ? (
          <button
            type="button"
            onClick={handleClockAction}
            disabled={isBusy}
            className="w-full py-4 px-6 rounded-2xl bg-rose-700 hover:bg-rose-600 active:bg-rose-800 text-white font-display font-bold uppercase tracking-wider text-base sm:text-lg shadow-xl shadow-rose-950/50 flex items-center justify-center gap-3 transition disabled:opacity-50 disabled:cursor-not-allowed border border-rose-500/40"
          >
            {isBusy ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>{isLocating ? 'Verifying Location...' : 'Recording Clock Out...'}</span>
              </>
            ) : (
              <>
                <LogOut className="w-5 h-5" />
                <span>CLOCK OUT</span>
              </>
            )}
          </button>
        ) : shiftCompletedToday ? (
          <button
            type="button"
            disabled
            className="w-full py-4 px-6 rounded-2xl bg-fort-green-deep text-fort-mint/40 font-display font-bold uppercase tracking-wider text-base cursor-not-allowed border border-fort-green-border flex items-center justify-center gap-2"
          >
            <CheckCircle2 className="w-5 h-5 text-emerald-500/50" />
            <span>SHIFT COMPLETED FOR TODAY</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleClockAction}
            disabled={isBusy}
            className="w-full py-4 px-6 rounded-2xl bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 font-display font-bold uppercase tracking-wider text-base sm:text-lg shadow-xl shadow-fort-gold/20 flex items-center justify-center gap-3 transition disabled:opacity-50 disabled:cursor-not-allowed border border-fort-gold-light/40"
          >
            {isBusy ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin text-slate-950" />
                <span>{isLocating ? 'Verifying Location...' : 'Recording Clock In...'}</span>
              </>
            ) : (
              <>
                <LogIn className="w-5 h-5" />
                <span>CLOCK IN</span>
              </>
            )}
          </button>
        )}

        <div className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-fort-mint/60 font-body">
          <Navigation className="w-3.5 h-3.5 text-fort-gold" />
          <span>Location check occurs only when you press the button above.</span>
        </div>
      </div>

      {/* LOCATION SELF-TEST (READ-ONLY) */}
      <LocationSelfTest />

      {/* 2. STAFF PROFILE & SCHEDULE CARD */}
      <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <span className="text-[11px] font-display font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-fort-green-deep text-fort-gold border border-fort-gold/30">
              Staff Member
            </span>
            <h2 className="text-xl font-heading font-bold text-white mt-2">{user.full_name}</h2>
            <p className="text-xs text-fort-mint/70 mt-0.5 font-body">{user.email}</p>
          </div>
          <div className="h-12 w-12 rounded-2xl bg-fort-green border border-fort-gold/30 flex items-center justify-center font-display font-bold text-fort-gold text-lg shadow-inner">
            {user.full_name.charAt(0)}
          </div>
        </div>

        {/* Schedule */}
        <div className="bg-fort-green-deep rounded-xl p-4 border border-fort-green-border space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-fort-mint/80 flex items-center gap-1.5 font-body">
              <Clock className="w-4 h-4 text-fort-gold" />
              Scheduled Shift Start:
            </span>
            <span className="font-mono font-bold text-white text-sm">
              {user.start_time} (WAT)
            </span>
          </div>

          <div className="flex items-center justify-between text-xs">
            <span className="text-fort-mint/80 flex items-center gap-1.5 font-body">
              <Shield className="w-4 h-4 text-fort-gold" />
              Late Grace Period:
            </span>
            <span className="font-mono text-fort-mint">
              {user.grace_minutes} minutes
            </span>
          </div>

          <div className="pt-2 border-t border-fort-green-border">
            <span className="text-fort-mint/80 text-xs flex items-center gap-1.5 mb-2 font-body">
              <Calendar className="w-4 h-4 text-fort-gold" />
              Scheduled Work Days:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {days.length > 0 ? (
                days.map((d) => (
                  <span
                    key={d}
                    className="px-2.5 py-1 rounded-lg bg-fort-green-card border border-fort-green-border text-xs font-display font-medium text-fort-cream"
                  >
                    {d}
                  </span>
                ))
              ) : (
                <span className="text-xs text-fort-mint/50 italic font-body">No scheduled days</span>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-fort-green-border flex justify-end">
          <button
            type="button"
            onClick={onOpenChangePassword}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-fort-green-deep hover:bg-fort-green text-fort-cream text-xs font-display font-semibold transition border border-fort-green-border"
          >
            <KeyRound className="w-4 h-4 text-fort-gold" />
            <span>Change My Password</span>
          </button>
        </div>
      </div>

      {/* 3. MY ATTENDANCE QR CODE (CSAA r1.8) */}
      <MyQRCodeCard user={user} branding={branding} />

      {/* 4. OFFLINE ATTENDANCE QUEUE (CSAA r2.6) */}
      <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 text-amber-400" />
            <div>
              <h3 className="text-base font-heading font-bold text-white">Offline Attendance Queue</h3>
              <p className="text-[11px] text-fort-mint/60">
                Queued events sync when the attendance app is reopened and connection is available.
              </p>
            </div>
          </div>
          {offlineEvents.some((e) => e.sync_status === 'queued' || e.sync_status === 'failed') && (
            <button
              type="button"
              onClick={handleSyncOfflineQueue}
              disabled={isSyncingOffline || !navigator.onLine}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-fort-gold hover:bg-fort-gold-light text-slate-950 font-display font-semibold text-xs shadow transition disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingOffline ? 'animate-spin' : ''}`} />
              <span>{isSyncingOffline ? 'Syncing...' : 'Sync Now'}</span>
            </button>
          )}
        </div>

        {offlineEvents.length === 0 ? (
          <div className="py-4 text-center text-xs text-fort-mint/60 italic bg-fort-green-deep rounded-xl border border-fort-green-border font-body">
            No offline attendance events in device queue.
          </div>
        ) : (
          <div className="space-y-2.5">
            {offlineEvents.map((ev) => (
              <div
                key={ev.event_id}
                className="bg-fort-green-deep border border-fort-green-border rounded-xl p-3.5 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        ev.action === 'clock_in'
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/50'
                          : 'bg-blue-950 text-blue-300 border border-blue-700/50'
                      }`}
                    >
                      {ev.action === 'clock_in' ? 'CLOCK IN' : 'CLOCK OUT'}
                    </span>
                    <span className="font-mono text-gray-300">
                      {new Date(ev.client_event_time).toLocaleTimeString()}
                    </span>
                  </div>

                  <div>
                    {ev.sync_status === 'queued' && (
                      <span className="bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold px-2 py-0.5 rounded">
                        QUEUED (OFFLINE)
                      </span>
                    )}
                    {ev.sync_status === 'synced' && ev.server_status === 'pending' && (
                      <div className="flex flex-col items-end gap-0.5">
                        <span className="bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold px-2 py-0.5 rounded">
                          OFFLINE CAPTURE (PROVISIONAL)
                        </span>
                        <span className="text-[9px] text-gray-400">PENDING REVIEW (EXCLUDED FROM PAYROLL)</span>
                      </div>
                    )}
                    {ev.sync_status === 'synced' && ev.server_status === 'approved' && (
                      <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold px-2 py-0.5 rounded">
                        APPROVED
                      </span>
                    )}
                    {ev.sync_status === 'synced' && ev.server_status === 'rejected' && (
                      <div className="flex flex-col items-end gap-0.5">
                        <span className="bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-bold px-2 py-0.5 rounded">
                          REJECTED
                        </span>
                        {ev.sync_error && (
                          <span className="text-[9px] text-rose-300 italic">{ev.sync_error}</span>
                        )}
                      </div>
                    )}
                    {ev.sync_status === 'failed' && (
                      <span className="bg-rose-900/40 text-rose-300 border border-rose-600/40 text-[10px] font-bold px-2 py-0.5 rounded">
                        SYNC FAILED (WILL RETRY)
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-fort-mint/60 pt-1 font-mono">
                  <span>GPS: ±{ev.accuracy.toFixed(1)}m</span>
                  <span>Seq #{ev.local_sequence_number}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 5. MY ATTENDANCE HISTORY */}
      <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-fort-gold" />
            <h3 className="text-base font-heading font-bold text-white">My Attendance History</h3>
          </div>
          <span className="text-xs font-display text-fort-mint/60">
            {history.length} {history.length === 1 ? 'record' : 'records'}
          </span>
        </div>

        {isLoadingHistory ? (
          <div className="py-8 flex justify-center text-slate-500 text-xs">
            <Loader2 className="w-5 h-5 animate-spin text-fort-gold" />
          </div>
        ) : history.length === 0 ? (
          <div className="py-8 text-center text-xs text-fort-mint/60 italic bg-fort-green-deep rounded-xl border border-fort-green-border font-body">
            No attendance records recorded yet.
          </div>
        ) : (
          <div className="space-y-2.5">
            {history.map((record) => (
              <div
                key={record.id}
                className="bg-fort-green-deep border border-fort-green-border rounded-xl p-3.5 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between text-fort-mint">
                  <span className="font-semibold text-white font-mono">
                    {formatLagosDate(record.work_date)}
                  </span>
                  {record.clock_out_at ? (
                    <span className="px-2 py-0.5 rounded-full bg-fort-green text-fort-gold font-mono font-bold border border-fort-gold/20">
                      {record.total_hours !== null ? `${record.total_hours} hrs` : '--'}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-800 font-bold">
                      Open Shift
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 text-fort-mint/80 text-[11px] pt-1 border-t border-fort-green-border">
                  <div>
                    <span className="text-fort-mint/60 block">Clock In (WAT):</span>
                    <span className="text-fort-cream font-mono">
                      {formatLagosShortTime(record.clock_in_at)}
                    </span>
                  </div>
                  <div>
                    <span className="text-fort-mint/60 block">Clock Out (WAT):</span>
                    <span className="text-fort-cream font-mono">
                      {record.clock_out_at ? formatLagosShortTime(record.clock_out_at) : 'In progress'}
                    </span>
                  </div>
                </div>

                {/* Geofence indicator */}
                <div className="flex items-center justify-between text-[11px] text-fort-mint/60 pt-1">
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-emerald-400" />
                    <span>In: {record.clock_in_within_geofence ? 'Verified on grounds' : 'Outside'}</span>
                  </span>
                  {record.clock_out_at && (
                    <span className={record.clock_out_within_geofence ? 'text-fort-mint/60' : 'text-amber-400'}>
                      Out: {record.clock_out_within_geofence ? 'Verified on grounds' : 'Outside grounds'}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Privacy Notice Link */}
      <div className="text-center pt-2">
        <button
          id="btn-view-privacy-notice"
          type="button"
          onClick={() => setShowPrivacyModal(true)}
          className="inline-flex items-center gap-1.5 text-xs text-fort-mint/70 hover:text-fort-gold transition cursor-pointer font-display"
        >
          <Shield className="w-3.5 h-3.5" />
          <span>NDPA Privacy Notice (Nigeria Data Protection Act 2023)</span>
        </button>
      </div>
        </>
      )}

      {/* Modals */}
      {showConsentModal && (
        <NdpaConsentModal
          canDismiss={Boolean(userConsentAt)}
          onClose={() => setShowConsentModal(false)}
          onConsentAccepted={(consentAt) => {
            setUserConsentAt(consentAt);
            setShowConsentModal(false);
            setFeedback({
              type: 'success',
              message: 'NDPA consent recorded successfully.',
              details: 'You may now clock in when on organisation premises.',
            });
          }}
        />
      )}

      {showPrivacyModal && (
        <PrivacyModal onClose={() => setShowPrivacyModal(false)} />
      )}

      {showFaceModal && pendingCoords && (
        <StaffFaceModal
          mode="verify"
          userId={user.id}
          onSuccess={(faceData) => {
            executeClockIn(pendingCoords, faceData);
          }}
          onFallback={() => {
            // Staff chooses password + geofence alternative
            executeClockIn(pendingCoords);
          }}
          onClose={() => {
            setShowFaceModal(false);
            setPendingCoords(null);
          }}
        />
      )}
    </div>
  );
};
