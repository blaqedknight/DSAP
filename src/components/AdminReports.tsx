import React, { useState, useEffect } from 'react';
import {
  ReportResponse,
  ReportShiftDetail,
  ReportStaffSummary,
  ReportRosterRow,
} from '../types';
import {
  Calendar,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Clock,
  Users,
  CheckCircle2,
  AlertCircle,
  XCircle,
  HelpCircle,
  Loader2,
  Download,
  AlertTriangle,
  FolderOpen,
} from 'lucide-react';

interface AdminReportsProps {
  token: string;
}

export function AdminReports({ token }: AdminReportsProps) {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');

  // Compute today's date in Africa/Lagos (UTC+1)
  const getTodayLagos = () => {
    const d = new Date();
    // Use Lagos timezone
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(d);
  };

  const [dateAnchor, setDateAnchor] = useState<string>(getTodayLagos());
  const [monthAnchor, setMonthAnchor] = useState<string>(getTodayLagos().slice(0, 7));

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ReportResponse | null>(null);

  const [exportingFormat, setExportingFormat] = useState<'xlsx' | 'pdf' | null>(null);
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);

  const handleDownloadBackup = async () => {
    setDownloadingBackup(true);
    setBackupNotice(null);
    try {
      const res = await fetch('/api/admin/backup', {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (res.status === 429) {
        const data = await res.json().catch(() => ({}));
        const retrySeconds = data.retry_after_seconds || 60;
        setBackupNotice(`Rate limit: Please wait ${retrySeconds}s before requesting another backup.`);
        return;
      }

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to generate database backup');
      }

      const backupData = await res.json();
      const blob = new Blob([JSON.stringify(backupData, null, 2)], {
        type: 'application/json',
      });
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `csaa-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(downloadUrl);
      setBackupNotice('Full database backup snapshot downloaded successfully.');
    } catch (err: any) {
      setBackupNotice(`Backup failed: ${err.message}`);
    } finally {
      setDownloadingBackup(false);
    }
  };

  // Fetch report data
  const fetchReport = async () => {
    setLoading(true);
    setError(null);

    try {
      let url = `/api/admin/report?period=${period}`;
      if (period === 'monthly') {
        url += `&month=${monthAnchor}`;
      } else {
        url += `&date=${dateAnchor}`;
      }

      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to fetch report');
      }

      const data: ReportResponse = await res.json();
      setReport(data);
    } catch (err: any) {
      setError(err.message || 'Error loading report');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, [period, dateAnchor, monthAnchor]);

  // Quick Date Navigation
  const shiftDateDays = (days: number) => {
    const [y, m, d] = dateAnchor.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    dt.setUTCDate(dt.getUTCDate() + days);
    setDateAnchor(dt.toISOString().slice(0, 10));
  };

  const shiftMonth = (deltaMonths: number) => {
    const [y, m] = monthAnchor.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1, 12, 0, 0));
    const newY = dt.getUTCFullYear();
    const newM = String(dt.getUTCMonth() + 1).padStart(2, '0');
    setMonthAnchor(`${newY}-${newM}`);
  };

  // Export File Handler
  const handleExport = async (format: 'xlsx' | 'pdf') => {
    setExportingFormat(format);
    try {
      let url = `/api/admin/report/export?period=${period}&format=${format}`;
      if (period === 'monthly') {
        url += `&month=${monthAnchor}`;
      } else {
        url += `&date=${dateAnchor}`;
      }

      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Export to ${format.toUpperCase()} failed`);
      }

      // Extract filename from Content-Disposition header if available
      const disposition = res.headers.get('Content-Disposition');
      let filename = `SAA-${period}-${period === 'monthly' ? monthAnchor : dateAnchor}.${format}`;
      if (disposition && disposition.includes('filename=')) {
        const match = disposition.match(/filename="?([^"]+)"?/);
        if (match && match[1]) {
          filename = match[1];
        }
      }

      const blob = await res.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(downloadUrl);
    } catch (err: any) {
      alert(`Export error: ${err.message}`);
    } finally {
      setExportingFormat(null);
    }
  };

  // Badge helper
  const renderStatusBadge = (status: 'PRESENT' | 'LATE' | 'ABSENT' | 'EXPECTED' | 'ON LEAVE') => {
    switch (status) {
      case 'ON LEAVE':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-display font-semibold bg-sky-950/80 text-sky-300 border border-sky-800/60">
            <Calendar className="w-3 h-3" />
            <span>ON LEAVE</span>
          </span>
        );
      case 'PRESENT':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-display font-semibold bg-emerald-950/80 text-emerald-300 border border-emerald-800/60">
            <CheckCircle2 className="w-3 h-3" />
            <span>PRESENT</span>
          </span>
        );
      case 'LATE':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-display font-semibold bg-amber-950/80 text-amber-300 border border-amber-800/60">
            <AlertCircle className="w-3 h-3" />
            <span>LATE</span>
          </span>
        );
      case 'ABSENT':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-display font-semibold bg-rose-950/80 text-rose-300 border border-rose-800/60">
            <XCircle className="w-3 h-3" />
            <span>ABSENT</span>
          </span>
        );
      case 'EXPECTED':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-display font-semibold bg-fort-green-deep text-fort-mint/80 border border-fort-green-border">
            <HelpCircle className="w-3 h-3" />
            <span>EXPECTED</span>
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header Card with Period Selection & Export Actions */}
      <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-heading font-bold text-white tracking-tight flex items-center gap-2.5">
              <FileSpreadsheet className="w-5 h-5 text-fort-gold" />
              <span>Attendance Reports & Export</span>
            </h1>
            <p className="text-xs text-fort-mint/70 mt-1 font-body">
              Africa/Lagos time (UTC+1) • Monday to Sunday weeks • Full shift details & summaries
            </p>
          </div>

          {/* Export Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              id="btn-export-excel"
              type="button"
              onClick={() => handleExport('xlsx')}
              disabled={exportingFormat !== null || loading}
              className="flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-display font-bold bg-emerald-800/90 hover:bg-emerald-700 text-emerald-100 border border-emerald-600/40 transition shadow-sm disabled:opacity-50 cursor-pointer"
            >
              {exportingFormat === 'xlsx' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" />
              )}
              <span>Export Excel</span>
            </button>

            <button
              id="btn-export-pdf"
              type="button"
              onClick={() => handleExport('pdf')}
              disabled={exportingFormat !== null || loading}
              className="flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-display font-bold bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 transition shadow-sm disabled:opacity-50 cursor-pointer"
            >
              {exportingFormat === 'pdf' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              <span>Export PDF</span>
            </button>

            <button
              id="btn-admin-backup"
              type="button"
              onClick={handleDownloadBackup}
              disabled={downloadingBackup}
              title="Download raw PostgreSQL database backup snapshot (Admin only, 1 req/min)"
              className="flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-display font-bold bg-fort-green hover:bg-fort-green/80 text-fort-mint border border-fort-green-border transition shadow-sm disabled:opacity-50 cursor-pointer"
            >
              {downloadingBackup ? (
                <Loader2 className="w-4 h-4 animate-spin text-fort-gold" />
              ) : (
                <Download className="w-4 h-4 text-fort-gold" />
              )}
              <span>Download DB Backup (JSON)</span>
            </button>

            <a
              id="btn-download-features-md"
              href="/SAA_FEATURES_AND_ROADMAP.md"
              download="SAA_FEATURES_AND_ROADMAP.md"
              title="Download full SAA Current Features & Future Roadmap in Markdown (.md)"
              className="flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-display font-bold bg-fort-green-deep hover:bg-fort-green text-fort-cream border border-fort-green-border hover:border-fort-gold/50 transition shadow-sm cursor-pointer"
            >
              <Download className="w-4 h-4 text-fort-gold" />
              <span>Features & Roadmap (.md)</span>
            </a>
          </div>
        </div>

        {backupNotice && (
          <div
            id="backup-notice"
            className={`mt-3 p-2.5 rounded-xl text-xs flex items-center gap-2 border ${
              backupNotice.includes('Rate limit') || backupNotice.includes('failed')
                ? 'bg-rose-950/60 border-rose-800/80 text-rose-200'
                : 'bg-emerald-950/60 border-emerald-800/80 text-emerald-200'
            }`}
          >
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{backupNotice}</span>
          </div>
        )}

        <div className="border-t border-fort-green-border my-4" />

        {/* Controls Bar: Period Tabs + Date Picker */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          {/* Period Selector Tabs */}
          <div className="flex items-center gap-1.5 p-1 bg-fort-green-deep border border-fort-green-border rounded-xl">
            <button
              id="period-tab-daily"
              type="button"
              onClick={() => setPeriod('daily')}
              className={`py-1.5 px-3.5 rounded-lg text-xs font-display font-bold transition cursor-pointer ${
                period === 'daily'
                  ? 'bg-fort-gold text-slate-950 shadow-sm'
                  : 'text-fort-mint/70 hover:text-white hover:bg-fort-green'
              }`}
            >
              Daily
            </button>
            <button
              id="period-tab-weekly"
              type="button"
              onClick={() => setPeriod('weekly')}
              className={`py-1.5 px-3.5 rounded-lg text-xs font-display font-bold transition cursor-pointer ${
                period === 'weekly'
                  ? 'bg-fort-gold text-slate-950 shadow-sm'
                  : 'text-fort-mint/70 hover:text-white hover:bg-fort-green'
              }`}
            >
              Weekly
            </button>
            <button
              id="period-tab-monthly"
              type="button"
              onClick={() => setPeriod('monthly')}
              className={`py-1.5 px-3.5 rounded-lg text-xs font-display font-bold transition cursor-pointer ${
                period === 'monthly'
                  ? 'bg-fort-gold text-slate-950 shadow-sm'
                  : 'text-fort-mint/70 hover:text-white hover:bg-fort-green'
              }`}
            >
              Monthly
            </button>
          </div>

          {/* Date / Month Picker Navigation */}
          <div className="flex items-center gap-2">
            {period === 'monthly' ? (
              <div className="flex items-center gap-1.5 bg-fort-green-deep border border-fort-green-border rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="p-1.5 rounded-lg text-fort-mint/70 hover:text-white hover:bg-fort-green transition cursor-pointer"
                  title="Previous Month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <input
                  type="month"
                  id="picker-month"
                  value={monthAnchor}
                  onChange={(e) => setMonthAnchor(e.target.value)}
                  className="bg-transparent text-xs text-white px-2 py-1 focus:outline-none cursor-pointer font-mono"
                />
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="p-1.5 rounded-lg text-fort-mint/70 hover:text-white hover:bg-fort-green transition cursor-pointer"
                  title="Next Month"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 bg-fort-green-deep border border-fort-green-border rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => shiftDateDays(period === 'weekly' ? -7 : -1)}
                  className="p-1.5 rounded-lg text-fort-mint/70 hover:text-white hover:bg-fort-green transition cursor-pointer"
                  title={period === 'weekly' ? 'Previous Week' : 'Previous Day'}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <input
                  type="date"
                  id="picker-date"
                  value={dateAnchor}
                  onChange={(e) => setDateAnchor(e.target.value)}
                  className="bg-transparent text-xs text-white px-2 py-1 focus:outline-none cursor-pointer font-mono"
                />
                <button
                  type="button"
                  onClick={() => shiftDateDays(period === 'weekly' ? 7 : 1)}
                  className="p-1.5 rounded-lg text-fort-mint/70 hover:text-white hover:bg-fort-green transition cursor-pointer"
                  title={period === 'weekly' ? 'Next Week' : 'Next Day'}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                const today = getTodayLagos();
                setDateAnchor(today);
                setMonthAnchor(today.slice(0, 7));
              }}
              className="px-3 py-2 rounded-xl text-xs font-display font-semibold bg-fort-green hover:bg-fort-green-border text-fort-cream border border-fort-green-border transition cursor-pointer"
            >
              Today
            </button>
          </div>
        </div>

        {/* Current Active Period Info Bar */}
        {report && (
          <div className="mt-4 pt-3 border-t border-fort-green-border flex flex-wrap items-center justify-between text-xs text-fort-mint/70">
            <span className="font-display font-semibold text-white">{report.period_label}</span>
            <span className="font-body">
              Generated at: <strong className="text-fort-gold font-mono">{report.generated_at_lagos}</strong>
            </span>
          </div>
        )}
      </div>

      {/* Error state */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-950/40 border border-rose-800/60 text-rose-300 text-xs flex items-center gap-2 font-body">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Loading state */}
      {loading && !report && (
        <div className="py-16 flex flex-col items-center justify-center text-fort-mint">
          <Loader2 className="w-8 h-8 animate-spin text-fort-gold mb-3" />
          <p className="text-xs font-display uppercase tracking-wider text-fort-gold">Generating {period} attendance report...</p>
        </div>
      )}

      {report && (
        <>
          {/* Summary Metric Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            <div className="bg-fort-green-card border border-fort-green-border rounded-xl p-3.5 shadow-sm">
              <span className="text-[11px] font-display font-medium text-fort-mint/70 block">Total Staff</span>
              <span className="text-lg font-mono font-bold text-white mt-0.5 block">
                {report.summary.total_staff}
              </span>
            </div>

            <div className="bg-fort-green-card border border-fort-green-border rounded-xl p-3.5 shadow-sm">
              <span className="text-[11px] font-display font-medium text-fort-mint/70 block">Total Shifts</span>
              <span className="text-lg font-mono font-bold text-fort-gold mt-0.5 block">
                {report.summary.total_shifts}
              </span>
            </div>

            <div className="bg-fort-green-card border border-fort-green-border rounded-xl p-3.5 shadow-sm">
              <span className="text-[11px] font-display font-medium text-fort-mint/70 block">Total Hours</span>
              <span className="text-lg font-mono font-bold text-fort-cream mt-0.5 block">
                {report.summary.total_hours.toFixed(1)} hrs
              </span>
            </div>

            <div className="bg-fort-green-card border border-fort-green-border rounded-xl p-3.5 shadow-sm">
              <span className="text-[11px] font-display font-medium text-emerald-400 block">Present</span>
              <span className="text-lg font-mono font-bold text-emerald-400 mt-0.5 block">
                {report.summary.days_present}
              </span>
            </div>

            <div className="bg-fort-green-card border border-fort-green-border rounded-xl p-3.5 shadow-sm">
              <span className="text-[11px] font-display font-medium text-amber-400 block">Late</span>
              <span className="text-lg font-mono font-bold text-amber-400 mt-0.5 block">
                {report.summary.days_late}
              </span>
            </div>

            <div className="bg-fort-green-card border border-fort-green-border rounded-xl p-3.5 shadow-sm">
              <span className="text-[11px] font-display font-medium text-rose-400 block">Absent</span>
              <span className="text-lg font-mono font-bold text-rose-400 mt-0.5 block">
                {report.summary.days_absent}
              </span>
            </div>

            <div className="bg-fort-green-card border border-fort-green-border rounded-xl p-3.5 shadow-sm">
              <span className="text-[11px] font-display font-medium text-sky-400 block">On Leave</span>
              <span className="text-lg font-mono font-bold text-sky-400 mt-0.5 block">
                {report.summary.days_on_leave ?? 0}
              </span>
            </div>
          </div>

          {/* Section A: Daily Roster (Only for Daily period) */}
          {period === 'daily' && report.roster && (
            <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-5 sm:p-6 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-heading font-bold text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-fort-gold" />
                  <span>Daily Roster (Scheduled Staff)</span>
                </h2>
                <span className="text-xs text-fort-mint/70 font-display">
                  {report.roster.length} scheduled on this day
                </span>
              </div>

              {report.roster.length === 0 ? (
                <div className="py-8 text-center text-fort-mint/60 text-xs font-body">
                  No staff members scheduled to work on this weekday.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-fort-green-border text-fort-mint/70 font-display font-semibold">
                        <th className="pb-3 pl-1">Staff Member</th>
                        <th className="pb-3">Shift Start</th>
                        <th className="pb-3">Clock-In (WAT)</th>
                        <th className="pb-3">Clock-Out (WAT)</th>
                        <th className="pb-3">Hours</th>
                        <th className="pb-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-fort-green-border">
                      {report.roster.map((r) => (
                        <tr key={r.user_id} className="hover:bg-fort-green-deep/50 transition">
                          <td className="py-3.5 pl-1 font-medium text-white font-heading">
                            <div>{r.staff_name}</div>
                            <div className="text-[11px] text-fort-mint/60 font-body">{r.staff_email}</div>
                          </td>
                          <td className="py-3.5 text-fort-mint font-mono">
                            {r.scheduled_start_time} (+{r.grace_minutes}m)
                          </td>
                          <td className="py-3.5 text-white font-mono">
                            {r.clock_in_time}
                          </td>
                          <td className="py-3.5 text-white font-mono">
                            <div>{r.clock_out_time}</div>
                            {r.auto_closed && (
                              <div className="text-[10px] text-amber-300 font-display">
                                {r.clock_out_source === 'auto_geofence' ? 'Auto Exit' : 'Auto End'}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 text-fort-cream font-mono">
                            {r.total_hours != null ? `${r.total_hours.toFixed(2)}h` : '—'}
                          </td>
                          <td className="py-3.5">
                            {renderStatusBadge(r.status)}
                            {r.leave_type && (
                              <div className="text-[11px] text-sky-400 font-medium mt-0.5">
                                {r.leave_type}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Section B: Per-Staff Summary Table (Weekly & Monthly periods) */}
          {(period === 'weekly' || period === 'monthly') && (
            <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-5 sm:p-6 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-heading font-bold text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-fort-gold" />
                  <span>Per-Staff Summary ({period === 'weekly' ? 'Week' : 'Month'})</span>
                </h2>
                <span className="text-xs text-fort-mint/70 font-display">
                  {report.summary.per_staff.length} staff members
                </span>
              </div>

              {report.summary.per_staff.length === 0 ? (
                <div className="py-8 text-center text-fort-mint/60 text-xs font-body">
                  No active staff members found.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-fort-green-border text-fort-mint/70 font-display font-semibold">
                        <th className="pb-3 pl-1">Staff Member</th>
                        <th className="pb-3 text-center">Scheduled</th>
                        <th className="pb-3 text-center text-emerald-400">Present</th>
                        <th className="pb-3 text-center text-amber-400">Late</th>
                        <th className="pb-3 text-center text-rose-400">Absent</th>
                        <th className="pb-3 text-center text-sky-400">On Leave</th>
                        <th className="pb-3 text-center text-fort-mint/60">Expected</th>
                        <th className="pb-3 text-right pr-2">Total Hours</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-fort-green-border">
                      {report.summary.per_staff.map((s) => (
                        <tr key={s.user_id} className="hover:bg-fort-green-deep/50 transition">
                          <td className="py-3 pl-1 font-medium text-white font-heading">
                            <div>{s.staff_name}</div>
                            <div className="text-[11px] text-fort-mint/60 font-body">{s.staff_email}</div>
                          </td>
                          <td className="py-3 text-center text-fort-cream font-mono">
                            {s.days_scheduled}
                          </td>
                          <td className="py-3 text-center font-bold text-emerald-400 font-mono">
                            {s.days_present}
                          </td>
                          <td className="py-3 text-center font-bold text-amber-400 font-mono">
                            {s.days_late}
                          </td>
                          <td className="py-3 text-center font-bold text-rose-400 font-mono">
                            {s.days_absent}
                          </td>
                          <td className="py-3 text-center font-bold text-sky-400 font-mono">
                            {s.days_on_leave ?? 0}
                          </td>
                          <td className="py-3 text-center text-fort-mint/60 font-mono">
                            {s.days_expected}
                          </td>
                          <td className="py-3 text-right pr-2 font-bold text-fort-gold font-mono">
                            {s.total_hours.toFixed(2)} hrs
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Section C: Detail Attendance Shifts List */}
          <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-5 sm:p-6 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-heading font-bold text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-fort-gold" />
                <span>Attendance Shifts Detail</span>
              </h2>
              <span className="text-xs text-fort-mint/70 font-display">
                {report.details.length} shift record{report.details.length === 1 ? '' : 's'}
              </span>
            </div>

            {/* Empty State: plain English message if no shifts found */}
            {report.details.length === 0 ? (
              <div className="py-12 px-4 text-center rounded-xl bg-fort-green-deep border border-fort-green-border">
                <FolderOpen className="w-10 h-10 text-fort-mint/40 mx-auto mb-3" />
                <p className="text-sm font-heading font-semibold text-white">
                  No attendance records found for this period.
                </p>
                <p className="text-xs text-fort-mint/60 mt-1 font-body">
                  There are no recorded clock-in or clock-out entries for {report.period_label}.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-fort-green-border text-fort-mint/70 font-display font-semibold">
                      <th className="pb-3 pl-1">Staff Member</th>
                      <th className="pb-3">Date</th>
                      <th className="pb-3">Clock-In (WAT)</th>
                      <th className="pb-3">Clock-Out (WAT)</th>
                      <th className="pb-3">Hours</th>
                      <th className="pb-3">Status</th>
                      <th className="pb-3">Geofence Flags</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-fort-green-border">
                    {report.details.map((d) => (
                      <tr key={d.id} className="hover:bg-fort-green-deep/50 transition">
                        <td className="py-3 pl-1 font-medium text-white font-heading">
                          <div>{d.staff_name}</div>
                          <div className="text-[11px] text-fort-mint/60 font-body">{d.staff_email}</div>
                        </td>
                        <td className="py-3 text-fort-mint font-mono">{d.work_date}</td>
                        <td className="py-3 text-white font-mono">{d.clock_in_time}</td>
                        <td className="py-3 text-white font-mono">{d.clock_out_time}</td>
                        <td className="py-3 text-fort-cream font-mono font-bold">
                          {d.total_hours != null ? `${d.total_hours.toFixed(2)} hrs` : 'Active'}
                        </td>
                        <td className="py-3">
                          {d.is_late ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-display font-semibold bg-amber-950/80 text-amber-300 border border-amber-800/60">
                              LATE
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-display font-semibold bg-emerald-950/80 text-emerald-300 border border-emerald-800/60">
                              ON TIME
                            </span>
                          )}
                        </td>
                        <td className="py-3 text-[11px] font-display">
                          {d.auto_closed ? (
                            <span className="text-amber-300 font-medium">
                              {d.clock_out_source === 'auto_geofence'
                                ? `Auto Exit (${d.clock_out_distance_m ?? 0}m${d.clock_out_accuracy_m != null ? `, ±${d.clock_out_accuracy_m}m` : ''})`
                                : d.clock_out_source === 'auto_shift_close'
                                ? 'Auto Shift-End'
                                : 'Auto Closed'}
                            </span>
                          ) : d.clock_out_outside_geofence ? (
                            <span className="text-amber-400 font-semibold">
                              Flagged exit ({d.clock_out_distance_m ?? 0}m)
                            </span>
                          ) : d.clock_in_within_geofence ? (
                            <span className="text-fort-mint">Verified on grounds</span>
                          ) : (
                            <span className="text-fort-mint/40">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Section D: Approved Staff Leaves in Period */}
          <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-5 sm:p-6 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-heading font-bold text-white flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-fort-gold" />
                <span>Approved Leave in Period</span>
              </h2>
              <span className="text-xs text-fort-mint/70 font-display">
                {report.leaves ? report.leaves.length : 0} leave record{report.leaves?.length === 1 ? '' : 's'}
              </span>
            </div>

            {!report.leaves || report.leaves.length === 0 ? (
              <div className="py-8 text-center text-fort-mint/60 text-xs font-body">
                No approved leave records found for this period.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-fort-green-border text-fort-mint/70 font-display font-semibold">
                      <th className="pb-3 pl-1">Staff Member</th>
                      <th className="pb-3">Leave Type</th>
                      <th className="pb-3">Start Date</th>
                      <th className="pb-3">End Date</th>
                      <th className="pb-3 text-center">Scheduled Days</th>
                      <th className="pb-3">Status</th>
                      <th className="pb-3 pr-2">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-fort-green-border">
                    {report.leaves.map((l) => (
                      <tr key={l.id} className="hover:bg-fort-green-deep/50 transition">
                        <td className="py-3 pl-1 font-medium text-white font-heading">
                          <div>{l.staff_name}</div>
                          <div className="text-[11px] text-fort-mint/60 font-body">{l.staff_email}</div>
                        </td>
                        <td className="py-3 text-fort-gold font-medium">{l.leave_type_name}</td>
                        <td className="py-3 text-fort-cream font-mono">{l.start_date}</td>
                        <td className="py-3 text-fort-cream font-mono">{l.end_date}</td>
                        <td className="py-3 text-center font-bold text-white font-mono">{l.quantity}</td>
                        <td className="py-3">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800">
                            {l.status}
                          </span>
                        </td>
                        <td className="py-3 text-fort-mint/70 pr-2 italic">{l.reason || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
