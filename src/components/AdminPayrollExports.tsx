import React, { useState, useEffect, useCallback } from 'react';
import {
  FileSpreadsheet,
  Clock,
  UserCheck,
  ShieldAlert,
  Download,
  Save,
  CheckCircle,
  AlertCircle,
  FileText,
  Calendar,
  Layers,
  History,
  Info,
  RefreshCw,
  Lock,
} from 'lucide-react';
import { PayrollSettingsState, ExportAuditItem, StaffDropdownItem } from '../types';

export const AdminPayrollExports: React.FC = () => {
  // Active sub-tab
  const [activeTab, setActiveTab] = useState<'payroll' | 'sar' | 'audit'>('payroll');

  // Payroll Settings state
  const [settings, setSettings] = useState<PayrollSettingsState | null>(null);
  const [overtimeEnabled, setOvertimeEnabled] = useState<boolean>(false);
  const [thresholdHours, setThresholdHours] = useState<string>('');
  const [savingSettings, setSavingSettings] = useState<boolean>(false);
  const [settingsSuccess, setSettingsSuccess] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  // Payroll Export state
  const [payrollStartDate, setPayrollStartDate] = useState<string>('');
  const [payrollEndDate, setPayrollEndDate] = useState<string>('');
  const [payrollFormat, setPayrollFormat] = useState<'xlsx' | 'csv'>('xlsx');
  const [payrollCsvType, setPayrollCsvType] = useState<'both' | 'summary' | 'details'>('both');
  const [exportingPayroll, setExportingPayroll] = useState<boolean>(false);
  const [payrollExportMsg, setPayrollExportMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // SAR state
  const [staffList, setStaffList] = useState<StaffDropdownItem[]>([]);
  const [selectedStaffId, setSelectedStaffId] = useState<string>('');
  const [sarPurpose, setSarPurpose] = useState<string>('');
  const [sarStartDate, setSarStartDate] = useState<string>('');
  const [sarEndDate, setSarEndDate] = useState<string>('');
  const [sarFormat, setSarFormat] = useState<'json' | 'xlsx'>('json');
  const [exportingSar, setExportingSar] = useState<boolean>(false);
  const [sarMsg, setSarMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Audit state
  const [auditLogs, setAuditLogs] = useState<ExportAuditItem[]>([]);
  const [loadingAudit, setLoadingAudit] = useState<boolean>(false);

  // Initial date preset defaults (Current Month)
  useEffect(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const today = String(now.getDate()).padStart(2, '0');
    setPayrollStartDate(`${year}-${month}-01`);
    setPayrollEndDate(`${year}-${month}-${today}`);
  }, []);

  // Fetch Payroll Settings
  const fetchPayrollSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/payroll/settings');
      const data = await res.json();
      if (res.ok && data.ok) {
        setSettings(data.settings);
        setOvertimeEnabled(data.settings.overtime_enabled);
        setThresholdHours(
          data.settings.overtime_threshold_hours !== null && data.settings.overtime_threshold_hours !== undefined
            ? String(data.settings.overtime_threshold_hours)
            : ''
        );
      }
    } catch {
      // Benign fallback
    }
  }, []);

  // Fetch Staff List for SAR selector
  const fetchStaffList = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/subject-access/staff');
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.staff)) {
        setStaffList(data.staff);
        if (data.staff.length > 0 && !selectedStaffId) {
          setSelectedStaffId(data.staff[0].id);
        }
      }
    } catch {
      // Benign fallback
    }
  }, [selectedStaffId]);

  // Fetch Audit Logs
  const fetchAuditLogs = useCallback(async () => {
    setLoadingAudit(true);
    try {
      const res = await fetch('/api/admin/exports/audit');
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.logs)) {
        setAuditLogs(data.logs);
      }
    } catch {
      // Benign fallback
    } finally {
      setLoadingAudit(false);
    }
  }, []);

  useEffect(() => {
    fetchPayrollSettings();
    fetchStaffList();
    fetchAuditLogs();
  }, [fetchPayrollSettings, fetchStaffList, fetchAuditLogs]);

  // Quick Preset Helper for Payroll Dates
  const applyPreset = (preset: 'this_week' | 'last_week' | 'this_month' | 'last_month') => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const d = now.getDate();

    if (preset === 'this_month') {
      const start = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
      const end = new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
      setPayrollStartDate(start);
      setPayrollEndDate(end);
    } else if (preset === 'last_month') {
      const start = new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10);
      const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      setPayrollStartDate(start);
      setPayrollEndDate(end);
    } else if (preset === 'this_week') {
      const day = now.getDay();
      const diffToMonday = day === 0 ? -6 : 1 - day;
      const monday = new Date(now.getTime() + diffToMonday * 86400000);
      const sunday = new Date(monday.getTime() + 6 * 86400000);
      setPayrollStartDate(monday.toISOString().slice(0, 10));
      setPayrollEndDate(sunday.toISOString().slice(0, 10));
    } else if (preset === 'last_week') {
      const day = now.getDay();
      const diffToMonday = day === 0 ? -6 : 1 - day;
      const lastMonday = new Date(now.getTime() + (diffToMonday - 7) * 86400000);
      const lastSunday = new Date(lastMonday.getTime() + 6 * 86400000);
      setPayrollStartDate(lastMonday.toISOString().slice(0, 10));
      setPayrollEndDate(lastSunday.toISOString().slice(0, 10));
    }
  };

  // Save Payroll Settings
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsSuccess(null);
    setSettingsError(null);

    let parsedThreshold: number | null = null;
    if (overtimeEnabled) {
      if (!thresholdHours.trim()) {
        setSettingsError('Please enter the weekly overtime threshold in hours.');
        setSavingSettings(false);
        return;
      }
      parsedThreshold = Number(thresholdHours);
      if (isNaN(parsedThreshold) || parsedThreshold <= 0 || parsedThreshold > 168) {
        setSettingsError('Threshold hours must be a number between 0 and 168.');
        setSavingSettings(false);
        return;
      }
    }

    try {
      const res = await fetch('/api/admin/payroll/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          overtime_enabled: overtimeEnabled,
          overtime_threshold_hours: parsedThreshold,
          overtime_period: 'weekly',
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setSettings(data.settings);
        setSettingsSuccess('Payroll and overtime settings saved successfully.');
        setTimeout(() => setSettingsSuccess(null), 4000);
      } else {
        setSettingsError(data.error || 'Failed to save settings.');
      }
    } catch (err: any) {
      setSettingsError(err.message || 'Network error.');
    } finally {
      setSavingSettings(false);
    }
  };

  // Download Payroll Export
  const handleDownloadPayroll = async () => {
    if (!payrollStartDate || !payrollEndDate) {
      setPayrollExportMsg({ type: 'error', text: 'Please select both start and end dates.' });
      return;
    }
    if (payrollStartDate > payrollEndDate) {
      setPayrollExportMsg({ type: 'error', text: 'Start date cannot be after end date.' });
      return;
    }

    setExportingPayroll(true);
    setPayrollExportMsg(null);

    try {
      const url = `/api/admin/payroll/export?startDate=${payrollStartDate}&endDate=${payrollEndDate}&format=${payrollFormat}&type=${payrollCsvType}`;
      const res = await fetch(url);
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to generate payroll export');
      }

      const blob = await res.blob();
      const contentDisposition = res.headers.get('Content-Disposition');
      let filename = `SAA-Payroll-${payrollStartDate}-to-${payrollEndDate}.${payrollFormat}`;
      if (contentDisposition) {
        const match = contentDisposition.match(/filename="?([^";]+)"?/);
        if (match && match[1]) filename = match[1];
      }

      const downloadUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(downloadUrl);
      document.body.removeChild(a);

      setPayrollExportMsg({ type: 'success', text: `Successfully downloaded ${filename}` });
      fetchAuditLogs();
    } catch (err: any) {
      setPayrollExportMsg({ type: 'error', text: err.message || 'Download failed.' });
    } finally {
      setExportingPayroll(false);
    }
  };

  // Download Subject-Access Request Export
  const handleDownloadSar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStaffId) {
      setSarMsg({ type: 'error', text: 'Please select a staff member.' });
      return;
    }
    if (!sarPurpose.trim()) {
      setSarMsg({ type: 'error', text: 'Please enter a purpose or tracking reference for this request.' });
      return;
    }

    setExportingSar(true);
    setSarMsg(null);

    try {
      const res = await fetch('/api/admin/subject-access/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: selectedStaffId,
          purpose_or_reference: sarPurpose.trim(),
          startDate: sarStartDate || undefined,
          endDate: sarEndDate || undefined,
          format: sarFormat,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to generate subject-access export');
      }

      const blob = await res.blob();
      const contentDisposition = res.headers.get('Content-Disposition');
      let filename = `SAA-SAR-export.${sarFormat}`;
      if (contentDisposition) {
        const match = contentDisposition.match(/filename="?([^";]+)"?/);
        if (match && match[1]) filename = match[1];
      }

      const downloadUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(downloadUrl);
      document.body.removeChild(a);

      setSarMsg({ type: 'success', text: `Downloaded Data Subject Access report: ${filename}` });
      fetchAuditLogs();
    } catch (err: any) {
      setSarMsg({ type: 'error', text: err.message || 'SAR generation failed.' });
    } finally {
      setExportingSar(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-fort-gold/5 rounded-full blur-3xl -z-10 pointer-events-none" />
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-fort-gold/10 border border-fort-gold/30 text-fort-gold text-xs font-display font-semibold mb-2">
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>SAA Business Pack</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-display font-bold text-fort-cream tracking-tight">
              Payroll & Subject-Access Exports
            </h1>
            <p className="text-fort-mint/70 text-xs sm:text-sm mt-1 max-w-2xl">
              Organisation-scoped actual clocked hours exports, admin overtime rules configuration, and official Data Subject Access Requests (DSAR).
            </p>
          </div>

          {/* Sub-tab Switcher */}
          <div className="flex items-center gap-1.5 p-1 bg-fort-green-deep/80 border border-fort-green-border rounded-xl">
            <button
              id="subtab-payroll"
              type="button"
              onClick={() => setActiveTab('payroll')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-display font-semibold transition ${
                activeTab === 'payroll'
                  ? 'bg-fort-green text-fort-gold shadow-sm border border-fort-gold/30'
                  : 'text-fort-mint/70 hover:text-white'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Payroll</span>
            </button>
            <button
              id="subtab-sar"
              type="button"
              onClick={() => setActiveTab('sar')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-display font-semibold transition ${
                activeTab === 'sar'
                  ? 'bg-fort-green text-fort-gold shadow-sm border border-fort-gold/30'
                  : 'text-fort-mint/70 hover:text-white'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Subject-Access</span>
            </button>
            <button
              id="subtab-audit"
              type="button"
              onClick={() => setActiveTab('audit')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-display font-semibold transition ${
                activeTab === 'audit'
                  ? 'bg-fort-green text-fort-gold shadow-sm border border-fort-gold/30'
                  : 'text-fort-mint/70 hover:text-white'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Export Audit</span>
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* TAB 1: PAYROLL SETTINGS & EXPORT */}
      {/* ========================================================= */}
      {activeTab === 'payroll' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Overtime Policy Settings (5 cols) */}
          <div className="lg:col-span-5 bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-xl flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2.5 pb-4 border-b border-fort-green-border mb-4">
                <Clock className="w-5 h-5 text-fort-gold" />
                <div>
                  <h2 className="text-base font-display font-bold text-fort-cream">Overtime Rules</h2>
                  <p className="text-xs text-fort-mint/70">Configure organisation weekly threshold</p>
                </div>
              </div>

              <form onSubmit={handleSaveSettings} className="space-y-4">
                {/* Overtime Toggle */}
                <div className="bg-fort-green-deep/50 border border-fort-green-border rounded-xl p-4 flex items-center justify-between">
                  <div>
                    <label htmlFor="overtime-toggle" className="text-sm font-display font-semibold text-fort-cream block cursor-pointer">
                      Weekly Overtime Tracking
                    </label>
                    <span className="text-xs text-fort-mint/70 block mt-0.5">
                      {overtimeEnabled ? 'Enabled for completed shifts' : 'Disabled by default'}
                    </span>
                  </div>
                  <input
                    id="overtime-toggle"
                    type="checkbox"
                    checked={overtimeEnabled}
                    onChange={(e) => setOvertimeEnabled(e.target.checked)}
                    className="w-5 h-5 accent-emerald-500 rounded cursor-pointer"
                  />
                </div>

                {/* Threshold Hours Input */}
                {overtimeEnabled && (
                  <div className="space-y-1.5 animate-fadeIn">
                    <label htmlFor="overtime-threshold-input" className="text-xs font-display font-semibold text-fort-mint block">
                      Weekly Threshold (Hours)
                    </label>
                    <div className="relative">
                      <input
                        id="overtime-threshold-input"
                        type="number"
                        step="0.5"
                        min="1"
                        max="168"
                        placeholder="e.g. 40.0"
                        value={thresholdHours}
                        onChange={(e) => setThresholdHours(e.target.value)}
                        className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl px-3.5 py-2.5 text-sm text-fort-cream placeholder-fort-mint/40 focus:outline-none focus:border-fort-gold"
                      />
                      <span className="absolute right-3.5 top-2.5 text-xs text-fort-mint/60">hrs / week</span>
                    </div>
                    <p className="text-[11px] text-fort-mint/60">
                      Standard period: <strong className="text-fort-cream">Weekly (WAT, Monday–Sunday)</strong>
                    </p>
                  </div>
                )}

                {/* Formula Preview Box */}
                <div className="bg-slate-900/60 border border-fort-green-border/60 rounded-xl p-3 text-xs space-y-1 text-fort-mint/80">
                  <div className="font-semibold text-fort-cream flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-fort-gold" />
                    <span>Calculation Formula</span>
                  </div>
                  <p className="font-mono text-[11px] text-emerald-300">
                    {overtimeEnabled && thresholdHours
                      ? `weekly_overtime = max(0, weekly_worked_hours - ${thresholdHours})`
                      : '“Overtime threshold not configured.”'}
                  </p>
                  <p className="text-[10px] text-fort-mint/60 leading-tight">
                    Only completed shifts count toward worked hours. Approved leave is recorded separately and never counted as worked time or absence.
                  </p>
                </div>

                {/* Strict Boundary Notice */}
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 flex items-start gap-2.5 text-xs text-amber-200/90">
                  <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <p className="text-[11px] leading-relaxed">
                    <strong>Owner Decision:</strong> No money, pay rates, deductions, taxes, or payments are processed. This tool calculates pure time quantities for your external payroll processor.
                  </p>
                </div>

                {settingsSuccess && (
                  <div className="p-2.5 bg-emerald-500/20 border border-emerald-500/40 rounded-xl text-xs text-emerald-300 flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 shrink-0" />
                    <span>{settingsSuccess}</span>
                  </div>
                )}
                {settingsError && (
                  <div className="p-2.5 bg-red-500/20 border border-red-500/40 rounded-xl text-xs text-red-300 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{settingsError}</span>
                  </div>
                )}

                <button
                  id="save-payroll-settings-btn"
                  type="submit"
                  disabled={savingSettings}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-gradient-to-r from-fort-gold to-fort-gold-deep text-slate-950 font-display font-bold text-xs rounded-xl shadow-md hover:brightness-110 transition disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingSettings ? 'Saving...' : 'Save Overtime Policy'}</span>
                </button>
              </form>
            </div>

            {settings?.updated_at && (
              <p className="text-[10px] text-fort-mint/50 mt-4 text-center">
                Last updated: {new Date(settings.updated_at).toLocaleString()}
              </p>
            )}
          </div>

          {/* Export Generator (7 cols) */}
          <div className="lg:col-span-7 bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-xl flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-fort-green-border mb-5">
                <div className="flex items-center gap-2.5">
                  <Download className="w-5 h-5 text-emerald-400" />
                  <div>
                    <h2 className="text-base font-display font-bold text-fort-cream">Generate Payroll-Ready Export</h2>
                    <p className="text-xs text-fort-mint/70">Summary metrics & per-staff detailed workbook</p>
                  </div>
                </div>

                <div className="text-right">
                  <span className="text-[11px] text-fort-mint/70 block">Time Zone</span>
                  <span className="text-xs font-mono font-bold text-fort-gold">Africa/Lagos (WAT, UTC+1)</span>
                </div>
              </div>

              {/* Quick Presets */}
              <div className="mb-4">
                <span className="text-xs font-display font-semibold text-fort-mint block mb-2">Quick Date Ranges:</span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => applyPreset('this_week')}
                    className="py-1.5 px-2.5 bg-fort-green-deep border border-fort-green-border hover:border-fort-gold/40 rounded-lg text-xs font-medium text-fort-cream text-center transition"
                  >
                    This Week
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('last_week')}
                    className="py-1.5 px-2.5 bg-fort-green-deep border border-fort-green-border hover:border-fort-gold/40 rounded-lg text-xs font-medium text-fort-cream text-center transition"
                  >
                    Last Week
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('this_month')}
                    className="py-1.5 px-2.5 bg-fort-green-deep border border-fort-green-border hover:border-fort-gold/40 rounded-lg text-xs font-medium text-fort-cream text-center transition"
                  >
                    This Month
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('last_month')}
                    className="py-1.5 px-2.5 bg-fort-green-deep border border-fort-green-border hover:border-fort-gold/40 rounded-lg text-xs font-medium text-fort-cream text-center transition"
                  >
                    Last Month
                  </button>
                </div>
              </div>

              {/* Explicit Date Inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
                <div>
                  <label htmlFor="payroll-start-date" className="text-xs font-display font-semibold text-fort-mint block mb-1">
                    Start Date (YYYY-MM-DD)
                  </label>
                  <input
                    id="payroll-start-date"
                    type="date"
                    value={payrollStartDate}
                    onChange={(e) => setPayrollStartDate(e.target.value)}
                    className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl px-3 py-2 text-sm text-fort-cream focus:outline-none focus:border-fort-gold"
                  />
                </div>
                <div>
                  <label htmlFor="payroll-end-date" className="text-xs font-display font-semibold text-fort-mint block mb-1">
                    End Date (YYYY-MM-DD)
                  </label>
                  <input
                    id="payroll-end-date"
                    type="date"
                    value={payrollEndDate}
                    onChange={(e) => setPayrollEndDate(e.target.value)}
                    className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl px-3 py-2 text-sm text-fort-cream focus:outline-none focus:border-fort-gold"
                  />
                </div>
              </div>

              {/* Format & Details Selection */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                <div>
                  <label className="text-xs font-display font-semibold text-fort-mint block mb-1.5">Export Format</label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setPayrollFormat('xlsx')}
                      className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border text-xs font-semibold transition ${
                        payrollFormat === 'xlsx'
                          ? 'bg-emerald-600 text-white border-emerald-400 shadow-sm'
                          : 'bg-fort-green-deep text-fort-mint/70 border-fort-green-border hover:text-white'
                      }`}
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>Excel (XLSX)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPayrollFormat('csv')}
                      className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border text-xs font-semibold transition ${
                        payrollFormat === 'csv'
                          ? 'bg-emerald-600 text-white border-emerald-400 shadow-sm'
                          : 'bg-fort-green-deep text-fort-mint/70 border-fort-green-border hover:text-white'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>CSV Text</span>
                    </button>
                  </div>
                </div>

                {payrollFormat === 'csv' && (
                  <div>
                    <label className="text-xs font-display font-semibold text-fort-mint block mb-1.5">CSV Content</label>
                    <select
                      value={payrollCsvType}
                      onChange={(e) => setPayrollCsvType(e.target.value as any)}
                      className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl px-3 py-2 text-xs text-fort-cream focus:outline-none focus:border-fort-gold"
                    >
                      <option value="both">Both Summary & Details</option>
                      <option value="summary">Summary Block Only</option>
                      <option value="details">Per-Staff Details Only</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Data Specifications Review */}
              <div className="bg-fort-green-deep/60 border border-fort-green-border rounded-xl p-3.5 text-xs text-fort-mint/80 space-y-1.5 mb-5">
                <span className="font-semibold text-fort-cream block">Included in this export:</span>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                  <li>Full attendance summary (present, late, absent, on-leave, actual worked hours)</li>
                  <li>Overtime calculations (when enabled) and audit trail of automated closures</li>
                  <li>Tamper-evident integrity-chain verification status per staff member</li>
                  <li>Strictly zero passwords, biometrics, bank data, or compensation figures</li>
                </ul>
              </div>
            </div>

            <div>
              {payrollExportMsg && (
                <div
                  className={`p-3 rounded-xl text-xs mb-4 flex items-center gap-2 ${
                    payrollExportMsg.type === 'success'
                      ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300'
                      : 'bg-red-500/20 border border-red-500/40 text-red-300'
                  }`}
                >
                  {payrollExportMsg.type === 'success' ? (
                    <CheckCircle className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{payrollExportMsg.text}</span>
                </div>
              )}

              <button
                id="download-payroll-export-btn"
                type="button"
                onClick={handleDownloadPayroll}
                disabled={exportingPayroll}
                className="w-full flex items-center justify-center gap-2 py-3 px-5 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 font-display font-bold text-sm rounded-xl shadow-lg transition disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span>{exportingPayroll ? 'Compiling Payroll Workbook...' : 'Download Payroll-Ready Export'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 2: DATA SUBJECT ACCESS REQUEST (SAR) */}
      {/* ========================================================= */}
      {activeTab === 'sar' && (
        <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-xl max-w-3xl mx-auto">
          <div className="flex items-center gap-3 pb-4 border-b border-fort-green-border mb-6">
            <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/30 flex items-center justify-center text-purple-400">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-display font-bold text-fort-cream">Data Subject Access Request (DSAR)</h2>
              <p className="text-xs text-fort-mint/70">
                Generate an official server-held personal data export for a specific church staff member.
              </p>
            </div>
          </div>

          <form onSubmit={handleDownloadSar} className="space-y-5">
            {/* Staff Selector */}
            <div>
              <label htmlFor="sar-staff-select" className="text-xs font-display font-semibold text-fort-mint block mb-1">
                Select Staff Member <span className="text-red-400">*</span>
              </label>
              <select
                id="sar-staff-select"
                value={selectedStaffId}
                onChange={(e) => setSelectedStaffId(e.target.value)}
                className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl px-3.5 py-2.5 text-sm text-fort-cream focus:outline-none focus:border-fort-gold"
                required
              >
                {staffList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.email}) — {s.role.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>

            {/* Purpose or Tracking Reference */}
            <div>
              <label htmlFor="sar-purpose-input" className="text-xs font-display font-semibold text-fort-mint block mb-1">
                Data-Access Request Purpose or Reference <span className="text-red-400">*</span>
              </label>
              <input
                id="sar-purpose-input"
                type="text"
                placeholder="e.g. SAR-2026-004 — Employee Request via HR"
                value={sarPurpose}
                onChange={(e) => setSarPurpose(e.target.value)}
                className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl px-3.5 py-2.5 text-sm text-fort-cream placeholder-fort-mint/40 focus:outline-none focus:border-fort-gold"
                required
              />
              <span className="text-[11px] text-fort-mint/60 block mt-1">
                Recorded immutably in the export audit log for legal compliance.
              </span>
            </div>

            {/* Optional Date Range Filter */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="sar-start-date" className="text-xs font-display font-semibold text-fort-mint block mb-1">
                  Filter Start Date (Optional)
                </label>
                <input
                  id="sar-start-date"
                  type="date"
                  value={sarStartDate}
                  onChange={(e) => setSarStartDate(e.target.value)}
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl px-3 py-2 text-sm text-fort-cream focus:outline-none focus:border-fort-gold"
                />
              </div>
              <div>
                <label htmlFor="sar-end-date" className="text-xs font-display font-semibold text-fort-mint block mb-1">
                  Filter End Date (Optional)
                </label>
                <input
                  id="sar-end-date"
                  type="date"
                  value={sarEndDate}
                  onChange={(e) => setSarEndDate(e.target.value)}
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl px-3 py-2 text-sm text-fort-cream focus:outline-none focus:border-fort-gold"
                />
              </div>
            </div>

            {/* Export Format */}
            <div>
              <label className="text-xs font-display font-semibold text-fort-mint block mb-1.5">Output Format</label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setSarFormat('json')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-semibold transition ${
                    sarFormat === 'json'
                      ? 'bg-purple-600 text-white border-purple-400 shadow-md'
                      : 'bg-fort-green-deep text-fort-mint/70 border-fort-green-border hover:text-white'
                  }`}
                >
                  <FileText className="w-4 h-4" />
                  <span>Structured JSON (GDPR / NDPR Standard)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSarFormat('xlsx')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-semibold transition ${
                    sarFormat === 'xlsx'
                      ? 'bg-purple-600 text-white border-purple-400 shadow-md'
                      : 'bg-fort-green-deep text-fort-mint/70 border-fort-green-border hover:text-white'
                  }`}
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Excel Workbook (5 Multi-Tabs)</span>
                </button>
              </div>
            </div>

            {/* Biometric Shield / Compliance Notice */}
            <div className="bg-emerald-950/40 border border-emerald-500/30 rounded-xl p-4 text-xs text-emerald-200/90 space-y-1">
              <div className="flex items-center gap-2 text-emerald-300 font-semibold">
                <CheckCircle className="w-4 h-4" />
                <span>Mandatory Data Protection Declarations</span>
              </div>
              <p className="text-[11px] leading-relaxed">
                • <strong>“No face template is held by the server.”</strong> All biometric verification operates strictly on client devices.
              </p>
              <p className="text-[11px] leading-relaxed">
                • Passwords, password hashes, session cookies, database credentials, and cross-organisation records are strictly excluded from the payload.
              </p>
              <p className="text-[11px] leading-relaxed">
                • Safe direct download response with SHA-256 fingerprint; no public URLs or automatic emails are generated.
              </p>
            </div>

            {sarMsg && (
              <div
                className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
                  sarMsg.type === 'success'
                    ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300'
                    : 'bg-red-500/20 border border-red-500/40 text-red-300'
                }`}
              >
                {sarMsg.type === 'success' ? (
                  <CheckCircle className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{sarMsg.text}</span>
              </div>
            )}

            <button
              id="generate-sar-btn"
              type="submit"
              disabled={exportingSar}
              className="w-full flex items-center justify-center gap-2 py-3 px-5 bg-gradient-to-r from-purple-500 to-indigo-600 hover:from-purple-400 hover:to-indigo-500 text-white font-display font-bold text-sm rounded-xl shadow-lg transition disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>{exportingSar ? 'Packaging Subject-Access Report...' : 'Generate & Download Subject Access Data'}</span>
            </button>
          </form>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 3: EXPORT AUDIT LOG */}
      {/* ========================================================= */}
      {activeTab === 'audit' && (
        <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-xl">
          <div className="flex items-center justify-between pb-4 border-b border-fort-green-border mb-4">
            <div className="flex items-center gap-2.5">
              <History className="w-5 h-5 text-fort-gold" />
              <div>
                <h2 className="text-base font-display font-bold text-fort-cream">Export Audit Trail</h2>
                <p className="text-xs text-fort-mint/70">
                  Immutable log of all generated payroll and subject-access reports
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={fetchAuditLogs}
              disabled={loadingAudit}
              className="flex items-center gap-1.5 py-1.5 px-3 bg-fort-green-deep border border-fort-green-border hover:border-fort-gold/40 rounded-lg text-xs font-semibold text-fort-cream transition disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingAudit ? 'animate-spin' : ''}`} />
              <span>Refresh Log</span>
            </button>
          </div>

          {auditLogs.length === 0 ? (
            <div className="text-center py-12 text-fort-mint/60 text-xs">
              No export records logged yet for this organisation.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-fort-green-border/60 text-fort-mint font-semibold">
                    <th className="py-2.5 px-3">Date (WAT)</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Format</th>
                    <th className="py-2.5 px-3">Target Subject</th>
                    <th className="py-2.5 px-3">Purpose / Reference</th>
                    <th className="py-2.5 px-3">Exported By</th>
                    <th className="py-2.5 px-3 text-right">Records</th>
                    <th className="py-2.5 px-3">SHA-256 Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-fort-green-border/30">
                  {auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-fort-green-deep/40 transition">
                      <td className="py-3 px-3 whitespace-nowrap text-fort-cream font-mono">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            log.export_type === 'payroll'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
                          }`}
                        >
                          {log.export_type === 'payroll' ? 'PAYROLL' : 'SUBJECT-ACCESS'}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono uppercase text-fort-gold">{log.format}</td>
                      <td className="py-3 px-3 text-fort-cream">
                        {log.target_user_name
                          ? `${log.target_user_name} (${log.target_user_email})`
                          : 'All Organisation Staff'}
                      </td>
                      <td className="py-3 px-3 text-fort-mint/80 max-w-xs truncate">
                        {log.purpose_or_reference || 'Payroll Export'}
                      </td>
                      <td className="py-3 px-3 text-fort-mint/80">
                        {log.exported_by_name || log.exported_by}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-fort-cream">{log.record_count}</td>
                      <td className="py-3 px-3 font-mono text-[10px] text-fort-mint/60" title={log.file_hash}>
                        {log.file_hash ? `${log.file_hash.slice(0, 10)}...` : '--'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
