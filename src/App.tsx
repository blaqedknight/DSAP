import React, { useState, useEffect } from 'react';
import { User } from './types';
import { usePWA } from './hooks/usePWA';
import { Header } from './components/Header';
import { LoginScreen } from './components/LoginScreen';
import { StaffManagement } from './components/StaffManagement';
import { ChurchLocation } from './components/ChurchLocation';
import { StaffPortal } from './components/StaffPortal';
import { AdminDashboard } from './components/AdminDashboard';
import { AdminAttendance } from './components/AdminAttendance';
import { AdminReports } from './components/AdminReports';
import { AdminLeaveManagement } from './components/AdminLeaveManagement';
import { SuperadminConsole } from './components/SuperadminConsole';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { HealthPlateModal } from './components/HealthPlateModal';
import { PrivacyModal } from './components/PrivacyModal';
import {
  LayoutDashboard,
  Users,
  MapPin,
  ClipboardList,
  FileSpreadsheet,
  CalendarDays,
  Shield,
  WifiOff,
  Loader2,
} from 'lucide-react';
import { AdminFaceSettings } from './components/AdminFaceSettings';
import { AdminIntegrityDashboard } from './components/AdminIntegrityDashboard';
import { AdminPayrollExports } from './components/AdminPayrollExports';
import { AdminOfflineReview } from './components/AdminOfflineReview';
import { AdminBrandingSettings } from './components/AdminBrandingSettings';
import { ShieldCheck, Receipt, Clock, Palette } from 'lucide-react';
import { OrganisationBranding } from './types';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [branding, setBranding] = useState<OrganisationBranding | null>(null);

  // Admin view tab
  const [adminTab, setAdminTab] = useState<
    'dashboard' | 'staff' | 'location' | 'attendance' | 'reports' | 'leave' | 'face' | 'integrity' | 'payroll' | 'offline' | 'branding'
  >('dashboard');

  // Modals
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [showHealthPlate, setShowHealthPlate] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);

  const { canInstall, isOnline, promptInstall } = usePWA();

  // Restore session on mount
  useEffect(() => {
    const storedToken = localStorage.getItem('csaa_token');
    if (!storedToken) {
      setLoading(false);
      return;
    }

    fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${storedToken}` },
    })
      .then((res) => {
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) throw new Error('Session invalid');
          throw new Error('Network error');
        }
        return res.json();
      })
      .then((data) => {
        setToken(storedToken);
        setUser(data.user);
        try {
          localStorage.setItem('csaa_cached_user', JSON.stringify(data.user));
        } catch {}
      })
      .catch((err) => {
        if (!navigator.onLine || err.message === 'Network error' || err.name === 'TypeError') {
          const cached = localStorage.getItem('csaa_cached_user');
          if (cached) {
            try {
              setUser(JSON.parse(cached));
              setToken(storedToken);
              return;
            } catch {}
          }
        }
        localStorage.removeItem('csaa_token');
        localStorage.removeItem('csaa_cached_user');
        setToken(null);
        setUser(null);
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  // Fetch organisation branding on URL ?org= or user org_short_code
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const orgQuery = params.get('org') || user?.org_short_code || '';
    if (orgQuery) {
      fetch(`/api/public/branding?org=${encodeURIComponent(orgQuery)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data: OrganisationBranding | null) => {
          if (data) {
            setBranding(data);
          }
        })
        .catch(() => {});
    }
  }, [user?.org_short_code]);

  // Apply preset CSS variables to document root when branding changes
  useEffect(() => {
    if (branding?.preset && branding.branding_enabled) {
      const root = document.documentElement;
      const p = branding.preset;
      root.style.setProperty('--color-fort-green-deep', p.page_bg);
      root.style.setProperty('--color-fort-green-card', p.card_bg);
      root.style.setProperty('--color-fort-green-border', p.card_border);
      root.style.setProperty('--color-fort-gold', p.accent);
      root.style.setProperty('--color-fort-cream', p.body_text);
    }
  }, [branding]);

  const handleLoginSuccess = (newToken: string, newUser: User) => {
    localStorage.setItem('csaa_token', newToken);
    try {
      localStorage.setItem('csaa_cached_user', JSON.stringify(newUser));
    } catch {}
    setToken(newToken);
    setUser(newUser);
  };

  const handleLogout = async () => {
    try {
      if (token) {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    } catch {
      // ignore
    } finally {
      localStorage.removeItem('csaa_token');
      localStorage.removeItem('csaa_cached_user');
      setToken(null);
      setUser(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-fort-green-deep flex flex-col items-center justify-center text-fort-mint">
        <Loader2 className="w-8 h-8 animate-spin text-fort-gold mb-3" />
        <p className="text-xs font-display tracking-wider uppercase text-fort-gold">Checking SAA session...</p>
      </div>
    );
  }

  // If unauthenticated, render login view
  if (!user || !token) {
    return (
      <>
        {!isOnline && (
          <div
            id="offline-banner-login"
            className="bg-amber-500 text-slate-950 px-4 py-2 text-xs font-display font-bold flex items-center justify-center gap-2 sticky top-0 z-50 shadow-md"
          >
            <WifiOff className="w-4 h-4" />
            <span>You are offline - actions will need connection</span>
          </div>
        )}
        <LoginScreen
          onLoginSuccess={handleLoginSuccess}
          initialBranding={branding}
          onOpenHealth={() => setShowHealthPlate(true)}
        />
        {showHealthPlate && (
          <HealthPlateModal onClose={() => setShowHealthPlate(false)} />
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-fort-green-deep text-fort-cream flex flex-col">
      {/* Sticky Main Header */}
      <Header
        user={user}
        branding={branding}
        onLogout={handleLogout}
        onOpenChangePassword={() => setShowChangePassword(true)}
        onOpenHealth={() => setShowHealthPlate(true)}
        canInstall={canInstall}
        onInstall={promptInstall}
      />

      {/* Offline Connectivity Warning */}
      {!isOnline && (
        <div
          id="offline-banner"
          className="bg-amber-500 text-slate-950 px-4 py-2 text-xs font-display font-bold flex items-center justify-center gap-2 sticky top-0 z-40 shadow-md"
        >
          <WifiOff className="w-4 h-4" />
          <span>You are offline - actions will need connection</span>
        </div>
      )}

      {/* Main Container */}
      <main className="flex-1 max-w-5xl w-full mx-auto p-4 sm:p-6 md:p-8">
        {user.role === 'superadmin' ? (
          <SuperadminConsole token={token} />
        ) : user.role === 'admin' ? (
          <div>
            {/* Admin Section Tabs */}
            <div className="flex items-center gap-1.5 p-1.5 bg-fort-green-card border border-fort-green-border rounded-xl mb-6 max-w-2xl overflow-x-auto shadow-md">
              <button
                id="tab-dashboard"
                type="button"
                onClick={() => setAdminTab('dashboard')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-display font-semibold transition whitespace-nowrap ${
                  adminTab === 'dashboard'
                    ? 'bg-fort-green text-fort-gold border border-fort-gold/40 shadow-sm'
                    : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
                }`}
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                <span>Dashboard</span>
              </button>

              <button
                id="tab-staff-management"
                type="button"
                onClick={() => setAdminTab('staff')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-display font-semibold transition whitespace-nowrap ${
                  adminTab === 'staff'
                    ? 'bg-fort-green text-fort-gold border border-fort-gold/40 shadow-sm'
                    : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Staff</span>
              </button>

              <button
                id="tab-church-location"
                type="button"
                onClick={() => setAdminTab('location')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-display font-semibold transition whitespace-nowrap ${
                  adminTab === 'location'
                    ? 'bg-fort-green text-fort-gold border border-fort-gold/40 shadow-sm'
                    : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Church Location</span>
              </button>

              <button
                id="tab-attendance-log"
                type="button"
                onClick={() => setAdminTab('attendance')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-display font-semibold transition whitespace-nowrap ${
                  adminTab === 'attendance'
                    ? 'bg-fort-green text-fort-gold border border-fort-gold/40 shadow-sm'
                    : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>Attendance</span>
              </button>

              <button
                id="tab-reports"
                type="button"
                onClick={() => setAdminTab('reports')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-display font-semibold transition whitespace-nowrap ${
                  adminTab === 'reports'
                    ? 'bg-fort-green text-fort-gold border border-fort-gold/40 shadow-sm'
                    : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Reports</span>
              </button>

              <button
                id="tab-leave"
                type="button"
                onClick={() => setAdminTab('leave')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-display font-semibold transition whitespace-nowrap ${
                  adminTab === 'leave'
                    ? 'bg-fort-green text-fort-gold border border-fort-gold/40 shadow-sm'
                    : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
                }`}
              >
                <CalendarDays className="w-3.5 h-3.5" />
                <span>Leave</span>
              </button>

              <button
                id="tab-face-settings"
                type="button"
                onClick={() => setAdminTab('face')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-display font-semibold transition whitespace-nowrap ${
                  adminTab === 'face'
                    ? 'bg-fort-green text-fort-gold border border-fort-gold/40 shadow-sm'
                    : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
                }`}
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Face Verification</span>
              </button>

              <button
                id="tab-trust-integrity"
                type="button"
                onClick={() => setAdminTab('integrity')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-display font-semibold transition whitespace-nowrap ${
                  adminTab === 'integrity'
                    ? 'bg-fort-green text-fort-gold border border-fort-gold/40 shadow-sm'
                    : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>Trust & Integrity</span>
              </button>

              <button
                id="tab-payroll-exports"
                type="button"
                onClick={() => setAdminTab('payroll')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-display font-semibold transition whitespace-nowrap ${
                  adminTab === 'payroll'
                    ? 'bg-fort-green text-fort-gold border border-fort-gold/40 shadow-sm'
                    : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
                }`}
              >
                <Receipt className="w-3.5 h-3.5 text-fort-gold" />
                <span>Payroll & Exports</span>
              </button>

              <button
                id="tab-offline-review"
                type="button"
                onClick={() => setAdminTab('offline')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-display font-semibold transition whitespace-nowrap ${
                  adminTab === 'offline'
                    ? 'bg-fort-green text-fort-gold border border-fort-gold/40 shadow-sm'
                    : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
                }`}
              >
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                <span>Offline Review</span>
              </button>

              <button
                id="tab-branding-settings"
                type="button"
                onClick={() => setAdminTab('branding')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-display font-semibold transition whitespace-nowrap ${
                  adminTab === 'branding'
                    ? 'bg-fort-green text-fort-gold border border-fort-gold/40 shadow-sm'
                    : 'text-fort-mint/70 hover:text-white hover:bg-fort-green-deep/50'
                }`}
              >
                <Palette className="w-3.5 h-3.5 text-fort-gold" />
                <span>Branding</span>
              </button>
            </div>

            {/* Admin Active Tab Content */}
            {adminTab === 'dashboard' ? (
              <AdminDashboard token={token} />
            ) : adminTab === 'staff' ? (
              <StaffManagement token={token} currentUserId={user.id} branding={branding} />
            ) : adminTab === 'location' ? (
              <ChurchLocation token={token} />
            ) : adminTab === 'attendance' ? (
              <AdminAttendance token={token} />
            ) : adminTab === 'reports' ? (
              <AdminReports token={token} />
            ) : adminTab === 'leave' ? (
              <AdminLeaveManagement token={token} />
            ) : adminTab === 'face' ? (
              <AdminFaceSettings />
            ) : adminTab === 'integrity' ? (
              <AdminIntegrityDashboard />
            ) : adminTab === 'payroll' ? (
              <AdminPayrollExports />
            ) : adminTab === 'offline' ? (
              <AdminOfflineReview />
            ) : (
              <AdminBrandingSettings
                token={token}
                onBrandingUpdated={(newBranding) => setBranding(newBranding)}
              />
            )}
          </div>
        ) : (
          /* Staff Portal View */
          <StaffPortal
            user={user}
            branding={branding}
            onOpenChangePassword={() => setShowChangePassword(true)}
          />
        )}
      </main>

      {/* Modals */}
      {showChangePassword && (
        <ChangePasswordModal
          token={token}
          onClose={() => setShowChangePassword(false)}
        />
      )}

      {showHealthPlate && (
        <HealthPlateModal onClose={() => setShowHealthPlate(false)} />
      )}

      {showPrivacyModal && (
        <PrivacyModal onClose={() => setShowPrivacyModal(false)} />
      )}

      <footer className="border-t border-fort-green-border/60 py-4 px-4 text-center text-xs font-display text-fort-mint/60 flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4">
        {(user.role === 'admin' || user.role === 'superadmin') && (
          <span id="admin-global-footer-round">SAA • r2.8-2026-10-05</span>
        )}
        <button
          type="button"
          onClick={() => setShowPrivacyModal(true)}
          className="text-fort-gold/80 hover:text-fort-gold underline underline-offset-2 transition cursor-pointer"
        >
          NDPA Privacy Notice
        </button>
      </footer>
    </div>
  );
}
