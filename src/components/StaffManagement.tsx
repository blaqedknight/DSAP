import React, { useState, useEffect } from 'react';
import {
  Users,
  UserPlus,
  Edit2,
  UserX,
  UserCheck,
  Search,
  Check,
  X,
  Clock,
  Shield,
  Loader2,
  Calendar,
  AlertCircle,
  Trash2,
  QrCode,
  Printer,
  CheckSquare,
  Square,
  CheckCircle2,
} from 'lucide-react';
import { User, UserRole, OrganisationBranding } from '../types';
import { StaffQRModal } from './StaffQRModal';
import { PrintAllStaffQRsModal } from './PrintAllStaffQRsModal';

interface StaffManagementProps {
  token: string;
  currentUserId: string;
  branding?: OrganisationBranding | null;
}

const ALL_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export const StaffManagement: React.FC<StaffManagementProps> = ({ token, currentUserId, branding }) => {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Bulk deletion state
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [forceBulkDelete, setForceBulkDelete] = useState<boolean>(true);
  const [confirmingBulkDelete, setConfirmingBulkDelete] = useState<boolean>(false);
  const [bulkDeleting, setBulkDeleting] = useState<boolean>(false);

  // QR Modal states
  const [selectedQrUser, setSelectedQrUser] = useState<User | null>(null);
  const [showPrintAllQRs, setShowPrintAllQRs] = useState(false);

  // Modal states
  const [showModal, setShowModal] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Form inputs
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('staff');
  const [workingDays, setWorkingDays] = useState<string[]>([
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
  ]);
  const [startTime, setStartTime] = useState('08:00');
  const [graceMinutes, setGraceMinutes] = useState(15);
  const [isActive, setIsActive] = useState<number>(1);

  const fetchUsers = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/users', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to fetch staff members');
      }
      const data = await res.json();
      setUsers(data.users || []);
    } catch (err: any) {
      setError(err.message || 'Error fetching users');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, [token]);

  const openAddModal = () => {
    setEditingUser(null);
    setFullName('');
    setEmail('');
    setPassword('');
    setRole('staff');
    setWorkingDays(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
    setStartTime('08:00');
    setGraceMinutes(15);
    setIsActive(1);
    setFormError(null);
    setShowModal(true);
  };

  const openEditModal = (user: User) => {
    setEditingUser(user);
    setFullName(user.full_name);
    setEmail(user.email);
    setPassword(''); // leave blank unless changing password
    setRole(user.role);
    setWorkingDays(Array.isArray(user.working_days) ? user.working_days : []);
    setStartTime(user.start_time || '08:00');
    setGraceMinutes(user.grace_minutes ?? 15);
    setIsActive(user.is_active ?? 1);
    setFormError(null);
    setShowModal(true);
  };

  const toggleDay = (day: string) => {
    if (workingDays.includes(day)) {
      setWorkingDays(workingDays.filter((d) => d !== day));
    } else {
      setWorkingDays([...workingDays, day]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);

    if (workingDays.length === 0) {
      setFormError('Please select at least one working day');
      setSubmitting(false);
      return;
    }

    try {
      if (editingUser) {
        // Edit existing staff
        const payload: any = {
          full_name: fullName.trim(),
          email: email.trim().toLowerCase(),
          role,
          working_days: workingDays,
          start_time: startTime,
          grace_minutes: Number(graceMinutes),
          is_active: isActive,
        };
        if (password.trim()) {
          payload.password = password.trim();
        }

        const res = await fetch(`/api/admin/users/${editingUser.id}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to update staff member');
        }
      } else {
        // Add new staff
        if (!password.trim()) {
          setFormError('Password is required for new staff member');
          setSubmitting(false);
          return;
        }

        const res = await fetch('/api/admin/users', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            full_name: fullName.trim(),
            email: email.trim().toLowerCase(),
            password: password.trim(),
            role,
            working_days: workingDays,
            start_time: startTime,
            grace_minutes: Number(graceMinutes),
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to create staff member');
        }
      }

      setShowModal(false);
      fetchUsers();
    } catch (err: any) {
      setFormError(err.message || 'Error saving staff record');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (user: User) => {
    if (user.id === currentUserId) {
      setError('You cannot deactivate your own account.');
      return;
    }

    const newActive = user.is_active === 1 ? 0 : 1;

    try {
      const res = await fetch(`/api/admin/users/${user.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ is_active: newActive }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update account status');
      }
      await fetchUsers();
    } catch (err: any) {
      setError(err.message || 'Failed to toggle user status');
    }
  };

  const handleDeleteUser = async (user: User) => {
    if (user.id === currentUserId) {
      setError('Administrators cannot delete their own account.');
      return;
    }

    try {
      const res = await fetch(`/api/admin/users/${user.id}?force=${forceBulkDelete ? '1' : '0'}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete user');
      }
      setSelectedUserIds((prev) => prev.filter((id) => id !== user.id));
      setSuccessMsg(`Deleted ${user.full_name} (${user.email}).`);
      setTimeout(() => setSuccessMsg(null), 5000);
      await fetchUsers();
    } catch (err: any) {
      setError(err.message || 'Failed to delete user');
    }
  };

  const filteredUsers = users.filter(
    (u) =>
      u.full_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.role.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const selectableFilteredUsers = filteredUsers.filter((u) => u.id !== currentUserId);

  const toggleSelectUser = (userId: string) => {
    if (userId === currentUserId) return;
    setConfirmingBulkDelete(false);
    setSelectedUserIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const handleSelectAllStaffOnly = () => {
    setConfirmingBulkDelete(false);
    setSelectedUserIds(
      selectableFilteredUsers.filter((u) => u.role === 'staff').map((u) => u.id)
    );
  };

  const handleSelectDeactivated = () => {
    setConfirmingBulkDelete(false);
    setSelectedUserIds(
      selectableFilteredUsers.filter((u) => u.is_active === 0).map((u) => u.id)
    );
  };

  const handleSelectAllFiltered = () => {
    setConfirmingBulkDelete(false);
    setSelectedUserIds(selectableFilteredUsers.map((u) => u.id));
  };

  const handleClearSelection = () => {
    setConfirmingBulkDelete(false);
    setSelectedUserIds([]);
  };

  const handleExecuteBulkDelete = async () => {
    if (selectedUserIds.length === 0) return;
    setBulkDeleting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/admin/users/bulk-delete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          user_ids: selectedUserIds,
          force: forceBulkDelete,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Bulk delete failed');
      }
      setSelectedUserIds([]);
      setConfirmingBulkDelete(false);
      setSuccessMsg(
        data.message || `Successfully deleted ${data.deleted_count} staff member(s).`
      );
      setTimeout(() => setSuccessMsg(null), 6000);
      await fetchUsers();
    } catch (err: any) {
      setError(err.message || 'Failed to bulk delete selected staff');
    } finally {
      setBulkDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-fort-green-border">
        <div>
          <h2 className="text-xl font-heading font-bold text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-fort-gold" />
            <span>Staff Management</span>
          </h2>
          <p className="text-xs text-fort-mint/70 mt-1 font-body">
            Manage organisation workers, schedules, roles, shift grace periods, and bulk account removal.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
          <button
            id="btn-print-all-staff-qrs"
            type="button"
            onClick={() => setShowPrintAllQRs(true)}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-fort-green-deep hover:bg-fort-green text-fort-cream font-display font-semibold text-xs border border-fort-green-border shadow-sm transition cursor-pointer"
            title="Print paper-styled QR codes for all active staff"
          >
            <Printer className="w-4 h-4 text-fort-gold" />
            <span>Print All QRs</span>
          </button>

          <button
            id="btn-add-staff"
            type="button"
            onClick={openAddModal}
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 font-display font-bold text-xs shadow-md transition cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add Staff Member</span>
          </button>
        </div>
      </div>

      {/* Bulk Deletion Action Bar */}
      <div
        id="staff-bulk-actions-bar"
        className="bg-fort-green-card border border-fort-green-border rounded-2xl p-4 shadow-md space-y-3"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-display font-bold uppercase tracking-wider text-fort-gold mr-1">
              Bulk Staff Actions:
            </span>
            <button
              id="btn-bulk-select-all-staff"
              type="button"
              onClick={handleSelectAllStaffOnly}
              className="px-3 py-1.5 rounded-lg bg-fort-green-deep hover:bg-fort-green text-fort-cream border border-fort-green-border text-xs font-display font-medium transition cursor-pointer"
            >
              Select All Staff ({selectableFilteredUsers.filter((u) => u.role === 'staff').length})
            </button>
            <button
              id="btn-bulk-select-deactivated"
              type="button"
              onClick={handleSelectDeactivated}
              className="px-3 py-1.5 rounded-lg bg-fort-green-deep hover:bg-fort-green text-fort-mint hover:text-white border border-fort-green-border text-xs font-display font-medium transition cursor-pointer"
            >
              Select Deactivated ({selectableFilteredUsers.filter((u) => u.is_active === 0).length})
            </button>
            <button
              id="btn-bulk-select-all-filtered"
              type="button"
              onClick={handleSelectAllFiltered}
              className="px-3 py-1.5 rounded-lg bg-fort-green-deep hover:bg-fort-green text-fort-mint hover:text-white border border-fort-green-border text-xs font-display font-medium transition cursor-pointer"
            >
              Select All ({selectableFilteredUsers.length})
            </button>
            {selectedUserIds.length > 0 && (
              <button
                id="btn-bulk-clear-selection"
                type="button"
                onClick={handleClearSelection}
                className="px-3 py-1.5 rounded-lg bg-fort-green-deep hover:bg-fort-green text-rose-300 border border-rose-800/50 text-xs font-display font-medium transition cursor-pointer"
              >
                Clear ({selectedUserIds.length})
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {!confirmingBulkDelete ? (
              <button
                id="btn-bulk-delete-selected"
                type="button"
                disabled={selectedUserIds.length === 0 || bulkDeleting}
                onClick={() => setConfirmingBulkDelete(true)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-800 hover:bg-rose-700 text-white text-xs font-display font-bold uppercase tracking-wider shadow-sm transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Bulk Delete Selected ({selectedUserIds.length})</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmingBulkDelete(false)}
                  className="px-3 py-2 rounded-xl bg-fort-green-deep text-fort-mint hover:text-white text-xs font-display cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  id="btn-bulk-confirm-delete"
                  type="button"
                  disabled={bulkDeleting}
                  onClick={handleExecuteBulkDelete}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-display font-bold uppercase tracking-wider shadow-lg cursor-pointer disabled:opacity-50"
                >
                  {bulkDeleting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Deleting...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Confirm Delete ({selectedUserIds.length})</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-fort-mint/80 cursor-pointer pt-1 border-t border-fort-green-border/60">
          <input
            id="chk-bulk-force-delete"
            type="checkbox"
            checked={forceBulkDelete}
            onChange={(e) => setForceBulkDelete(e.target.checked)}
            className="rounded border-fort-green-border text-rose-500 focus:ring-rose-500"
          />
          <span>
            <strong className="text-rose-300">Force Delete Mode:</strong> Permanently remove selected staff even if they have prior attendance or leave records (automatically re-anchors the integrity chain).
          </span>
        </label>
      </div>

      {/* Filter / Search Bar */}
      <div className="relative">
        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-fort-mint/50">
          <Search className="w-4 h-4" />
        </div>
        <input
          id="staff-search-input"
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search by name, email, or role..."
          className="w-full pl-10 pr-4 py-2.5 bg-fort-green-deep border border-fort-green-border rounded-xl text-xs text-white placeholder-fort-mint/40 focus:outline-none focus:ring-2 focus:ring-fort-gold font-body"
        />
      </div>

      {successMsg && (
        <div
          id="staff-bulk-success-alert"
          className="p-4 rounded-xl bg-emerald-950/70 border border-emerald-800 text-emerald-200 text-xs flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-950/70 border border-rose-800 text-rose-200 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center p-12 text-fort-mint">
          <Loader2 className="w-7 h-7 animate-spin text-fort-gold mb-2" />
          <p className="text-xs font-display tracking-wider uppercase text-fort-gold">Loading staff records...</p>
        </div>
      ) : filteredUsers.length === 0 ? (
        <div className="text-center py-12 bg-fort-green-card border border-fort-green-border rounded-2xl p-6">
          <Users className="w-10 h-10 text-fort-mint/40 mx-auto mb-3" />
          <h3 className="text-sm font-heading font-semibold text-white">No staff members found</h3>
          <p className="text-xs text-fort-mint/60 mt-1 font-body">
            {searchQuery ? 'Try adjusting your search criteria.' : 'Add your first staff member to get started.'}
          </p>
        </div>
      ) : (
        /* Mobile-First Card List + Desktop Table */
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredUsers.map((u) => {
            const isSelf = u.id === currentUserId;
            const isSelected = selectedUserIds.includes(u.id);
            const daysList = Array.isArray(u.working_days) ? u.working_days : [];

            return (
              <div
                key={u.id}
                id={`staff-card-${u.id}`}
                className={`bg-fort-green-card border rounded-2xl p-5 flex flex-col justify-between transition shadow-md ${
                  isSelected
                    ? 'border-rose-500/80 ring-1 ring-rose-500/40'
                    : u.is_active === 1
                    ? 'border-fort-green-border hover:border-fort-gold/40'
                    : 'border-fort-green-border/60 bg-fort-green-deep/60 opacity-75'
                }`}
              >
                <div>
                  {/* Top row: Name & Status badges */}
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className="flex items-start gap-2.5">
                      <button
                        id={`chk-select-staff-${u.id}`}
                        type="button"
                        disabled={isSelf}
                        onClick={() => toggleSelectUser(u.id)}
                        className={`mt-0.5 transition ${
                          isSelf
                            ? 'opacity-25 cursor-not-allowed text-fort-mint/30'
                            : 'cursor-pointer text-fort-mint hover:text-rose-400'
                        }`}
                        title={isSelf ? 'Cannot select your own account for deletion' : 'Select for bulk deletion'}
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-rose-400" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-heading font-bold text-white leading-snug">{u.full_name}</h3>
                          {isSelf && (
                            <span className="text-[10px] bg-fort-green text-fort-gold px-1.5 py-0.5 rounded border border-fort-gold/30 font-display font-semibold">
                              You
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-fort-mint/70 mt-0.5 break-all font-body">{u.email}</p>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 flex-shrink-0">
                      {/* Role Badge */}
                      <span
                        className={`text-[11px] font-display font-semibold px-2 py-0.5 rounded-full border ${
                          u.role === 'admin'
                            ? 'bg-amber-950/60 text-amber-300 border-amber-800/80'
                            : 'bg-fort-green text-fort-gold border-fort-gold/40'
                        }`}
                      >
                        {u.role.toUpperCase()}
                      </span>

                      {/* Active Status */}
                      <span
                        className={`text-[10px] font-display font-medium px-2 py-0.5 rounded-full ${
                          u.is_active === 1
                            ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/70'
                            : 'bg-rose-950/60 text-rose-300 border border-rose-800/70'
                        }`}
                      >
                        {u.is_active === 1 ? 'Active' : 'Deactivated'}
                      </span>

                      {/* NDPA Consent Status for staff */}
                      {u.role === 'staff' && (
                        <span
                          className={`text-[10px] font-display font-medium px-2 py-0.5 rounded-full border ${
                            u.consent_at
                              ? 'bg-fort-green text-fort-mint border-fort-gold/30'
                              : 'bg-amber-950/60 text-amber-300 border-amber-800/60'
                          }`}
                          title={u.consent_at ? `Consented on ${new Date(u.consent_at).toLocaleDateString()}` : 'No consent recorded'}
                        >
                          {u.consent_at ? 'NDPA Consented' : 'NDPA Pending'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Schedule Details */}
                  <div className="bg-fort-green-deep rounded-xl p-3 border border-fort-green-border text-xs text-fort-cream space-y-2 mb-4">
                    <div className="flex items-center justify-between">
                      <span className="text-fort-mint/70 flex items-center gap-1.5 font-display">
                        <Clock className="w-3.5 h-3.5 text-fort-gold" />
                        Shift Start:
                      </span>
                      <span className="font-mono font-semibold text-white">
                        {u.start_time} (WAT)
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-fort-mint/70 flex items-center gap-1.5 font-display">
                        <Shield className="w-3.5 h-3.5 text-fort-mint" />
                        Grace Period:
                      </span>
                      <span className="font-mono text-white">
                        {u.grace_minutes} mins
                      </span>
                    </div>

                    <div>
                      <span className="text-fort-mint/70 flex items-center gap-1.5 mb-1.5 font-display">
                        <Calendar className="w-3.5 h-3.5 text-fort-gold" />
                        Working Days:
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {daysList.length > 0 ? (
                          daysList.map((day) => (
                            <span
                              key={day}
                              className="text-[10px] px-1.5 py-0.5 rounded bg-fort-green text-fort-cream font-display font-medium border border-fort-green-border"
                            >
                              {day.slice(0, 3)}
                            </span>
                          ))
                        ) : (
                          <span className="text-fort-mint/40 italic text-[11px]">No days scheduled</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card Footer Actions */}
                <div className="pt-3 border-t border-fort-green-border flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
                  <button
                    id={`btn-staff-qr-${u.id}`}
                    type="button"
                    onClick={() => setSelectedQrUser(u)}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-fort-green-deep hover:bg-fort-green text-fort-gold hover:text-white text-xs font-display font-semibold transition border border-fort-gold/30 hover:border-fort-gold cursor-pointer"
                    title="View & Print Staff QR Code"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>QR</span>
                  </button>

                  <button
                    id={`btn-edit-staff-${u.id}`}
                    type="button"
                    onClick={() => openEditModal(u)}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-fort-green-deep hover:bg-fort-green text-fort-cream text-xs font-display font-medium transition border border-fort-green-border cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5 text-fort-gold" />
                    <span>Edit Staff</span>
                  </button>

                  <button
                    id={`btn-toggle-active-${u.id}`}
                    type="button"
                    disabled={isSelf}
                    onClick={() => handleToggleActive(u)}
                    className={`flex items-center justify-center gap-1 px-3 py-2 rounded-lg text-xs font-display font-medium transition border cursor-pointer ${
                      isSelf
                        ? 'opacity-30 cursor-not-allowed bg-fort-green-deep text-fort-mint/50 border-fort-green-border'
                        : u.is_active === 1
                        ? 'bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 border-rose-900/40'
                        : 'bg-emerald-950/40 hover:bg-emerald-900/60 text-emerald-300 border-emerald-900/40'
                    }`}
                    title={isSelf ? 'Cannot deactivate yourself' : 'Never hard-deletes; toggles access'}
                  >
                    {u.is_active === 1 ? (
                      <>
                        <UserX className="w-3.5 h-3.5" />
                        <span>Deactivate</span>
                      </>
                    ) : (
                      <>
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Reactivate</span>
                      </>
                    )}
                  </button>

                  <button
                    id={`btn-delete-user-${u.id}`}
                    type="button"
                    disabled={isSelf}
                    onClick={() => handleDeleteUser(u)}
                    className={`flex items-center justify-center gap-1 px-3 py-2 rounded-lg text-xs font-display font-medium transition border cursor-pointer ${
                      isSelf
                        ? 'opacity-30 cursor-not-allowed bg-fort-green-deep text-fort-mint/50 border-fort-green-border'
                        : 'bg-red-950/40 hover:bg-red-900/60 text-red-300 border-red-900/40'
                    }`}
                    title={isSelf ? 'Cannot delete yourself' : 'Delete user (requires no attendance history)'}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Staff Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-2xl my-8">
            <div className="flex items-center justify-between pb-4 border-b border-fort-green-border">
              <h3 className="text-base font-heading font-bold text-white">
                {editingUser ? 'Edit Church Staff Member' : 'Add New Church Staff Member'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-fort-mint hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="mt-4 p-3 rounded-xl bg-rose-950/70 border border-rose-800 text-rose-200 text-xs flex items-center gap-2 font-body">
                <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-display font-semibold text-fort-mint mb-1.5">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Pastor David Adeleke"
                  className="w-full px-3.5 py-2.5 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm text-white placeholder-fort-mint/40 focus:outline-none focus:ring-2 focus:ring-fort-gold font-body"
                />
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-fort-mint mb-1.5">Email Address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="e.g. pastor.david@church.org"
                  className="w-full px-3.5 py-2.5 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm text-white placeholder-fort-mint/40 focus:outline-none focus:ring-2 focus:ring-fort-gold font-body"
                />
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-fort-mint mb-1.5">
                  {editingUser ? 'New Password (leave blank to keep current)' : 'Account Password'}
                </label>
                <input
                  type="password"
                  required={!editingUser}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={editingUser ? '••••••••••••' : 'Min 6 characters'}
                  className="w-full px-3.5 py-2.5 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm text-white placeholder-fort-mint/40 focus:outline-none focus:ring-2 focus:ring-fort-gold font-body"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-display font-semibold text-fort-mint mb-1.5">Role</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="w-full px-3.5 py-2.5 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-fort-gold font-display"
                  >
                    <option value="staff">Staff</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-display font-semibold text-fort-mint mb-1.5">
                    Grace Minutes
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="120"
                    required
                    value={graceMinutes}
                    onChange={(e) => setGraceMinutes(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm font-mono text-white focus:outline-none focus:ring-2 focus:ring-fort-gold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-fort-mint mb-1.5">
                  Shift Start Time (Nigeria Africa/Lagos Time)
                </label>
                <input
                  type="time"
                  required
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm font-mono text-white focus:outline-none focus:ring-2 focus:ring-fort-gold"
                />
              </div>

              <div>
                <label className="block text-xs font-display font-semibold text-fort-mint mb-2">Working Days</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {ALL_DAYS.map((day) => {
                    const isChecked = workingDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleDay(day)}
                        className={`flex items-center justify-between px-3 py-2 rounded-lg text-xs font-display font-medium transition border cursor-pointer ${
                          isChecked
                            ? 'bg-fort-green border-fort-gold text-fort-gold font-bold'
                            : 'bg-fort-green-deep border-fort-green-border text-fort-mint/70 hover:border-fort-gold/40'
                        }`}
                      >
                        <span>{day.slice(0, 3)}</span>
                        {isChecked && <Check className="w-3.5 h-3.5 text-fort-gold" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {editingUser && (
                <div className="bg-fort-green-deep p-3 rounded-xl border border-fort-green-border">
                  <label className="block text-xs font-display font-semibold text-fort-mint mb-1.5">
                    Account Status
                  </label>
                  <div className="flex items-center gap-4 font-display">
                    <label className="flex items-center gap-2 text-xs text-fort-cream cursor-pointer">
                      <input
                        type="radio"
                        name="account_status"
                        checked={isActive === 1}
                        onChange={() => setIsActive(1)}
                        className="text-emerald-500 focus:ring-emerald-500"
                      />
                      <span className="text-emerald-400 font-medium">Active</span>
                    </label>
                    <label
                      className={`flex items-center gap-2 text-xs ${
                        editingUser.id === currentUserId
                          ? 'opacity-40 cursor-not-allowed text-fort-mint/40'
                          : 'cursor-pointer text-fort-cream'
                      }`}
                      title={
                        editingUser.id === currentUserId
                          ? 'You cannot deactivate your own account'
                          : undefined
                      }
                    >
                      <input
                        type="radio"
                        name="account_status"
                        checked={isActive === 0}
                        disabled={editingUser.id === currentUserId}
                        onChange={() => setIsActive(0)}
                        className="text-rose-500 focus:ring-rose-500"
                      />
                      <span className="text-rose-400 font-medium">Deactivated</span>
                    </label>
                  </div>
                  {editingUser.id === currentUserId && (
                    <p className="text-[11px] text-fort-mint/60 mt-1.5 font-body">
                      You cannot deactivate your own administrative account.
                    </p>
                  )}
                </div>
              )}

              <div className="pt-4 border-t border-fort-green-border flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-xl bg-fort-green-deep hover:bg-fort-green text-fort-mint text-xs font-display font-medium transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  id="btn-save-staff-member"
                  type="submit"
                  disabled={submitting}
                  className="flex items-center gap-2 px-5 py-2 rounded-xl bg-fort-gold hover:bg-fort-gold-light text-slate-950 text-xs font-display font-bold shadow-md transition disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>{editingUser ? 'Save Changes' : 'Create Staff Member'}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Individual Staff QR Modal */}
      {selectedQrUser && (
        <StaffQRModal
          user={selectedQrUser}
          branding={branding}
          onClose={() => setSelectedQrUser(null)}
        />
      )}

      {/* Print All Active Staff QRs View */}
      {showPrintAllQRs && (
        <PrintAllStaffQRsModal
          users={users}
          branding={branding}
          onClose={() => setShowPrintAllQRs(false)}
        />
      )}
    </div>
  );
};
