import React, { useState, useEffect } from 'react';
import {
  Building2,
  Plus,
  Shield,
  Users,
  CheckCircle2,
  XCircle,
  Edit2,
  UserPlus,
  AlertCircle,
  Loader2,
  KeyRound,
  ShieldAlert,
  Trash2,
  CheckSquare,
  Square,
  Search,
  X,
  Download,
} from 'lucide-react';
import { Organisation } from '../types';

interface SuperadminStaffItem {
  id: string;
  full_name: string;
  email: string;
  role: string;
  is_active: number;
  created_at: string;
  attendance_count: number;
}

interface SuperadminConsoleProps {
  token: string;
}

export const SuperadminConsole: React.FC<SuperadminConsoleProps> = ({ token }) => {
  const [organisations, setOrganisations] = useState<Organisation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Create Org Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createShortCode, setCreateShortCode] = useState('');
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Edit Org Modal
  const [editingOrg, setEditingOrg] = useState<Organisation | null>(null);
  const [editName, setEditName] = useState('');
  const [editShortCode, setEditShortCode] = useState('');
  const [editIsActive, setEditIsActive] = useState(1);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Create Admin Modal
  const [adminOrg, setAdminOrg] = useState<Organisation | null>(null);
  const [adminFullName, setAdminFullName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminSubmitting, setAdminSubmitting] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);

  // Bulk Staff Deletion Modal (Superadmin)
  const [bulkDeleteOrg, setBulkDeleteOrg] = useState<Organisation | null>(null);
  const [orgStaff, setOrgStaff] = useState<SuperadminStaffItem[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffSearch, setStaffSearch] = useState('');
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
  const [forceDeleteAttendance, setForceDeleteAttendance] = useState(true);
  const [confirmingBulkDelete, setConfirmingBulkDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkDeleteError, setBulkDeleteError] = useState<string | null>(null);

  const fetchOrganisations = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch('/api/superadmin/organisations', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load organisations');
      }
      setOrganisations(data.organisations || []);
    } catch (err: any) {
      setError(err.message || 'Error fetching organisations');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrganisations();
  }, [token]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreateSubmitting(true);

    const cleanCode = createShortCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{3,8}$/.test(cleanCode)) {
      setCreateError('Short code must be 3 to 8 uppercase alphanumeric characters.');
      setCreateSubmitting(false);
      return;
    }

    try {
      const res = await fetch('/api/superadmin/organisations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: createName.trim(),
          short_code: cleanCode,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create organisation');
      }

      setShowCreateModal(false);
      setCreateName('');
      setCreateShortCode('');
      setSuccessMessage(`Organisation "${data.organisation.name}" (${data.organisation.short_code}) created successfully.`);
      setTimeout(() => setSuccessMessage(null), 5000);
      await fetchOrganisations();
    } catch (err: any) {
      setCreateError(err.message || 'Failed to create organisation');
    } finally {
      setCreateSubmitting(false);
    }
  };

  const handleOpenEdit = (org: Organisation) => {
    setEditingOrg(org);
    setEditName(org.name);
    setEditShortCode(org.short_code);
    setEditIsActive(org.is_active);
    setEditError(null);
  };

  const handleUpdateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrg) return;
    setEditError(null);
    setEditSubmitting(true);

    const cleanCode = editShortCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{3,8}$/.test(cleanCode)) {
      setEditError('Short code must be 3 to 8 uppercase alphanumeric characters.');
      setEditSubmitting(false);
      return;
    }

    try {
      const res = await fetch(`/api/superadmin/organisations/${editingOrg.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: editName.trim(),
          short_code: cleanCode,
          is_active: editIsActive,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update organisation');
      }

      setEditingOrg(null);
      setSuccessMessage(`Organisation "${data.organisation.name}" updated successfully.`);
      setTimeout(() => setSuccessMessage(null), 5000);
      await fetchOrganisations();
    } catch (err: any) {
      setEditError(err.message || 'Failed to update organisation');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleOpenCreateAdmin = (org: Organisation) => {
    setAdminOrg(org);
    setAdminFullName('');
    setAdminEmail('');
    setAdminPassword('');
    setAdminError(null);
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminOrg) return;
    setAdminError(null);
    setAdminSubmitting(true);

    if (adminPassword.length < 6) {
      setAdminError('Password must be at least 6 characters long.');
      setAdminSubmitting(false);
      return;
    }

    try {
      const res = await fetch(`/api/superadmin/organisations/${adminOrg.id}/admin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          full_name: adminFullName.trim(),
          email: adminEmail.trim().toLowerCase(),
          password: adminPassword,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create organisation admin');
      }

      setAdminOrg(null);
      setSuccessMessage(`Administrator created for "${adminOrg.name}": ${data.user?.email}`);
      setTimeout(() => setSuccessMessage(null), 5000);
      await fetchOrganisations();
    } catch (err: any) {
      setAdminError(err.message || 'Failed to create organisation admin');
    } finally {
      setAdminSubmitting(false);
    }
  };

  const fetchOrgStaff = async (org: Organisation) => {
    setStaffLoading(true);
    setBulkDeleteError(null);
    setSelectedStaffIds([]);
    setConfirmingBulkDelete(false);
    try {
      const res = await fetch(`/api/superadmin/organisations/${org.id}/staff`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load organisation staff');
      }
      setOrgStaff(data.staff || []);
    } catch (err: any) {
      setBulkDeleteError(err.message || 'Error loading staff list');
    } finally {
      setStaffLoading(false);
    }
  };

  const handleOpenBulkDeleteModal = (org: Organisation) => {
    setBulkDeleteOrg(org);
    setStaffSearch('');
    setForceDeleteAttendance(true);
    fetchOrgStaff(org);
  };

  const toggleStaffSelection = (id: string) => {
    setConfirmingBulkDelete(false);
    setSelectedStaffIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const filteredOrgStaff = orgStaff.filter(
    (s) =>
      s.full_name.toLowerCase().includes(staffSearch.toLowerCase()) ||
      s.email.toLowerCase().includes(staffSearch.toLowerCase()) ||
      s.role.toLowerCase().includes(staffSearch.toLowerCase())
  );

  const selectAllVisibleStaffOnly = () => {
    setConfirmingBulkDelete(false);
    setSelectedStaffIds(filteredOrgStaff.filter((s) => s.role === 'staff').map((s) => s.id));
  };

  const selectAllVisibleUsers = () => {
    setConfirmingBulkDelete(false);
    setSelectedStaffIds(filteredOrgStaff.map((s) => s.id));
  };

  const selectInactiveUsers = () => {
    setConfirmingBulkDelete(false);
    setSelectedStaffIds(filteredOrgStaff.filter((s) => s.is_active === 0).map((s) => s.id));
  };

  const selectZeroAttendanceUsers = () => {
    setConfirmingBulkDelete(false);
    setSelectedStaffIds(filteredOrgStaff.filter((s) => s.attendance_count === 0).map((s) => s.id));
  };

  const handleExecuteSuperadminBulkDelete = async () => {
    if (!bulkDeleteOrg || selectedStaffIds.length === 0) return;
    setBulkDeleting(true);
    setBulkDeleteError(null);
    try {
      const res = await fetch(`/api/superadmin/organisations/${bulkDeleteOrg.id}/staff/bulk-delete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          user_ids: selectedStaffIds,
          force: forceDeleteAttendance,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Bulk deletion failed');
      }
      setSuccessMessage(data.message || `Deleted ${data.deleted_count} staff member(s).`);
      setTimeout(() => setSuccessMessage(null), 6000);
      await fetchOrgStaff(bulkDeleteOrg);
      await fetchOrganisations();
    } catch (err: any) {
      setBulkDeleteError(err.message || 'Failed to bulk delete staff');
    } finally {
      setBulkDeleting(false);
      setConfirmingBulkDelete(false);
    }
  };

  return (
    <div id="superadmin-console" className="space-y-6">
      {/* Header banner */}
      <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-400/20 text-amber-300 border border-amber-400/30 uppercase tracking-widest">
                Platform Superadmin
              </span>
              <span className="text-xs font-mono text-fort-mint/60">SAA Multi-Tenant Core</span>
            </div>
            <h2 className="font-heading text-xl sm:text-2xl font-bold text-white tracking-tight">
              Organisations Directory
            </h2>
            <p className="text-xs text-fort-mint/70 mt-1 max-w-2xl font-body">
              Manage platform tenants, configure organisation short codes, provision administrators, and bulk-delete staff.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap self-start sm:self-auto">
            <a
              id="btn-superadmin-download-roadmap-md"
              href="/SAA_FEATURES_AND_ROADMAP.md"
              download="SAA_FEATURES_AND_ROADMAP.md"
              title="Download Current Features & Future Roadmap Specification (.md)"
              className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-fort-green-deep hover:bg-fort-green text-fort-cream border border-fort-gold/40 text-xs font-display font-bold uppercase tracking-wider shadow-md transition cursor-pointer"
            >
              <Download className="w-4 h-4 text-fort-gold" />
              <span>Features & Roadmap (.md)</span>
            </a>

            {organisations.length > 0 && (
              <button
                id="btn-header-bulk-delete-staff"
                type="button"
                onClick={() => handleOpenBulkDeleteModal(organisations[0])}
                className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-900/70 hover:bg-rose-800 text-rose-100 border border-rose-500/40 text-xs font-display font-bold uppercase tracking-wider shadow-md transition cursor-pointer"
              >
                <Trash2 className="w-4 h-4 text-rose-300" />
                <span>Bulk Delete Staff</span>
              </button>
            )}

            <button
              id="btn-create-org"
              type="button"
              onClick={() => {
                setCreateName('');
                setCreateShortCode('');
                setCreateError(null);
                setShowCreateModal(true);
              }}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 text-xs font-display font-bold uppercase tracking-wider shadow-md transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New Organisation</span>
            </button>
          </div>
        </div>

        {/* Tenant privacy notice bar */}
        <div className="mt-5 p-3 rounded-xl bg-fort-green-deep border border-fort-gold/20 flex items-start gap-3 text-xs text-fort-mint/80">
          <ShieldAlert className="w-4 h-4 text-fort-gold flex-shrink-0 mt-0.5" />
          <span>
            <strong className="text-fort-gold font-semibold">Strict Tenant Data Isolation:</strong> Under platform security policies and NDPA 2023, platform superadmins cannot view individual attendance logs, employee rosters, or disaster recovery backups of tenant churches.
          </span>
        </div>
      </div>

      {/* Notifications */}
      {successMessage && (
        <div
          id="superadmin-success-alert"
          className="p-4 rounded-xl bg-emerald-950/60 border border-emerald-800/80 text-emerald-200 text-xs flex items-center gap-2.5 shadow-sm"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {error && (
        <div
          id="superadmin-error-alert"
          className="p-4 rounded-xl bg-rose-950/60 border border-rose-800/80 text-rose-200 text-xs flex items-center gap-2.5 shadow-sm"
        >
          <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Loading state */}
      {loading ? (
        <div className="p-12 text-center text-fort-mint">
          <Loader2 className="w-8 h-8 animate-spin mx-auto text-fort-gold mb-3" />
          <p className="text-xs font-display uppercase tracking-widest text-fort-gold">Loading Organisations...</p>
        </div>
      ) : (
        /* Organisations Grid */
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {organisations.map((org) => (
            <div
              key={org.id}
              id={`org-card-${org.short_code}`}
              className="bg-fort-green-card border border-fort-green-border rounded-2xl p-5 shadow-lg flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div className="flex items-center gap-2">
                    <div className="w-10 h-10 rounded-xl bg-fort-green flex items-center justify-center text-fort-gold border border-fort-gold/30">
                      <Building2 className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-heading text-base font-bold text-white line-clamp-1">
                        {org.name}
                      </h3>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="px-2 py-0.5 rounded font-mono text-[11px] font-bold bg-fort-gold/20 text-fort-gold border border-fort-gold/40">
                          {org.short_code}
                        </span>
                        <span className="text-[11px] font-mono text-fort-mint/60">
                          ID: {org.id}
                        </span>
                      </div>
                    </div>
                  </div>

                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-display font-bold uppercase tracking-wider ${
                      org.is_active === 1
                        ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-800'
                        : 'bg-rose-950/80 text-rose-300 border border-rose-800'
                    }`}
                  >
                    {org.is_active === 1 ? 'Active' : 'Inactive'}
                  </span>
                </div>

                <div className="mt-4 pt-3 border-t border-fort-green-border/50 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-[10px] uppercase font-display text-fort-mint/60 block">Active Users</span>
                    <span className="font-mono font-bold text-white text-sm">
                      {org.active_users_count ?? 0}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-display text-fort-mint/60 block">Created</span>
                    <span className="font-mono text-fort-mint text-xs">
                      {org.created_at ? new Date(org.created_at).toLocaleDateString() : 'N/A'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-5 pt-3 border-t border-fort-green-border/50 flex items-center justify-end gap-2 flex-wrap">
                <button
                  id={`btn-bulk-delete-org-staff-${org.short_code}`}
                  type="button"
                  onClick={() => handleOpenBulkDeleteModal(org)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/80 text-rose-200 hover:text-white text-xs font-display font-semibold border border-rose-700/50 transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                  <span>Bulk Delete Staff</span>
                </button>

                <button
                  id={`btn-edit-org-${org.short_code}`}
                  type="button"
                  onClick={() => handleOpenEdit(org)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-fort-green-deep hover:bg-fort-green text-fort-mint hover:text-white text-xs font-display font-medium border border-fort-green-border transition cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5 text-fort-gold" />
                  <span>Edit</span>
                </button>

                <button
                  id={`btn-create-admin-${org.short_code}`}
                  type="button"
                  onClick={() => handleOpenCreateAdmin(org)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-fort-gold/20 hover:bg-fort-gold/30 text-fort-gold hover:text-white text-xs font-display font-semibold border border-fort-gold/40 transition cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Add Admin</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal: Create Organisation */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
          <div className="w-full max-w-md bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-2xl">
            <h3 className="font-heading text-lg font-bold text-white mb-1">Create Organisation</h3>
            <p className="text-xs text-fort-mint/70 mb-4 font-body">
              Provision a new tenant. Short code will be used in staff QR codes and login routing.
            </p>

            {createError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-200 text-xs">
                {createError}
              </div>
            )}

            <form onSubmit={handleCreateOrg} className="space-y-4">
              <div>
                <label className="block text-xs font-display text-fort-mint/90 uppercase tracking-wider mb-1">
                  Organisation Name
                </label>
                <input
                  type="text"
                  required
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder="e.g. The Rock Cathedral"
                  className="w-full px-3 py-2 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-fort-gold"
                />
              </div>

              <div>
                <label className="block text-xs font-display text-fort-mint/90 uppercase tracking-wider mb-1">
                  Short Code (3-8 Characters)
                </label>
                <input
                  type="text"
                  required
                  maxLength={8}
                  value={createShortCode}
                  onChange={(e) => setCreateShortCode(e.target.value.toUpperCase())}
                  placeholder="e.g. ROCK"
                  className="w-full px-3 py-2 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm font-mono uppercase text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-fort-gold"
                />
                <span className="text-[10px] text-fort-mint/60 mt-1 block">
                  Must be 3-8 uppercase alphanumeric characters (e.g. FORT, ROCK, GRACE).
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-display text-fort-mint hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createSubmitting}
                  className="px-4 py-2 rounded-xl bg-fort-gold hover:bg-fort-gold-light text-slate-950 text-xs font-display font-bold uppercase tracking-wider disabled:opacity-50"
                >
                  {createSubmitting ? 'Creating...' : 'Create Organisation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Organisation */}
      {editingOrg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
          <div className="w-full max-w-md bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-2xl">
            <h3 className="font-heading text-lg font-bold text-white mb-1">Edit Organisation</h3>
            <p className="text-xs text-fort-mint/70 mb-4 font-body">Update metadata and tenant active status.</p>

            {editError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-200 text-xs">
                {editError}
              </div>
            )}

            <form onSubmit={handleUpdateOrg} className="space-y-4">
              <div>
                <label className="block text-xs font-display text-fort-mint/90 uppercase tracking-wider mb-1">
                  Organisation Name
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-fort-gold"
                />
              </div>

              <div>
                <label className="block text-xs font-display text-fort-mint/90 uppercase tracking-wider mb-1">
                  Short Code (3-8 Characters)
                </label>
                <input
                  type="text"
                  required
                  maxLength={8}
                  value={editShortCode}
                  onChange={(e) => setEditShortCode(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm font-mono uppercase text-white focus:outline-none focus:ring-2 focus:ring-fort-gold"
                />
              </div>

              <div>
                <label className="block text-xs font-display text-fort-mint/90 uppercase tracking-wider mb-1">
                  Status
                </label>
                <select
                  value={editIsActive}
                  onChange={(e) => setEditIsActive(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-fort-gold"
                >
                  <option value={1}>Active</option>
                  <option value={0}>Inactive (Deactivated)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingOrg(null)}
                  className="px-4 py-2 rounded-xl text-xs font-display text-fort-mint hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSubmitting}
                  className="px-4 py-2 rounded-xl bg-fort-gold hover:bg-fort-gold-light text-slate-950 text-xs font-display font-bold uppercase tracking-wider disabled:opacity-50"
                >
                  {editSubmitting ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Create First Admin */}
      {adminOrg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
          <div className="w-full max-w-md bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-2xl">
            <h3 className="font-heading text-lg font-bold text-white mb-1">
              Add Administrator for {adminOrg.name}
            </h3>
            <p className="text-xs text-fort-mint/70 mb-4 font-body">
              Provision an org administrator account. This user will manage staff and attendance inside{' '}
              <strong className="text-fort-gold">{adminOrg.short_code}</strong>.
            </p>

            {adminError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-200 text-xs">
                {adminError}
              </div>
            )}

            <form onSubmit={handleCreateAdmin} className="space-y-4">
              <div>
                <label className="block text-xs font-display text-fort-mint/90 uppercase tracking-wider mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={adminFullName}
                  onChange={(e) => setAdminFullName(e.target.value)}
                  placeholder="e.g. Pastor John Doe"
                  className="w-full px-3 py-2 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-fort-gold"
                />
              </div>

              <div>
                <label className="block text-xs font-display text-fort-mint/90 uppercase tracking-wider mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@church.org"
                  className="w-full px-3 py-2 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-fort-gold"
                />
              </div>

              <div>
                <label className="block text-xs font-display text-fort-mint/90 uppercase tracking-wider mb-1">
                  Initial Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full px-3 py-2 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-fort-gold"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdminOrg(null)}
                  className="px-4 py-2 rounded-xl text-xs font-display text-fort-mint hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={adminSubmitting}
                  className="px-4 py-2 rounded-xl bg-fort-gold hover:bg-fort-gold-light text-slate-950 text-xs font-display font-bold uppercase tracking-wider disabled:opacity-50"
                >
                  {adminSubmitting ? 'Creating...' : 'Create Administrator'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Superadmin Bulk Staff Deletion */}
      {bulkDeleteOrg && (
        <div
          id="modal-superadmin-bulk-delete-staff"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs overflow-y-auto"
        >
          <div className="w-full max-w-3xl bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-2xl my-8 flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-fort-green-border">
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40 uppercase">
                    Superadmin Bulk Action
                  </span>
                  {organisations.length > 1 ? (
                    <select
                      id="select-superadmin-bulk-org"
                      value={bulkDeleteOrg.id}
                      onChange={(e) => {
                        const found = organisations.find((o) => o.id === e.target.value);
                        if (found) {
                          setBulkDeleteOrg(found);
                          fetchOrgStaff(found);
                        }
                      }}
                      className="px-2.5 py-1 bg-fort-green-deep border border-fort-green-border rounded-lg text-xs font-mono text-fort-gold focus:outline-none focus:ring-1 focus:ring-fort-gold"
                    >
                      {organisations.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} ({o.short_code})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="px-2 py-0.5 rounded font-mono text-[11px] font-bold bg-fort-gold/20 text-fort-gold border border-fort-gold/40">
                      {bulkDeleteOrg.short_code}
                    </span>
                  )}
                </div>
                <h3 className="font-heading text-lg font-bold text-white mt-1.5">
                  Bulk Delete Staff — {bulkDeleteOrg.name}
                </h3>
                <p className="text-xs text-fort-mint/70 font-body mt-0.5">
                  Select multiple staff accounts below to permanently remove them from this organisation.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setBulkDeleteOrg(null)}
                className="p-1.5 rounded-lg text-fort-mint/70 hover:text-white hover:bg-fort-green-deep transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {bulkDeleteError && (
              <div className="mt-4 p-3 rounded-xl bg-rose-950/70 border border-rose-800 text-rose-200 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
                <span>{bulkDeleteError}</span>
              </div>
            )}

            {/* Quick Selection Toolbar & Search */}
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    id="btn-superadmin-select-all-staff"
                    type="button"
                    onClick={selectAllVisibleStaffOnly}
                    className="px-2.5 py-1.5 rounded-lg bg-fort-green-deep hover:bg-fort-green text-fort-cream border border-fort-green-border text-xs font-display font-medium transition cursor-pointer"
                  >
                    Select All Staff ({filteredOrgStaff.filter((s) => s.role === 'staff').length})
                  </button>
                  <button
                    id="btn-superadmin-select-all-users"
                    type="button"
                    onClick={selectAllVisibleUsers}
                    className="px-2.5 py-1.5 rounded-lg bg-fort-green-deep hover:bg-fort-green text-fort-mint hover:text-white border border-fort-green-border text-xs font-display font-medium transition cursor-pointer"
                  >
                    Select All ({filteredOrgStaff.length})
                  </button>
                  <button
                    id="btn-superadmin-select-inactive"
                    type="button"
                    onClick={selectInactiveUsers}
                    className="px-2.5 py-1.5 rounded-lg bg-fort-green-deep hover:bg-fort-green text-fort-mint hover:text-white border border-fort-green-border text-xs font-display font-medium transition cursor-pointer"
                  >
                    Select Deactivated ({filteredOrgStaff.filter((s) => s.is_active === 0).length})
                  </button>
                  <button
                    id="btn-superadmin-select-zero-att"
                    type="button"
                    onClick={selectZeroAttendanceUsers}
                    className="px-2.5 py-1.5 rounded-lg bg-fort-green-deep hover:bg-fort-green text-fort-mint hover:text-white border border-fort-green-border text-xs font-display font-medium transition cursor-pointer"
                  >
                    Zero Attendance ({filteredOrgStaff.filter((s) => s.attendance_count === 0).length})
                  </button>
                  {selectedStaffIds.length > 0 && (
                    <button
                      id="btn-superadmin-clear-selection"
                      type="button"
                      onClick={() => {
                        setSelectedStaffIds([]);
                        setConfirmingBulkDelete(false);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 border border-rose-800/50 text-xs font-display font-medium transition cursor-pointer"
                    >
                      Clear ({selectedStaffIds.length})
                    </button>
                  )}
                </div>

                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-fort-mint/50 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={staffSearch}
                    onChange={(e) => setStaffSearch(e.target.value)}
                    placeholder="Filter staff by name or email..."
                    className="w-full pl-8 pr-3 py-1.5 bg-fort-green-deep border border-fort-green-border rounded-lg text-xs text-white placeholder-fort-mint/40 focus:outline-none focus:ring-1 focus:ring-fort-gold"
                  />
                </div>
              </div>

              {/* Force Delete Option */}
              <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-fort-green-deep/80 border border-fort-green-border cursor-pointer text-xs text-fort-cream">
                <input
                  id="chk-superadmin-force-delete"
                  type="checkbox"
                  checked={forceDeleteAttendance}
                  onChange={(e) => setForceDeleteAttendance(e.target.checked)}
                  className="rounded border-fort-green-border text-rose-500 focus:ring-rose-500"
                />
                <span>
                  <strong className="text-rose-300 font-semibold">Force Delete Mode:</strong> Also delete any associated attendance & leave records for selected staff and automatically re-anchor the integrity chain.
                </span>
              </label>
            </div>

            {/* Staff List */}
            <div className="mt-4 flex-1 overflow-y-auto border border-fort-green-border rounded-xl divide-y divide-fort-green-border bg-fort-green-deep/50 min-h-[220px] max-h-[360px]">
              {staffLoading ? (
                <div className="p-10 text-center text-fort-mint">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto text-fort-gold mb-2" />
                  <p className="text-xs font-display uppercase tracking-wider">Loading staff roster...</p>
                </div>
              ) : filteredOrgStaff.length === 0 ? (
                <div className="p-10 text-center text-xs text-fort-mint/60">
                  No staff members found in this organisation.
                </div>
              ) : (
                filteredOrgStaff.map((member) => {
                  const isSelected = selectedStaffIds.includes(member.id);
                  return (
                    <div
                      key={member.id}
                      onClick={() => toggleStaffSelection(member.id)}
                      className={`p-3 flex items-center justify-between gap-3 cursor-pointer transition ${
                        isSelected ? 'bg-rose-950/30' : 'hover:bg-fort-green-card/60'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-rose-400 flex-shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-fort-mint/40 flex-shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-heading font-bold text-white truncate">
                              {member.full_name}
                            </span>
                            <span
                              className={`text-[10px] font-display font-semibold px-1.5 py-0.5 rounded border ${
                                member.role === 'admin'
                                  ? 'bg-amber-950/60 text-amber-300 border-amber-800/80'
                                  : 'bg-fort-green text-fort-gold border-fort-gold/30'
                              }`}
                            >
                              {member.role.toUpperCase()}
                            </span>
                            <span
                              className={`text-[10px] font-display px-1.5 py-0.5 rounded ${
                                member.is_active === 1
                                  ? 'bg-emerald-950/60 text-emerald-300'
                                  : 'bg-rose-950/60 text-rose-300'
                              }`}
                            >
                              {member.is_active === 1 ? 'Active' : 'Deactivated'}
                            </span>
                          </div>
                          <p className="text-[11px] font-mono text-fort-mint/70 truncate mt-0.5">
                            {member.email}
                          </p>
                        </div>
                      </div>

                      <div className="text-right flex-shrink-0">
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-fort-green-card border border-fort-green-border text-fort-mint">
                          {member.attendance_count} shift{member.attendance_count === 1 ? '' : 's'}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Modal Footer */}
            <div className="mt-4 pt-4 border-t border-fort-green-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-fort-mint/80 font-display">
                Selected: <strong className="text-white font-mono">{selectedStaffIds.length}</strong> of{' '}
                <span className="font-mono">{orgStaff.length}</span> users
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBulkDeleteOrg(null)}
                  className="px-4 py-2 rounded-xl bg-fort-green-deep hover:bg-fort-green text-fort-mint text-xs font-display font-medium transition cursor-pointer"
                >
                  Close
                </button>

                {!confirmingBulkDelete ? (
                  <button
                    id="btn-superadmin-trigger-bulk-delete"
                    type="button"
                    disabled={selectedStaffIds.length === 0 || bulkDeleting}
                    onClick={() => setConfirmingBulkDelete(true)}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-600 text-white text-xs font-display font-bold uppercase tracking-wider shadow-md transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Selected ({selectedStaffIds.length})</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmingBulkDelete(false)}
                      className="px-3 py-2 rounded-xl bg-fort-green-deep text-fort-mint text-xs font-display hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      id="btn-superadmin-confirm-bulk-delete"
                      type="button"
                      disabled={bulkDeleting}
                      onClick={handleExecuteSuperadminBulkDelete}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-display font-bold uppercase tracking-wider shadow-lg animate-pulse cursor-pointer disabled:opacity-50"
                    >
                      {bulkDeleting ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Deleting...</span>
                        </>
                      ) : (
                        <>
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Confirm Permanent Delete ({selectedStaffIds.length})</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
