import React, { useState, useEffect, useCallback } from 'react';
import {
  Calendar,
  Clock,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Hourglass,
  UserCheck,
  AlertCircle,
  RotateCcw,
  Loader2,
  Shield,
  Download,
} from 'lucide-react';
import { formatLagosTime } from '../utils/time';
import { PrivacyModal } from './PrivacyModal';

interface DashboardStaffEntry {
  user_id: string;
  full_name: string;
  scheduled_start_time: string;
  start_time: string;
  grace_minutes: number;
  status: 'PRESENT' | 'LATE' | 'ABSENT' | 'EXPECTED' | 'ON LEAVE';
  leave_type?: string | null;
  currently_checked_in: boolean;
  clock_in_time: string | null;
  clock_out_time: string | null;
  total_hours: number | null;
  clock_out_outside_geofence: boolean;
  geofence_flags: {
    clock_in_within_geofence: boolean | null;
    clock_in_distance_m: number | null;
    clock_out_within_geofence: boolean | null;
    clock_out_distance_m: number | null;
    clock_out_outside_geofence: boolean;
  };
}

interface DashboardSummary {
  present: number;
  late: number;
  absent: number;
  expected: number;
  on_leave?: number;
  currently_checked_in: number;
}

interface DashboardResponse {
  ok: boolean;
  date: string;
  weekday: string;
  summary: DashboardSummary;
  staff: DashboardStaffEntry[];
}

interface AdminDashboardProps {
  token: string;
}

function getTodayLagos(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function getYesterdayLagos(): string {
  const d = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ token }) => {
  const [selectedDate, setSelectedDate] = useState<string>(getTodayLagos());
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [showPrivacyModal, setShowPrivacyModal] = useState<boolean>(false);

  const fetchDashboard = useCallback(
    async (dateToFetch: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/admin/dashboard?date=${encodeURIComponent(dateToFetch)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || 'Failed to load dashboard data');
        }

        const json = (await res.json()) as DashboardResponse;
        setData(json);
      } catch (err: any) {
        setError(err.message || 'An error occurred fetching dashboard.');
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    fetchDashboard(selectedDate);
  }, [fetchDashboard, selectedDate]);

  const summary = data?.summary || {
    present: 0,
    late: 0,
    absent: 0,
    expected: 0,
    currently_checked_in: 0,
  };

  const staff = data?.staff || [];

  return (
    <div className="space-y-6">
      {/* Top Header & Controls */}
      <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-5 shadow-xl flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-heading font-bold text-white">Daily Attendance Dashboard</h2>
            {data?.weekday && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-display font-semibold bg-fort-green text-fort-gold border border-fort-gold/30">
                {data.weekday}
              </span>
            )}
          </div>
          <p className="text-xs text-fort-mint/70 mt-1 font-body">
            Real-time Nigeria time (Africa/Lagos, UTC+1). Read-only monitoring overview.
          </p>
        </div>

        {/* Date Controls: Picker & Quick Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 bg-fort-green-deep border border-fort-green-border rounded-xl px-3 py-1.5 text-xs text-fort-cream">
            <Calendar className="w-3.5 h-3.5 text-fort-gold" />
            <input
              id="dashboard-date-picker"
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-transparent border-0 text-white text-xs focus:outline-none cursor-pointer"
            />
          </div>

          <button
            id="dashboard-btn-today"
            type="button"
            onClick={() => setSelectedDate(getTodayLagos())}
            className={`px-3 py-1.5 rounded-xl text-xs font-display font-semibold transition ${
              selectedDate === getTodayLagos()
                ? 'bg-fort-gold text-slate-950 shadow-sm'
                : 'bg-fort-green-deep text-fort-mint hover:bg-fort-green hover:text-white'
            }`}
          >
            Today
          </button>

          <button
            id="dashboard-btn-yesterday"
            type="button"
            onClick={() => setSelectedDate(getYesterdayLagos())}
            className={`px-3 py-1.5 rounded-xl text-xs font-display font-semibold transition ${
              selectedDate === getYesterdayLagos()
                ? 'bg-fort-gold text-slate-950 shadow-sm'
                : 'bg-fort-green-deep text-fort-mint hover:bg-fort-green hover:text-white'
            }`}
          >
            Yesterday
          </button>

          <button
            id="dashboard-btn-refresh"
            type="button"
            onClick={() => fetchDashboard(selectedDate)}
            className="p-2 rounded-xl bg-fort-green-deep text-fort-mint hover:text-fort-gold hover:bg-fort-green transition border border-fort-green-border"
            title="Refresh dashboard"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <a
            id="dashboard-btn-download-roadmap-md"
            href="/SAA_FEATURES_AND_ROADMAP.md"
            download="SAA_FEATURES_AND_ROADMAP.md"
            title="Download Current Features & Future Roadmap Specification (.md)"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-fort-green-deep hover:bg-fort-green text-fort-cream border border-fort-gold/40 text-xs font-display font-semibold transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-fort-gold" />
            <span>Features & Roadmap (.md)</span>
          </a>
        </div>
      </div>

      {/* Summary Chips (Six Counts) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {/* Present */}
        <div
          id="summary-chip-present"
          className="bg-fort-green-card border border-emerald-500/30 rounded-xl p-3.5 flex items-center justify-between shadow-sm"
        >
          <div>
            <span className="text-[11px] font-display font-semibold text-emerald-400 uppercase tracking-wider block">
              Present
            </span>
            <span className="text-2xl font-black text-white mt-0.5 block">{summary.present}</span>
          </div>
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 flex items-center justify-center text-emerald-400">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        {/* Late */}
        <div
          id="summary-chip-late"
          className="bg-fort-green-card border border-amber-500/30 rounded-xl p-3.5 flex items-center justify-between shadow-sm"
        >
          <div>
            <span className="text-[11px] font-display font-semibold text-amber-400 uppercase tracking-wider block">
              Late
            </span>
            <span className="text-2xl font-black text-white mt-0.5 block">{summary.late}</span>
          </div>
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 flex items-center justify-center text-amber-400">
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>

        {/* Absent */}
        <div
          id="summary-chip-absent"
          className="bg-fort-green-card border border-rose-500/30 rounded-xl p-3.5 flex items-center justify-between shadow-sm"
        >
          <div>
            <span className="text-[11px] font-display font-semibold text-rose-400 uppercase tracking-wider block">
              Absent
            </span>
            <span className="text-2xl font-black text-white mt-0.5 block">{summary.absent}</span>
          </div>
          <div className="w-9 h-9 rounded-xl bg-rose-500/15 flex items-center justify-center text-rose-400">
            <XCircle className="w-5 h-5" />
          </div>
        </div>

        {/* On Leave */}
        <div
          id="summary-chip-on-leave"
          className="bg-fort-green-card border border-teal-500/30 rounded-xl p-3.5 flex items-center justify-between shadow-sm"
        >
          <div>
            <span className="text-[11px] font-display font-semibold text-teal-400 uppercase tracking-wider block">
              On Leave
            </span>
            <span className="text-2xl font-black text-white mt-0.5 block">{summary.on_leave || 0}</span>
          </div>
          <div className="w-9 h-9 rounded-xl bg-teal-500/15 flex items-center justify-center text-teal-400">
            <Calendar className="w-5 h-5" />
          </div>
        </div>

        {/* Expected */}
        <div
          id="summary-chip-expected"
          className="bg-fort-green-card border border-sky-500/30 rounded-xl p-3.5 flex items-center justify-between shadow-sm"
        >
          <div>
            <span className="text-[11px] font-display font-semibold text-sky-400 uppercase tracking-wider block">
              Expected
            </span>
            <span className="text-2xl font-black text-white mt-0.5 block">{summary.expected}</span>
          </div>
          <div className="w-9 h-9 rounded-xl bg-sky-500/15 flex items-center justify-center text-sky-400">
            <Hourglass className="w-5 h-5" />
          </div>
        </div>

        {/* Currently Checked In */}
        <div
          id="summary-chip-checked-in"
          className="bg-fort-green-card border border-fort-gold/40 rounded-xl p-3.5 flex items-center justify-between shadow-sm"
        >
          <div>
            <span className="text-[11px] font-display font-semibold text-fort-gold uppercase tracking-wider block">
              Checked In
            </span>
            <span className="text-2xl font-black text-white mt-0.5 block">
              {summary.currently_checked_in}
            </span>
          </div>
          <div className="w-9 h-9 rounded-xl bg-fort-green flex items-center justify-center text-fort-gold border border-fort-gold/30">
            <UserCheck className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Error Message */}
      {error && (
        <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-400 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Staff List / Table */}
      {loading ? (
        <div className="p-12 text-center text-fort-mint bg-fort-green-card border border-fort-green-border rounded-2xl flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-fort-gold" />
          <p className="text-xs font-display tracking-wider uppercase text-fort-gold">Loading attendance records...</p>
        </div>
      ) : staff.length === 0 ? (
        <div
          id="dashboard-empty-state"
          className="p-12 text-center text-fort-mint bg-fort-green-card border border-fort-green-border rounded-2xl"
        >
          <p className="text-sm font-heading font-medium text-white">
            No staff members are scheduled to work on this day.
          </p>
          <p className="text-xs text-fort-mint/60 mt-1 font-body">
            Staff working days are configured in Staff Management.
          </p>
        </div>
      ) : (
        <div className="bg-fort-green-card border border-fort-green-border rounded-2xl overflow-hidden shadow-xl">
          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-fort-green-deep text-fort-mint uppercase font-display border-b border-fort-green-border font-semibold tracking-wider text-[11px]">
                <tr>
                  <th className="py-3.5 px-4">Staff Member</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4">Scheduled Start</th>
                  <th className="py-3.5 px-4">Clock-In (WAT)</th>
                  <th className="py-3.5 px-4">Clock-Out (WAT)</th>
                  <th className="py-3.5 px-4">Total Hours</th>
                  <th className="py-3.5 px-4">Geofence Flag</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-fort-green-border">
                {staff.map((person) => (
                  <tr key={person.user_id} className="hover:bg-fort-green-deep/50 transition">
                    {/* Name */}
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-white text-sm font-heading">{person.full_name}</div>
                      <div className="text-[11px] text-fort-mint/70 font-body">
                        Grace: +{person.grace_minutes}m
                      </div>
                    </td>

                    {/* Status Badge */}
                    <td className="py-3.5 px-4">
                      <div className="flex flex-col gap-1 items-start">
                        {person.status === 'PRESENT' && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-display font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            <CheckCircle2 className="w-3 h-3" />
                            PRESENT
                          </span>
                        )}
                        {person.status === 'LATE' && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-display font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                            <AlertTriangle className="w-3 h-3" />
                            LATE
                          </span>
                        )}
                        {person.status === 'ABSENT' && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-display font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">
                            <XCircle className="w-3 h-3" />
                            ABSENT
                          </span>
                        )}
                        {person.status === 'EXPECTED' && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-display font-semibold bg-sky-500/10 text-sky-400 border border-sky-500/20">
                            <Hourglass className="w-3 h-3" />
                            EXPECTED
                          </span>
                        )}
                        {person.status === 'ON LEAVE' && (
                          <div className="flex flex-col gap-0.5">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-display font-semibold bg-teal-500/15 text-teal-300 border border-teal-500/30">
                              <Calendar className="w-3 h-3" />
                              ON LEAVE
                            </span>
                            {person.leave_type && (
                              <span className="text-[10px] text-teal-300/80 font-medium pl-1">
                                {person.leave_type}
                              </span>
                            )}
                          </div>
                        )}

                        {person.currently_checked_in && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-display font-bold bg-fort-green text-fort-gold border border-fort-gold/40">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            Open Shift
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Scheduled Start */}
                    <td className="py-3.5 px-4 text-fort-mint font-mono">
                      {person.scheduled_start_time}
                    </td>

                    {/* Clock-In */}
                    <td className="py-3.5 px-4 font-mono">
                      {person.clock_in_time ? (
                        <span className="text-white">
                          {formatLagosTime(person.clock_in_time)}
                        </span>
                      ) : (
                        <span className="text-fort-mint/40">—</span>
                      )}
                    </td>

                    {/* Clock-Out */}
                    <td className="py-3.5 px-4 font-mono">
                      {person.clock_out_time ? (
                        <span className="text-white">
                          {formatLagosTime(person.clock_out_time)}
                        </span>
                      ) : person.currently_checked_in ? (
                        <span className="text-fort-gold italic font-display">Active</span>
                      ) : (
                        <span className="text-fort-mint/40">—</span>
                      )}
                    </td>

                    {/* Total Hours */}
                    <td className="py-3.5 px-4">
                      {person.total_hours != null ? (
                        <span className="font-semibold text-white font-mono">
                          {person.total_hours} hrs
                        </span>
                      ) : (
                        <span className="text-fort-mint/40">—</span>
                      )}
                    </td>

                    {/* Geofence Flag */}
                    <td className="py-3.5 px-4">
                      {person.clock_out_outside_geofence ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-500/20 text-amber-300 border border-amber-500/30">
                          <AlertTriangle className="w-3 h-3 text-amber-400" />
                          Out-of-Geofence Exit
                          {person.geofence_flags.clock_out_distance_m != null && (
                            <span className="text-[10px] text-amber-400/80">
                              ({person.geofence_flags.clock_out_distance_m}m)
                            </span>
                          )}
                        </span>
                      ) : person.clock_in_time ? (
                        <span className="text-fort-mint/60 text-[11px]">Normal</span>
                      ) : (
                        <span className="text-fort-mint/40">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="md:hidden divide-y divide-fort-green-border">
            {staff.map((person) => (
              <div key={person.user_id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-heading font-bold text-white">{person.full_name}</h3>
                    <div className="text-xs text-fort-mint/70 flex items-center gap-1.5 mt-0.5 font-body">
                      <Clock className="w-3 h-3 text-fort-gold" />
                      <span>
                        Shift: {person.scheduled_start_time} (+{person.grace_minutes}m grace)
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1">
                    {person.status === 'PRESENT' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-display font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                        <CheckCircle2 className="w-3 h-3" />
                        PRESENT
                      </span>
                    )}
                    {person.status === 'LATE' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-display font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                        <AlertTriangle className="w-3 h-3" />
                        LATE
                      </span>
                    )}
                    {person.status === 'ABSENT' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-display font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">
                        <XCircle className="w-3 h-3" />
                        ABSENT
                      </span>
                    )}
                    {person.status === 'EXPECTED' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-display font-semibold bg-sky-500/10 text-sky-400 border border-sky-500/20">
                        <Hourglass className="w-3 h-3" />
                        EXPECTED
                      </span>
                    )}
                    {person.status === 'ON LEAVE' && (
                      <div className="flex flex-col items-end gap-0.5">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-display font-semibold bg-teal-500/15 text-teal-300 border border-teal-500/30">
                          <Calendar className="w-3 h-3" />
                          ON LEAVE
                        </span>
                        {person.leave_type && (
                          <span className="text-[10px] text-teal-300/80 font-medium">
                            {person.leave_type}
                          </span>
                        )}
                      </div>
                    )}

                    {person.currently_checked_in && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-display font-bold bg-fort-green text-fort-gold border border-fort-gold/40">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        Open Shift
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs bg-fort-green-deep p-2.5 rounded-xl border border-fort-green-border font-mono">
                  <div>
                    <div className="text-[10px] text-fort-mint/60 uppercase tracking-wider font-display font-semibold">
                      Clock-In
                    </div>
                    <div className="text-white mt-0.5">
                      {person.clock_in_time ? formatLagosTime(person.clock_in_time) : '—'}
                    </div>
                  </div>

                  <div>
                    <div className="text-[10px] text-fort-mint/60 uppercase tracking-wider font-display font-semibold">
                      Clock-Out
                    </div>
                    <div className="text-white mt-0.5">
                      {person.clock_out_time ? (
                        formatLagosTime(person.clock_out_time)
                      ) : person.currently_checked_in ? (
                        <span className="text-fort-gold italic font-display">Active</span>
                      ) : (
                        '—'
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="text-[10px] text-fort-mint/60 uppercase tracking-wider font-display font-semibold">
                      Total Hours
                    </div>
                    <div className="text-white mt-0.5 font-sans font-semibold">
                      {person.total_hours != null ? `${person.total_hours} hrs` : '—'}
                    </div>
                  </div>

                  <div>
                    <div className="text-[10px] text-fort-mint/60 uppercase tracking-wider font-display font-semibold">
                      Geofence Flag
                    </div>
                    <div className="mt-0.5">
                      {person.clock_out_outside_geofence ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-amber-400 font-sans font-medium">
                          <AlertTriangle className="w-3 h-3" />
                          Exit Flagged
                        </span>
                      ) : (
                        <span className="text-fort-mint/60 text-[11px] font-sans">OK</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* NDPA Privacy Notice & Admin Build Info */}
      <div className="mt-8 pt-4 border-t border-fort-green-border/60 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-display text-fort-mint/60">
        <button
          id="btn-admin-dashboard-privacy-notice"
          type="button"
          onClick={() => setShowPrivacyModal(true)}
          className="inline-flex items-center gap-1.5 text-fort-gold/80 hover:text-fort-gold underline underline-offset-2 transition cursor-pointer"
        >
          <Shield className="w-3.5 h-3.5" />
          <span>NDPA Privacy Notice (Nigeria Data Protection Act 2023)</span>
        </button>
        <span id="admin-dashboard-build-round" className="text-fort-mint/70 font-medium">SAA • r2.8-2026-10-05</span>
      </div>

      {showPrivacyModal && (
        <PrivacyModal onClose={() => setShowPrivacyModal(false)} />
      )}
    </div>
  );
};
