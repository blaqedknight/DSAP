import React, { useState, useEffect, useCallback } from 'react';
import { User, LeaveType, LeaveBalance, LeaveRequest } from '../types';
import {
  Calendar,
  CalendarDays,
  CheckCircle2,
  Clock,
  XCircle,
  AlertCircle,
  Loader2,
  PlusCircle,
  X,
  FileText,
  AlertTriangle,
} from 'lucide-react';
import { calculateWorkingDaysInDateRange } from '../utils/time';

interface StaffLeaveProps {
  user: User;
}

export const StaffLeave: React.FC<StaffLeaveProps> = ({ user }) => {
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filter tabs: 'all' | 'pending' | 'approved' | 'rejected' | 'cancelled'
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected' | 'cancelled'>('all');

  // Request Leave Modal state
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [selectedTypeId, setSelectedTypeId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Cancellation state
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const fetchLeaveData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [balRes, reqRes] = await Promise.all([
        fetch('/api/staff/leave/balances', { credentials: 'include' }),
        fetch('/api/staff/leave/requests', { credentials: 'include' }),
      ]);

      if (!balRes.ok) {
        throw new Error('Failed to load leave balances');
      }
      if (!reqRes.ok) {
        throw new Error('Failed to load leave requests');
      }

      const balData = await balRes.json();
      const reqData = await reqRes.json();

      setBalances(balData.balances || []);
      setRequests(reqData.requests || []);
    } catch (err: any) {
      setError(err.message || 'Error fetching leave information');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLeaveData();
  }, [fetchLeaveData]);

  // Working days array for current staff
  const workingDays = Array.isArray(user.working_days) ? user.working_days : [];

  // Live calculation of scheduled days in selected range
  let liveScheduledDays = 0;
  let liveCalculationNote = '';
  if (startDate && endDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate) && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    if (startDate > endDate) {
      liveCalculationNote = 'Start date cannot be after end date';
    } else {
      const calc = calculateWorkingDaysInDateRange(startDate, endDate, workingDays);
      liveScheduledDays = calc.quantity;
      if (calc.quantity === 0) {
        liveCalculationNote = 'No scheduled working days in selected range';
      } else {
        liveCalculationNote = `${calc.quantity} scheduled working day${calc.quantity > 1 ? 's' : ''}`;
      }
    }
  }

  // Selected leave type balance
  const selectedBalance = balances.find((b) => b.leave_type_id === selectedTypeId);

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    if (!selectedTypeId) {
      setModalError('Please select a leave type.');
      return;
    }
    if (!startDate || !endDate) {
      setModalError('Please specify both start date and end date.');
      return;
    }
    if (startDate > endDate) {
      setModalError('Start date cannot be after end date.');
      return;
    }
    if (liveScheduledDays <= 0) {
      setModalError('Selected range does not contain any of your scheduled working days.');
      return;
    }
    if (selectedBalance && liveScheduledDays > selectedBalance.remaining_amount) {
      setModalError(
        `Insufficient leave balance. You requested ${liveScheduledDays} day(s), but only ${selectedBalance.remaining_amount} day(s) remain.`
      );
      return;
    }

    try {
      setSubmitting(true);
      const res = await fetch('/api/staff/leave/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          leave_type_id: selectedTypeId,
          start_date: startDate,
          end_date: endDate,
          reason: reason.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit leave request');
      }

      setSuccessMsg('Leave request submitted successfully. It is now awaiting admin review.');
      setTimeout(() => setSuccessMsg(null), 6000);
      setShowRequestModal(false);
      setSelectedTypeId('');
      setStartDate('');
      setEndDate('');
      setReason('');
      await fetchLeaveData();
    } catch (err: any) {
      setModalError(err.message || 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelPending = async (requestId: string) => {
    try {
      setCancellingId(requestId);
      setConfirmCancelId(null);
      const res = await fetch(`/api/staff/leave/requests/${requestId}/cancel`, {
        method: 'POST',
        credentials: 'include',
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to cancel request');
      }

      setSuccessMsg('Leave request cancelled successfully.');
      setTimeout(() => setSuccessMsg(null), 5000);
      await fetchLeaveData();
    } catch (err: any) {
      setError(err.message || 'Failed to cancel request');
    } finally {
      setCancellingId(null);
    }
  };

  const filteredRequests = requests.filter((r) => {
    if (statusFilter === 'all') return true;
    return r.status === statusFilter;
  });

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-5 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-fort-gold">
            <CalendarDays className="w-5 h-5" />
            <h2 className="text-lg font-heading font-bold text-white">Staff Leave Management</h2>
          </div>
          <p className="text-xs text-fort-mint/70 mt-1">
            View annual balances, submit full-day leave requests, and track approval status.
          </p>
        </div>

        <button
          id="btn-request-leave"
          type="button"
          onClick={() => {
            setModalError(null);
            setShowRequestModal(true);
          }}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-fort-gold text-slate-950 font-display font-bold text-xs hover:bg-fort-gold/90 transition shadow-md cursor-pointer"
        >
          <PlusCircle className="w-4 h-4" />
          <span>Request Leave</span>
        </button>
      </div>

      {/* Notifications */}
      {successMsg && (
        <div
          id="staff-leave-success-alert"
          className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-emerald-400 text-xs flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {error && (
        <div
          id="staff-leave-error-alert"
          className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-400 text-xs flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Leave Balances Grid */}
      <div>
        <h3 className="text-xs uppercase font-display font-semibold text-fort-mint tracking-wider mb-3">
          Annual Leave Balances ({new Date().getFullYear()})
        </h3>

        {loading ? (
          <div className="p-8 text-center bg-fort-green-card border border-fort-green-border rounded-xl">
            <Loader2 className="w-6 h-6 animate-spin text-fort-gold mx-auto mb-2" />
            <span className="text-xs text-fort-mint/60">Loading leave balances...</span>
          </div>
        ) : balances.length === 0 ? (
          <div className="p-6 bg-fort-green-card border border-fort-green-border rounded-xl text-center text-xs text-fort-mint/70">
            No active leave types configured for your organisation.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {balances.map((b) => (
              <div
                key={b.leave_type_id}
                className="bg-fort-green-card border border-fort-green-border hover:border-fort-gold/40 rounded-xl p-4 shadow-sm transition"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="font-heading font-bold text-sm text-white">{b.leave_type_name}</h4>
                    {b.description && (
                      <p className="text-[11px] text-fort-mint/60 mt-0.5 line-clamp-1">{b.description}</p>
                    )}
                  </div>
                  <span className="text-[10px] font-display uppercase tracking-wider px-2 py-0.5 rounded-full bg-fort-green text-fort-gold border border-fort-gold/30">
                    Full Day
                  </span>
                </div>

                <div className="mt-4 pt-3 border-t border-fort-green-border/60 grid grid-cols-3 gap-2 text-center">
                  <div>
                    <span className="text-[10px] uppercase font-display text-fort-mint/60 block">Allowed</span>
                    <span className="text-base font-heading font-bold text-white mt-0.5 block">{b.allowance}d</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-display text-fort-mint/60 block">Used</span>
                    <span className="text-base font-heading font-bold text-amber-400 mt-0.5 block">{b.used_amount}d</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-display text-fort-mint/60 block">Remaining</span>
                    <span className="text-base font-heading font-bold text-emerald-400 mt-0.5 block">
                      {b.remaining_amount}d
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Leave Requests Section */}
      <div className="bg-fort-green-card border border-fort-green-border rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 border-b border-fort-green-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-sm font-heading font-bold text-white flex items-center gap-2">
            <Clock className="w-4 h-4 text-fort-gold" />
            <span>My Leave Requests</span>
          </h3>

          {/* Status Filter Tabs */}
          <div className="flex items-center gap-1 bg-fort-green-deep p-1 rounded-xl border border-fort-green-border overflow-x-auto">
            {(['all', 'pending', 'approved', 'rejected', 'cancelled'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-display font-semibold transition uppercase tracking-wider whitespace-nowrap cursor-pointer ${
                  statusFilter === st
                    ? 'bg-fort-green text-fort-gold shadow-sm'
                    : 'text-fort-mint/60 hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {/* Requests List */}
        <div className="p-4">
          {loading ? (
            <div className="p-8 text-center text-xs text-fort-mint/60 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-fort-gold" />
              <span>Loading requests...</span>
            </div>
          ) : filteredRequests.length === 0 ? (
            <div className="p-8 text-center text-xs text-fort-mint/60 font-body">
              No {statusFilter !== 'all' ? statusFilter : ''} leave requests found.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredRequests.map((req) => (
                <div
                  key={req.id}
                  className="bg-fort-green-deep border border-fort-green-border/80 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 flex-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="font-heading font-bold text-white text-sm">
                        {req.leave_type_name || 'Leave'}
                      </span>

                      {/* Status Badge */}
                      {req.status === 'pending' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-display font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/30">
                          <Clock className="w-3 h-3" />
                          Pending Review
                        </span>
                      )}
                      {req.status === 'approved' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-display font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                          <CheckCircle2 className="w-3 h-3" />
                          Approved
                        </span>
                      )}
                      {req.status === 'rejected' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-display font-semibold bg-rose-500/15 text-rose-400 border border-rose-500/30">
                          <XCircle className="w-3 h-3" />
                          Rejected
                        </span>
                      )}
                      {req.status === 'cancelled' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-display font-semibold bg-slate-500/15 text-slate-400 border border-slate-500/30">
                          <X className="w-3 h-3" />
                          Cancelled
                        </span>
                      )}

                      <span className="text-xs font-mono text-fort-gold font-medium">
                        {req.quantity} scheduled working day{req.quantity > 1 ? 's' : ''}
                      </span>
                    </div>

                    <div className="text-xs text-fort-mint/80 font-mono">
                      <span>{req.start_date}</span>
                      <span className="text-fort-mint/40 mx-2">→</span>
                      <span>{req.end_date}</span>
                    </div>

                    {req.reason && (
                      <p className="text-xs text-fort-cream/80 bg-fort-green-card/40 p-2 rounded-lg border border-fort-green-border/40 mt-1">
                        <span className="text-fort-mint/60 font-semibold mr-1">Reason:</span>
                        {req.reason}
                      </p>
                    )}

                    {/* Reviewer Note */}
                    {(req.reviewed_by_name || req.review_note) && (
                      <div className="text-xs text-fort-mint/90 bg-fort-green-card/60 p-2.5 rounded-lg border border-fort-green-border mt-2 space-y-0.5">
                        <div className="text-[11px] text-fort-mint/60 font-display">
                          Reviewed by {req.reviewed_by_name || 'Admin'}
                          {req.reviewed_at ? ` on ${req.reviewed_at.slice(0, 10)}` : ''}:
                        </div>
                        {req.review_note && (
                          <div className="text-white font-medium italic">"{req.review_note}"</div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  {req.status === 'pending' && (
                    <div className="flex items-center shrink-0">
                      {confirmCancelId === req.id ? (
                        <div className="flex items-center gap-1.5 bg-rose-950/80 border border-rose-700/80 rounded-lg p-1.5">
                          <span className="text-[11px] text-rose-200">Confirm cancel?</span>
                          <button
                            type="button"
                            onClick={() => handleCancelPending(req.id)}
                            disabled={cancellingId === req.id}
                            className="px-2 py-0.5 rounded bg-rose-700 hover:bg-rose-600 text-white font-display text-[11px] font-bold"
                          >
                            {cancellingId === req.id ? 'Cancelling...' : 'Yes'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmCancelId(null)}
                            className="px-1.5 py-0.5 rounded text-fort-mint/70 hover:text-white text-[11px]"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmCancelId(req.id)}
                          className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-xs font-display font-semibold transition cursor-pointer"
                        >
                          Cancel Request
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Submit Leave Request Modal */}
      {showRequestModal && (
        <div
          id="modal-request-leave"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-fort-green-card border border-fort-green-border rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-fort-green-border pb-3">
              <div className="flex items-center gap-2 text-fort-gold">
                <Calendar className="w-5 h-5" />
                <h3 className="text-base font-heading font-bold text-white">Submit Full-Day Leave Request</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRequestModal(false)}
                className="text-fort-mint/60 hover:text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {modalError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-400 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleSubmitRequest} className="space-y-4">
              {/* Leave Type Select */}
              <div>
                <label className="block text-xs font-display font-semibold text-fort-mint uppercase tracking-wider mb-1">
                  Leave Type *
                </label>
                <select
                  id="select-leave-type"
                  value={selectedTypeId}
                  onChange={(e) => setSelectedTypeId(e.target.value)}
                  required
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-fort-gold transition"
                >
                  <option value="">Select leave type...</option>
                  {balances.map((b) => (
                    <option key={b.leave_type_id} value={b.leave_type_id}>
                      {b.leave_type_name} ({b.remaining_amount} days remaining)
                    </option>
                  ))}
                </select>
                {selectedBalance && (
                  <p className="text-[11px] text-fort-mint/70 mt-1 font-mono">
                    Current balance: {selectedBalance.remaining_amount} remaining of {selectedBalance.allowance} days
                  </p>
                )}
              </div>

              {/* Date Pickers */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-display font-semibold text-fort-mint uppercase tracking-wider mb-1">
                    Start Date *
                  </label>
                  <input
                    id="input-leave-start-date"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    required
                    className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-fort-gold transition"
                  />
                </div>

                <div>
                  <label className="block text-xs font-display font-semibold text-fort-mint uppercase tracking-wider mb-1">
                    End Date *
                  </label>
                  <input
                    id="input-leave-end-date"
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    required
                    className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-fort-gold transition"
                  />
                </div>
              </div>

              {/* Working days schedule calculation display */}
              {liveCalculationNote && (
                <div className="p-3 bg-fort-green-deep/80 border border-fort-green-border rounded-xl text-xs flex items-center justify-between">
                  <span className="text-fort-mint/70 font-display">Scheduled days in range:</span>
                  <span
                    className={`font-heading font-bold ${
                      liveScheduledDays > 0 ? 'text-fort-gold' : 'text-rose-400'
                    }`}
                  >
                    {liveCalculationNote}
                  </span>
                </div>
              )}

              {/* Optional Reason */}
              <div>
                <label className="block text-xs font-display font-semibold text-fort-mint uppercase tracking-wider mb-1">
                  Reason (Optional)
                </label>
                <textarea
                  id="textarea-leave-reason"
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Enter optional details or notes for administration..."
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl p-3 text-xs text-white placeholder-fort-mint/40 focus:outline-none focus:border-fort-gold transition resize-none"
                />
              </div>

              {/* Policy note */}
              <div className="text-[11px] text-fort-mint/60 bg-fort-green-deep p-2.5 rounded-lg border border-fort-green-border/50">
                Notice: r2.1 supports full-day leave only. Scheduled working days covered by approved leave block clock-in and appear as ON LEAVE on attendance reports.
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowRequestModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-display font-semibold text-fort-mint/70 hover:text-white transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  id="btn-submit-leave-request"
                  type="submit"
                  disabled={submitting || liveScheduledDays <= 0}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-fort-gold text-slate-950 font-display font-bold text-xs hover:bg-fort-gold/90 transition shadow-md cursor-pointer disabled:opacity-50"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Submit Request</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
