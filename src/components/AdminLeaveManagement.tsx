import React, { useState, useEffect, useCallback } from 'react';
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
  Filter,
  Users,
  Settings,
  Edit2,
  Check,
  Ban,
  ShieldCheck,
  ChevronDown,
} from 'lucide-react';
import { LeaveType, LeaveBalance, LeaveRequest, User } from '../types';
import { calculateWorkingDaysInDateRange } from '../utils/time';

interface AdminLeaveManagementProps {
  token: string | null;
}

export const AdminLeaveManagement: React.FC<AdminLeaveManagementProps> = ({ token }) => {
  // Navigation sub-tabs
  const [subTab, setSubTab] = useState<'requests' | 'balances' | 'types'>('requests');

  // Core Data
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [staffUsers, setStaffUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Request Filters
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterUser, setFilterUser] = useState<string>('all');
  const [filterType, setFilterType] = useState<string>('all');
  const [filterStartDate, setFilterStartDate] = useState<string>('');
  const [filterEndDate, setFilterEndDate] = useState<string>('');

  // Calendar year for balances
  const [calendarYear, setCalendarYear] = useState<number>(new Date().getFullYear());

  // Action Modals State
  // 1. Review note modal for Rejection or Cancellation
  const [reviewAction, setReviewAction] = useState<{
    type: 'reject' | 'cancel';
    requestId: string;
    staffName: string;
    leaveType: string;
  } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [isProcessingAction, setIsProcessingAction] = useState(false);

  // 2. Create Request on Behalf of Staff Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createUserId, setCreateUserId] = useState('');
  const [createTypeId, setCreateTypeId] = useState('');
  const [createStartDate, setCreateStartDate] = useState('');
  const [createEndDate, setCreateEndDate] = useState('');
  const [createReason, setCreateReason] = useState('');
  const [createStatus, setCreateStatus] = useState<'pending' | 'approved'>('approved');
  const [createModalError, setCreateModalError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // 3. Adjust Entitlement Modal
  const [adjustTarget, setAdjustTarget] = useState<LeaveBalance | null>(null);
  const [adjustAllowance, setAdjustAllowance] = useState<number>(0);
  const [isAdjusting, setIsAdjusting] = useState(false);

  // 4. Leave Type Modal (Add / Edit)
  const [editingType, setEditingType] = useState<LeaveType | null>(null);
  const [showTypeModal, setShowTypeModal] = useState(false);
  const [typeName, setTypeName] = useState('');
  const [typeDescription, setTypeDescription] = useState('');
  const [typeAllowance, setTypeAllowance] = useState<number>(20);
  const [typeActive, setTypeActive] = useState<boolean>(true);
  const [typeModalError, setTypeModalError] = useState<string | null>(null);
  const [isSavingType, setIsSavingType] = useState(false);

  const authHeaders = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  // Fetch all initial data
  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [typesRes, usersRes] = await Promise.all([
        fetch('/api/admin/leave/types', { headers: authHeaders, credentials: 'include' }),
        fetch('/api/admin/users', { headers: authHeaders, credentials: 'include' }),
      ]);

      if (!typesRes.ok || !usersRes.ok) {
        throw new Error('Failed to load initial leave administration data');
      }

      const typesData = await typesRes.json();
      const usersData = await usersRes.json();

      setLeaveTypes(typesData.leave_types || []);
      setStaffUsers(usersData.users || []);
    } catch (err: any) {
      setError(err.message || 'Error fetching leave data');
    } finally {
      setLoading(false);
    }
  }, [token]);

  // Fetch requests when filters change
  const fetchRequests = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (filterStatus && filterStatus !== 'all') params.append('status', filterStatus);
      if (filterUser && filterUser !== 'all') params.append('user_id', filterUser);
      if (filterType && filterType !== 'all') params.append('leave_type_id', filterType);
      if (filterStartDate) params.append('start_date', filterStartDate);
      if (filterEndDate) params.append('end_date', filterEndDate);

      const url = `/api/admin/leave/requests${params.toString() ? `?${params.toString()}` : ''}`;
      const res = await fetch(url, { headers: authHeaders, credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setRequests(data.requests || []);
      }
    } catch {
      // Benign network error
    }
  }, [filterStatus, filterUser, filterType, filterStartDate, filterEndDate, token]);

  // Fetch balances for calendarYear
  const fetchBalances = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/leave/balances?calendar_year=${calendarYear}`, {
        headers: authHeaders,
        credentials: 'include',
      });
      if (res.ok) {
        const data = await res.json();
        setBalances(data.balances || []);
      }
    } catch {
      // Benign network error
    }
  }, [calendarYear, token]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (subTab === 'requests') {
      fetchRequests();
    } else if (subTab === 'balances') {
      fetchBalances();
    }
  }, [subTab, fetchRequests, fetchBalances]);

  // Working days of selected user in Create Modal
  const selectedCreateUser = staffUsers.find((u) => u.id === createUserId);
  const selectedUserWorkingDays = Array.isArray(selectedCreateUser?.working_days)
    ? selectedCreateUser.working_days
    : ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

  let createLiveScheduledDays = 0;
  let createLiveNote = '';
  if (
    createStartDate &&
    createEndDate &&
    /^\d{4}-\d{2}-\d{2}$/.test(createStartDate) &&
    /^\d{4}-\d{2}-\d{2}$/.test(createEndDate)
  ) {
    if (createStartDate > createEndDate) {
      createLiveNote = 'Start date cannot be after end date';
    } else {
      const calc = calculateWorkingDaysInDateRange(createStartDate, createEndDate, selectedUserWorkingDays);
      createLiveScheduledDays = calc.quantity;
      if (calc.quantity === 0) {
        createLiveNote = 'No scheduled working days in selected date range';
      } else {
        createLiveNote = `${calc.quantity} scheduled working day${calc.quantity > 1 ? 's' : ''}`;
      }
    }
  }

  // Handle Approve Request
  const handleApprove = async (requestId: string) => {
    try {
      setIsProcessingAction(true);
      const res = await fetch(`/api/admin/leave/requests/${requestId}/approve`, {
        method: 'POST',
        headers: authHeaders,
        credentials: 'include',
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to approve request');
      }

      setFeedback({ type: 'success', message: 'Leave request approved successfully.' });
      setTimeout(() => setFeedback(null), 5000);
      await fetchRequests();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Approval failed' });
      setTimeout(() => setFeedback(null), 6000);
    } finally {
      setIsProcessingAction(false);
    }
  };

  // Submit Review Note (Reject or Cancel)
  const handleSubmitReviewNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewAction) return;

    if (!reviewNote.trim()) {
      alert('Review note is required.');
      return;
    }

    try {
      setIsProcessingAction(true);
      const endpoint =
        reviewAction.type === 'reject'
          ? `/api/admin/leave/requests/${reviewAction.requestId}/reject`
          : `/api/admin/leave/requests/${reviewAction.requestId}/cancel`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: authHeaders,
        credentials: 'include',
        body: JSON.stringify({ review_note: reviewNote.trim() }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Failed to ${reviewAction.type} request`);
      }

      setFeedback({
        type: 'success',
        message: `Leave request ${reviewAction.type === 'reject' ? 'rejected' : 'cancelled'} successfully.`,
      });
      setTimeout(() => setFeedback(null), 5000);
      setReviewAction(null);
      setReviewNote('');
      await fetchRequests();
    } catch (err: any) {
      alert(err.message || 'Action failed');
    } finally {
      setIsProcessingAction(false);
    }
  };

  // Submit Create Request on Behalf of Staff
  const handleCreateOnBehalf = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateModalError(null);

    if (!createUserId) {
      setCreateModalError('Please select a staff member.');
      return;
    }
    if (!createTypeId) {
      setCreateModalError('Please select a leave type.');
      return;
    }
    if (!createStartDate || !createEndDate) {
      setCreateModalError('Please specify start and end dates.');
      return;
    }
    if (createStartDate > createEndDate) {
      setCreateModalError('Start date cannot be after end date.');
      return;
    }
    if (createLiveScheduledDays <= 0) {
      setCreateModalError('Selected range has 0 scheduled working days for this staff member.');
      return;
    }

    try {
      setIsCreating(true);
      const res = await fetch('/api/admin/leave/requests', {
        method: 'POST',
        headers: authHeaders,
        credentials: 'include',
        body: JSON.stringify({
          user_id: createUserId,
          leave_type_id: createTypeId,
          start_date: createStartDate,
          end_date: createEndDate,
          reason: createReason.trim() || undefined,
          status: createStatus,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create leave request');
      }

      setFeedback({
        type: 'success',
        message: `Leave request created on behalf of staff (${data.request?.status || createStatus}).`,
      });
      setTimeout(() => setFeedback(null), 5000);
      setShowCreateModal(false);
      setCreateUserId('');
      setCreateTypeId('');
      setCreateStartDate('');
      setCreateEndDate('');
      setCreateReason('');
      await fetchRequests();
    } catch (err: any) {
      setCreateModalError(err.message || 'Creation failed');
    } finally {
      setIsCreating(false);
    }
  };

  // Handle Adjust Staff Entitlement
  const handleSaveEntitlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;

    try {
      setIsAdjusting(true);
      const res = await fetch('/api/admin/leave/balances/adjust', {
        method: 'POST',
        headers: authHeaders,
        credentials: 'include',
        body: JSON.stringify({
          user_id: adjustTarget.user_id,
          leave_type_id: adjustTarget.leave_type_id,
          calendar_year: adjustTarget.calendar_year,
          allowance: Number(adjustAllowance),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to adjust balance');
      }

      setFeedback({ type: 'success', message: 'Staff leave allowance updated successfully.' });
      setTimeout(() => setFeedback(null), 5000);
      setAdjustTarget(null);
      await fetchBalances();
    } catch (err: any) {
      alert(err.message || 'Failed to adjust allowance');
    } finally {
      setIsAdjusting(false);
    }
  };

  // Open Leave Type Modal for Add or Edit
  const handleOpenTypeModal = (lt?: LeaveType) => {
    if (lt) {
      setEditingType(lt);
      setTypeName(lt.name);
      setTypeDescription(lt.description || '');
      setTypeAllowance(lt.default_annual_allowance);
      setTypeActive(Boolean(lt.active));
    } else {
      setEditingType(null);
      setTypeName('');
      setTypeDescription('');
      setTypeAllowance(20);
      setTypeActive(true);
    }
    setTypeModalError(null);
    setShowTypeModal(true);
  };

  // Save Leave Type
  const handleSaveLeaveType = async (e: React.FormEvent) => {
    e.preventDefault();
    setTypeModalError(null);

    if (!typeName.trim()) {
      setTypeModalError('Leave type name is required.');
      return;
    }
    if (typeAllowance < 0) {
      setTypeModalError('Allowance cannot be negative.');
      return;
    }

    try {
      setIsSavingType(true);
      const endpoint = editingType
        ? `/api/admin/leave/types/${editingType.id}`
        : '/api/admin/leave/types';
      const method = editingType ? 'PUT' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: authHeaders,
        credentials: 'include',
        body: JSON.stringify({
          name: typeName.trim(),
          description: typeDescription.trim() || undefined,
          default_annual_allowance: Number(typeAllowance),
          active: typeActive ? 1 : 0,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save leave type');
      }

      setFeedback({
        type: 'success',
        message: `Leave type "${typeName}" ${editingType ? 'updated' : 'created'} successfully.`,
      });
      setTimeout(() => setFeedback(null), 5000);
      setShowTypeModal(false);
      await fetchData();
    } catch (err: any) {
      setTypeModalError(err.message || 'Operation failed');
    } finally {
      setIsSavingType(false);
    }
  };

  // Quick toggle active status for a leave type
  const handleToggleTypeActive = async (lt: LeaveType) => {
    try {
      const newActive = lt.active ? 0 : 1;
      const res = await fetch(`/api/admin/leave/types/${lt.id}`, {
        method: 'PUT',
        headers: authHeaders,
        credentials: 'include',
        body: JSON.stringify({
          active: newActive,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to update leave type status');
      }

      setFeedback({
        type: 'success',
        message: `Leave type "${lt.name}" is now ${newActive ? 'Active' : 'Inactive'}.`,
      });
      setTimeout(() => setFeedback(null), 5000);
      await fetchData();
    } catch (err: any) {
      alert(err.message || 'Failed to toggle status');
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800">
            <CheckCircle2 className="w-3 h-3" />
            <span>Approved</span>
          </span>
        );
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-950 text-amber-300 border border-amber-800">
            <Clock className="w-3 h-3" />
            <span>Pending Review</span>
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-950 text-rose-300 border border-rose-800">
            <XCircle className="w-3 h-3" />
            <span>Rejected</span>
          </span>
        );
      case 'cancelled':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-800 text-slate-300 border border-slate-700">
            <Ban className="w-3 h-3" />
            <span>Cancelled</span>
          </span>
        );
      default:
        return (
          <span className="px-2.5 py-0.5 rounded-full text-xs bg-slate-800 text-slate-300">
            {status}
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase bg-fort-gold/20 text-fort-gold border border-fort-gold/40">
                SAA Leave Foundation
              </span>
              <h1 className="text-xl font-heading font-bold text-white tracking-tight flex items-center gap-2">
                <CalendarDays className="w-5 h-5 text-fort-gold" />
                <span>Leave Management</span>
              </h1>
            </div>
            <p className="text-xs text-fort-mint/70 mt-1 font-body">
              Organisation-scoped full-day staff leave approvals, allowances, and entitlements.
            </p>
          </div>

          <button
            id="btn-create-leave-on-behalf"
            type="button"
            onClick={() => {
              setCreateModalError(null);
              setShowCreateModal(true);
            }}
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 font-display font-bold text-xs transition shadow cursor-pointer whitespace-nowrap"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Create on Behalf of Staff</span>
          </button>
        </div>

        {/* Sub-Navigation Tabs */}
        <div className="flex items-center gap-2 mt-6 border-b border-fort-green-border/80 pb-2 overflow-x-auto">
          <button
            id="subtab-leave-requests"
            type="button"
            onClick={() => setSubTab('requests')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-display font-semibold transition ${
              subTab === 'requests'
                ? 'bg-fort-green text-fort-gold border border-fort-gold/40'
                : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Leave Requests</span>
            <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-slate-900 border border-slate-700">
              {requests.length}
            </span>
          </button>

          <button
            id="subtab-leave-balances"
            type="button"
            onClick={() => setSubTab('balances')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-display font-semibold transition ${
              subTab === 'balances'
                ? 'bg-fort-green text-fort-gold border border-fort-gold/40'
                : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Staff Balances &amp; Entitlements</span>
          </button>

          <button
            id="subtab-leave-types"
            type="button"
            onClick={() => setSubTab('types')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-display font-semibold transition ${
              subTab === 'types'
                ? 'bg-fort-green text-fort-gold border border-fort-gold/40'
                : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Leave Types &amp; Policy</span>
          </button>
        </div>
      </div>

      {/* Global Feedback Banner */}
      {feedback && (
        <div
          className={`p-4 rounded-xl text-xs flex items-center gap-2 border ${
            feedback.type === 'success'
              ? 'bg-emerald-950/60 border-emerald-800 text-emerald-200'
              : 'bg-rose-950/60 border-rose-800 text-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* SUBTAB 1: LEAVE REQUESTS */}
      {subTab === 'requests' && (
        <div className="space-y-4">
          {/* Filters Bar */}
          <div className="bg-fort-green-card border border-fort-green-border rounded-xl p-4 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-heading font-bold text-white mb-3">
              <Filter className="w-3.5 h-3.5 text-fort-gold" />
              <span>Filter Requests</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] text-fort-mint/70 mb-1">Status</label>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-fort-gold"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending">Pending Review</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-fort-mint/70 mb-1">Staff Member</label>
                <select
                  value={filterUser}
                  onChange={(e) => setFilterUser(e.target.value)}
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-fort-gold"
                >
                  <option value="all">All Staff</option>
                  {staffUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-fort-mint/70 mb-1">Leave Type</label>
                <select
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value)}
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-fort-gold"
                >
                  <option value="all">All Types</option>
                  {leaveTypes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-fort-mint/70 mb-1">Start Date</label>
                <input
                  type="date"
                  value={filterStartDate}
                  onChange={(e) => setFilterStartDate(e.target.value)}
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-fort-gold"
                />
              </div>

              <div>
                <label className="block text-[11px] text-fort-mint/70 mb-1">End Date</label>
                <input
                  type="date"
                  value={filterEndDate}
                  onChange={(e) => setFilterEndDate(e.target.value)}
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-fort-gold"
                />
              </div>
            </div>
          </div>

          {/* Requests List */}
          <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-5 shadow-sm">
            {requests.length === 0 ? (
              <div className="py-12 text-center text-fort-mint/60 text-xs">
                <Calendar className="w-8 h-8 mx-auto mb-2 opacity-40 text-fort-mint" />
                <p>No leave requests found matching the current filters.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {requests.map((req) => (
                  <div
                    key={req.id}
                    className="p-4 rounded-xl bg-fort-green-deep/70 border border-fort-green-border/80 flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-heading font-bold text-white text-sm">
                          {req.user_name || 'Staff Member'}
                        </span>
                        <span className="text-xs text-fort-mint/60">({req.user_email})</span>
                        <span className="text-xs px-2 py-0.5 rounded bg-fort-green border border-fort-green-border text-fort-gold font-medium">
                          {req.leave_type_name || 'Leave'}
                        </span>
                        {getStatusBadge(req.status)}
                      </div>

                      <div className="flex flex-wrap items-center gap-4 text-xs text-fort-mint/80 pt-1">
                        <span className="flex items-center gap-1 font-mono">
                          <Calendar className="w-3.5 h-3.5 text-fort-gold" />
                          <span>
                            {req.start_date} to {req.end_date}
                          </span>
                        </span>
                        <span className="font-bold text-fort-cream">
                          {req.quantity} scheduled working day{req.quantity > 1 ? 's' : ''}
                        </span>
                        {req.created_by_name && (
                          <span className="text-[11px] text-fort-mint/60">
                            Requested by: {req.created_by_name}
                          </span>
                        )}
                      </div>

                      {req.reason && (
                        <p className="text-xs text-fort-mint/70 italic bg-fort-green/40 p-2 rounded-lg border border-fort-green-border/40 mt-1">
                          "{req.reason}"
                        </p>
                      )}

                      {/* Audit Trail details */}
                      {(req.reviewed_by_name || req.review_note) && (
                        <div className="text-[11px] text-fort-mint/70 border-t border-fort-green-border/40 pt-1.5 mt-1 space-y-0.5">
                          {req.reviewed_by_name && (
                            <div>
                              <span className="text-fort-mint/50">Reviewed by:</span>{' '}
                              <span className="text-white font-medium">{req.reviewed_by_name}</span>{' '}
                              {req.reviewed_at && (
                                <span className="text-fort-mint/50">
                                  on {new Date(req.reviewed_at).toLocaleDateString()}
                                </span>
                              )}
                            </div>
                          )}
                          {req.review_note && (
                            <div className="text-amber-300/90">
                              <span className="text-fort-mint/50">Note:</span> {req.review_note}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Admin Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2 self-start md:self-center shrink-0">
                      {req.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleApprove(req.id)}
                            disabled={isProcessingAction}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-display font-semibold text-xs transition shadow-sm cursor-pointer disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setReviewAction({
                                type: 'reject',
                                requestId: req.id,
                                staffName: req.user_name || 'Staff',
                                leaveType: req.leave_type_name || 'Leave',
                              });
                              setReviewNote('');
                            }}
                            disabled={isProcessingAction}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-800 hover:bg-rose-700 text-white font-display font-semibold text-xs transition shadow-sm cursor-pointer disabled:opacity-50"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Reject...</span>
                          </button>
                        </>
                      )}

                      {req.status === 'approved' && (
                        <button
                          type="button"
                          onClick={() => {
                            setReviewAction({
                              type: 'cancel',
                              requestId: req.id,
                              staffName: req.user_name || 'Staff',
                              leaveType: req.leave_type_name || 'Leave',
                            });
                            setReviewNote('');
                          }}
                          disabled={isProcessingAction}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 font-display font-semibold text-xs transition shadow-sm cursor-pointer disabled:opacity-50"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>Cancel Approved...</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: BALANCES & ENTITLEMENTS */}
      {subTab === 'balances' && (
        <div className="space-y-4">
          <div className="bg-fort-green-card border border-fort-green-border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
            <div>
              <h2 className="text-xs font-heading font-bold text-white">Staff Leave Entitlements</h2>
              <p className="text-[11px] text-fort-mint/70 mt-0.5">
                Annual allowance is initialized from the leave type default and can be customized per staff member.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <label className="text-xs text-fort-mint/80 font-display">Calendar Year:</label>
              <select
                value={calendarYear}
                onChange={(e) => setCalendarYear(Number(e.target.value))}
                className="bg-fort-green-deep border border-fort-green-border rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-fort-gold font-mono"
              >
                <option value={2025}>2025</option>
                <option value={2026}>2026</option>
                <option value={2027}>2027</option>
              </select>
            </div>
          </div>

          <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-5 shadow-sm overflow-x-auto">
            {balances.length === 0 ? (
              <div className="py-8 text-center text-fort-mint/60 text-xs">
                No active staff balance records found for {calendarYear}.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-fort-green-border text-fort-mint/70 font-display font-semibold">
                    <th className="pb-3 pl-1">Staff Member</th>
                    <th className="pb-3">Leave Type</th>
                    <th className="pb-3 text-center">Allowance</th>
                    <th className="pb-3 text-center text-amber-400">Used</th>
                    <th className="pb-3 text-center text-emerald-400">Remaining</th>
                    <th className="pb-3 text-right pr-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-fort-green-border">
                  {balances.map((b) => (
                    <tr key={`${b.user_id}_${b.leave_type_id}`} className="hover:bg-fort-green-deep/50 transition">
                      <td className="py-3 pl-1 font-medium text-white font-heading">
                        <div>{b.user_name || 'Staff Member'}</div>
                        <div className="text-[11px] text-fort-mint/60 font-body">{b.user_email}</div>
                      </td>
                      <td className="py-3 text-fort-cream font-medium">
                        {b.leave_type_name || 'Leave'}
                      </td>
                      <td className="py-3 text-center font-mono font-bold text-white">
                        {b.allowance} days
                      </td>
                      <td className="py-3 text-center font-mono font-bold text-amber-400">
                        {b.used_amount} days
                      </td>
                      <td className="py-3 text-center font-mono font-bold text-emerald-400">
                        {b.remaining_amount} days
                      </td>
                      <td className="py-3 text-right pr-2">
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustTarget(b);
                            setAdjustAllowance(b.allowance);
                          }}
                          className="px-2.5 py-1 rounded bg-fort-green hover:bg-fort-green-deep border border-fort-green-border text-fort-gold hover:text-white font-display text-xs transition cursor-pointer"
                        >
                          Adjust
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 3: LEAVE TYPES & POLICY */}
      {subTab === 'types' && (
        <div className="space-y-6">
          {/* Organisation Leave Policy Card */}
          <div className="bg-fort-green-card border border-fort-green-border rounded-xl p-5 shadow-sm">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-fort-gold shrink-0 mt-0.5" />
              <div>
                <h3 className="font-heading font-bold text-white text-sm">
                  Organisation Leave Policy (SAA)
                </h3>
                <p className="text-xs text-fort-mint/80 mt-1 font-body leading-relaxed">
                  Leave unit is strictly configured as <strong className="text-fort-gold">Full-Day Only</strong>.
                  Partial-day and hourly options are deferred until future rounds. Approved leave on a staff member's
                  scheduled working day blocks clock-in and reports their attendance status as{' '}
                  <strong className="text-sky-300">ON LEAVE</strong>.
                </p>
              </div>
            </div>
          </div>

          {/* Leave Types Management */}
          <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-heading font-bold text-white">Configured Leave Types</h2>
                <p className="text-[11px] text-fort-mint/70 mt-0.5">
                  Create and manage annual leave quotas available to your staff.
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleOpenTypeModal()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 font-display font-bold text-xs transition cursor-pointer"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>Add Leave Type</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              {leaveTypes.map((lt) => (
                <div
                  key={lt.id}
                  className="p-4 rounded-xl bg-fort-green-deep/70 border border-fort-green-border flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-heading font-bold text-white text-sm">{lt.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                          lt.active
                            ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                            : 'bg-slate-800 text-slate-400 border-slate-700'
                        }`}
                      >
                        {lt.active ? 'Active' : 'Inactive'}
                      </span>
                    </div>

                    {lt.description && (
                      <p className="text-xs text-fort-mint/70 font-body">{lt.description}</p>
                    )}

                    <div className="text-xs text-fort-mint/80 pt-1">
                      <span>Default Annual Allowance: </span>
                      <strong className="text-white font-mono">{lt.default_annual_allowance} days</strong>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-fort-green-border/50">
                    <button
                      type="button"
                      onClick={() => handleOpenTypeModal(lt)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-fort-green hover:bg-fort-green-deep border border-fort-green-border text-fort-gold hover:text-white font-display text-xs transition cursor-pointer"
                    >
                      <Edit2 className="w-3 h-3" />
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleTypeActive(lt)}
                      className={`px-2.5 py-1 rounded border font-display text-xs transition cursor-pointer ${
                        lt.active
                          ? 'border-rose-900/60 text-rose-300 hover:bg-rose-950/40'
                          : 'border-emerald-900/60 text-emerald-300 hover:bg-emerald-950/40'
                      }`}
                    >
                      {lt.active ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 1: Review Note (Reject / Cancel) */}
      {reviewAction && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-fort-green-card border border-fort-green-border rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-heading font-bold text-white text-base flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-rose-400" />
                <span>
                  {reviewAction.type === 'reject' ? 'Reject Leave Request' : 'Cancel Approved Leave'}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setReviewAction(null)}
                className="text-fort-mint/60 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-fort-mint/80 font-body">
              A review note is <strong>required</strong> when{' '}
              {reviewAction.type === 'reject' ? 'rejecting' : 'cancelling'} a leave request for{' '}
              <strong className="text-white">{reviewAction.staffName}</strong> ({reviewAction.leaveType}).
            </p>

            <form onSubmit={handleSubmitReviewNote} className="space-y-4">
              <div>
                <label className="block text-xs font-display font-semibold text-fort-mint mb-1">
                  Review Note / Reason <span className="text-rose-400">*</span>
                </label>
                <textarea
                  rows={3}
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="Enter reason for rejection or cancellation..."
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl p-3 text-xs text-white placeholder-fort-mint/40 focus:outline-none focus:border-fort-gold"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReviewAction(null)}
                  className="px-4 py-2 rounded-xl border border-fort-green-border text-fort-mint hover:text-white font-display text-xs cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={isProcessingAction || !reviewNote.trim()}
                  className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-600 active:bg-rose-800 text-white font-display font-bold text-xs transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isProcessingAction ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>
                    Confirm {reviewAction.type === 'reject' ? 'Rejection' : 'Cancellation'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Create Request on Behalf of Staff */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-fort-green-card border border-fort-green-border rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-heading font-bold text-white text-base flex items-center gap-2">
                <PlusCircle className="w-5 h-5 text-fort-gold" />
                <span>Create Leave on Behalf of Staff</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-fort-mint/60 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {createModalError && (
              <div className="p-3 rounded-lg bg-rose-950/80 border border-rose-800 text-xs text-rose-200">
                {createModalError}
              </div>
            )}

            <form onSubmit={handleCreateOnBehalf} className="space-y-4">
              <div>
                <label className="block text-xs font-display font-semibold text-fort-mint mb-1">
                  Staff Member <span className="text-rose-400">*</span>
                </label>
                <select
                  value={createUserId}
                  onChange={(e) => setCreateUserId(e.target.value)}
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-fort-gold"
                  required
                >
                  <option value="">Select Staff Member...</option>
                  {staffUsers
                    .filter((u) => u.is_active)
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name} ({u.email})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-fort-mint mb-1">
                  Leave Type <span className="text-rose-400">*</span>
                </label>
                <select
                  value={createTypeId}
                  onChange={(e) => setCreateTypeId(e.target.value)}
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-fort-gold"
                  required
                >
                  <option value="">Select Leave Type...</option>
                  {leaveTypes
                    .filter((t) => t.active)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} (Annual Allowance: {t.default_annual_allowance} days)
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-display font-semibold text-fort-mint mb-1">
                    Start Date <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="date"
                    value={createStartDate}
                    onChange={(e) => setCreateStartDate(e.target.value)}
                    className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-fort-gold"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-display font-semibold text-fort-mint mb-1">
                    End Date <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="date"
                    value={createEndDate}
                    onChange={(e) => setCreateEndDate(e.target.value)}
                    className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-fort-gold"
                    required
                  />
                </div>
              </div>

              {/* Working Days Calculation Indicator */}
              {createLiveNote && (
                <div
                  className={`p-3 rounded-lg text-xs font-medium border ${
                    createLiveScheduledDays > 0
                      ? 'bg-fort-green-deep border-fort-gold/40 text-fort-gold'
                      : 'bg-rose-950/40 border-rose-800 text-rose-300'
                  }`}
                >
                  <span>{createLiveNote}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-display font-semibold text-fort-mint mb-1">
                  Direct Status
                </label>
                <select
                  value={createStatus}
                  onChange={(e) => setCreateStatus(e.target.value as 'pending' | 'approved')}
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-fort-gold"
                >
                  <option value="approved">Directly Approved (Admin Approval)</option>
                  <option value="pending">Pending Review</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-fort-mint mb-1">
                  Reason / Notes (Optional)
                </label>
                <input
                  type="text"
                  value={createReason}
                  onChange={(e) => setCreateReason(e.target.value)}
                  placeholder="e.g. Annual leave scheduled with HOD"
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-fort-gold"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl border border-fort-green-border text-fort-mint hover:text-white font-display text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreating || createLiveScheduledDays <= 0}
                  className="px-4 py-2 rounded-xl bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 font-display font-bold text-xs transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isCreating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>Submit Leave</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: Adjust Staff Entitlement */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-fort-green-card border border-fort-green-border rounded-2xl max-w-sm w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-heading font-bold text-white text-sm">Adjust Leave Entitlement</h3>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="text-fort-mint/60 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-fort-mint/80 font-body">
              Adjust annual allowance for <strong className="text-white">{adjustTarget.user_name}</strong> (
              {adjustTarget.leave_type_name}, {adjustTarget.calendar_year}).
            </p>

            <form onSubmit={handleSaveEntitlement} className="space-y-4">
              <div>
                <label className="block text-xs font-display font-semibold text-fort-mint mb-1">
                  Annual Allowance (Days)
                </label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={adjustAllowance}
                  onChange={(e) => setAdjustAllowance(Number(e.target.value))}
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-fort-gold font-mono"
                  required
                />
              </div>

              <div className="text-[11px] text-fort-mint/70">
                <span>Used amount will remain {adjustTarget.used_amount} days. New remaining balance will be </span>
                <strong className="text-emerald-400 font-mono">
                  {Math.max(0, adjustAllowance - adjustTarget.used_amount)} days
                </strong>
                .
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjustTarget(null)}
                  className="px-3.5 py-1.5 rounded-lg border border-fort-green-border text-fort-mint hover:text-white font-display text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isAdjusting}
                  className="px-3.5 py-1.5 rounded-lg bg-fort-gold hover:bg-fort-gold-light text-slate-950 font-display font-bold text-xs transition cursor-pointer disabled:opacity-50"
                >
                  Save Allowance
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: Add / Edit Leave Type */}
      {showTypeModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-fort-green-card border border-fort-green-border rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-heading font-bold text-white text-sm">
                {editingType ? `Edit Leave Type: ${editingType.name}` : 'Add New Leave Type'}
              </h3>
              <button
                type="button"
                onClick={() => setShowTypeModal(false)}
                className="text-fort-mint/60 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {typeModalError && (
              <div className="p-3 rounded-lg bg-rose-950/80 border border-rose-800 text-xs text-rose-200">
                {typeModalError}
              </div>
            )}

            <form onSubmit={handleSaveLeaveType} className="space-y-4">
              <div>
                <label className="block text-xs font-display font-semibold text-fort-mint mb-1">
                  Name <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={typeName}
                  onChange={(e) => setTypeName(e.target.value)}
                  placeholder="e.g. Annual Leave, Paternity Leave"
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-fort-gold"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-fort-mint mb-1">
                  Description
                </label>
                <input
                  type="text"
                  value={typeDescription}
                  onChange={(e) => setTypeDescription(e.target.value)}
                  placeholder="Short description or policy note"
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-fort-gold"
                />
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-fort-mint mb-1">
                  Default Annual Allowance (Days)
                </label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={typeAllowance}
                  onChange={(e) => setTypeAllowance(Number(e.target.value))}
                  className="w-full bg-fort-green-deep border border-fort-green-border rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-fort-gold font-mono"
                  required
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="typeActiveCheck"
                  checked={typeActive}
                  onChange={(e) => setTypeActive(e.target.checked)}
                  className="rounded border-fort-green-border text-fort-gold focus:ring-0"
                />
                <label htmlFor="typeActiveCheck" className="text-xs text-fort-cream font-medium">
                  Active (available for staff requests)
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowTypeModal(false)}
                  className="px-3.5 py-1.5 rounded-lg border border-fort-green-border text-fort-mint hover:text-white font-display text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingType}
                  className="px-3.5 py-1.5 rounded-lg bg-fort-gold hover:bg-fort-gold-light text-slate-950 font-display font-bold text-xs transition cursor-pointer disabled:opacity-50"
                >
                  {editingType ? 'Update Leave Type' : 'Create Leave Type'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
