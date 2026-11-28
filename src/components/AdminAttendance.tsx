import React, { useState, useEffect, useCallback } from 'react';
import { AttendanceRecord } from '../types';
import { Calendar, Filter, Loader2, MapPin, RefreshCw } from 'lucide-react';
import { formatLagosDate, formatLagosShortTime } from '../utils/time';

interface AdminAttendanceProps {
  token: string;
}

export const AdminAttendance: React.FC<AdminAttendanceProps> = ({ token }) => {
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const fetchAttendance = useCallback(async () => {
    setLoading(true);
    try {
      let url = '/api/admin/attendance';
      const params = new URLSearchParams();
      if (fromDate) params.append('from', fromDate);
      if (toDate) params.append('to', toDate);
      if (params.toString()) {
        url += `?${params.toString()}`;
      }

      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setRecords(data.records || []);
      }
    } catch {
      // Benign network issue
    } finally {
      setLoading(false);
    }
  }, [token, fromDate, toDate]);

  useEffect(() => {
    fetchAttendance();
  }, [fetchAttendance]);

  return (
    <div className="space-y-4">
      {/* Header & Filters */}
      <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-5 shadow-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-lg font-heading font-bold text-white">Staff Attendance Log</h2>
          <p className="text-xs text-fort-mint/70 mt-0.5 font-body">
            Read-only records verified via GPS geofence. Immutable records.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-fort-green-deep border border-fort-green-border rounded-xl px-2.5 py-1.5 text-xs text-fort-cream font-body">
            <Calendar className="w-3.5 h-3.5 text-fort-gold" />
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="bg-transparent border-0 text-white text-xs focus:outline-none cursor-pointer"
              placeholder="From"
            />
            <span className="text-fort-mint/40">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="bg-transparent border-0 text-white text-xs focus:outline-none cursor-pointer"
              placeholder="To"
            />
          </div>

          <button
            type="button"
            onClick={fetchAttendance}
            disabled={loading}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 text-xs font-display font-bold transition shadow-sm disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Filter</span>
          </button>
        </div>
      </div>

      {/* Record list */}
      <div className="bg-fort-green-card border border-fort-green-border rounded-2xl overflow-hidden shadow-xl">
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center text-fort-mint">
            <Loader2 className="w-6 h-6 animate-spin text-fort-gold mb-2" />
            <p className="text-xs font-display tracking-wider uppercase text-fort-gold">Loading records...</p>
          </div>
        ) : records.length === 0 ? (
          <div className="p-12 text-center text-xs text-fort-mint/60 italic font-body">
            No attendance records match the selected date filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-fort-green-deep border-b border-fort-green-border text-[11px] font-display font-semibold text-fort-mint uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Staff Member</th>
                  <th className="py-3 px-4">Work Date</th>
                  <th className="py-3 px-4">Clock In (WAT)</th>
                  <th className="py-3 px-4">Clock Out (WAT)</th>
                  <th className="py-3 px-4">Hours</th>
                  <th className="py-3 px-4">Geofence Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-fort-green-border">
                {records.map((r) => (
                  <tr key={r.id} className="hover:bg-fort-green-deep/50 transition">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-white font-heading">{r.staff_name}</div>
                      <div className="text-[11px] text-fort-mint/70 font-body">{r.staff_email}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-fort-mint">
                      {formatLagosDate(r.work_date)}
                    </td>
                    <td className="py-3 px-4 font-mono text-white">
                      {formatLagosShortTime(r.clock_in_at)}
                    </td>
                    <td className="py-3 px-4 font-mono text-white">
                      {r.clock_out_at ? formatLagosShortTime(r.clock_out_at) : (
                        <span className="px-2 py-0.5 rounded-md bg-fort-green text-fort-gold border border-fort-gold/40 font-display font-bold text-[10px]">
                          Open Shift
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono font-bold text-white">
                      {r.total_hours !== null ? `${r.total_hours} hrs` : '--'}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-col gap-1 text-[11px] font-display">
                        <span className="flex items-center gap-1 text-emerald-400">
                          <MapPin className="w-3 h-3" />
                          <span>In: Verified{r.clock_in_distance_m != null ? ` (${r.clock_in_distance_m}m)` : ''}</span>
                        </span>
                        {r.clock_out_at && (
                          <div className="flex flex-col gap-0.5">
                            <span
                              className={`flex items-center gap-1 ${
                                r.clock_out_within_geofence ? 'text-fort-mint/70' : 'text-amber-400 font-semibold'
                              }`}
                            >
                              <MapPin className="w-3 h-3" />
                              <span>
                                {r.clock_out_within_geofence ? 'Out: Verified' : 'Out: Outside Grounds'}
                                {r.clock_out_distance_m != null && ` (${r.clock_out_distance_m}m)`}
                              </span>
                            </span>
                            {Boolean(r.auto_closed) && (
                              <span className="text-[10px] text-amber-300 font-medium">
                                {r.clock_out_source === 'auto_geofence'
                                  ? `[Auto: Geofence Exit${r.clock_out_accuracy_m != null ? ` ±${r.clock_out_accuracy_m}m` : ''}]`
                                  : r.clock_out_source === 'auto_shift_close'
                                  ? '[Auto: Scheduled Shift End]'
                                  : '[Auto Closed]'}
                              </span>
                            )}
                            {!r.auto_closed && r.clock_out_source === 'manual' && (
                              <span className="text-[10px] text-fort-mint/50">
                                [Manual Clock-out]
                              </span>
                            )}
                          </div>
                        )}
                      </div>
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
