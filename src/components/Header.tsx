import React, { useState, useEffect } from 'react';
import { LogOut, KeyRound, Activity, Download, Clock, ShieldCheck, User as UserIcon } from 'lucide-react';
import { User, HealthResponse, OrganisationBranding } from '../types';
import { getCurrentLagosTimeString } from '../utils/date';

interface HeaderProps {
  user: User;
  branding?: OrganisationBranding | null;
  onLogout: () => void;
  onOpenChangePassword: () => void;
  onOpenHealth: () => void;
  canInstall: boolean;
  onInstall: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  user,
  branding,
  onLogout,
  onOpenChangePassword,
  onOpenHealth,
  canInstall,
  onInstall,
}) => {
  const [lagosTime, setLagosTime] = useState(getCurrentLagosTimeString());

  useEffect(() => {
    const timer = setInterval(() => {
      setLagosTime(getCurrentLagosTimeString());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const orgDisplayName = branding?.organisation_name || user.org_name || 'Staff Attendance';

  return (
    <header id="saa-main-header" className="sticky top-0 z-30 bg-fort-green-deep/95 backdrop-blur border-b border-fort-green-border text-white shadow-md">
      <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
        {/* Brand & App Info */}
        <div className="flex items-center gap-3">
          <div
            id="header-logo-container"
            className="h-10 w-10 rounded-xl bg-fort-green border border-fort-gold/40 flex items-center justify-center font-display font-bold text-fort-gold shadow-sm ring-1 ring-fort-gold/20 overflow-hidden"
          >
            {branding?.logo_url ? (
              <img
                id="header-organisation-logo"
                src={branding.logo_url}
                alt={orgDisplayName}
                className="h-full w-full object-contain p-0.5"
              />
            ) : (
              <span id="header-default-avatar">SA</span>
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-heading text-lg font-bold text-white tracking-tight leading-none">SAA</h1>
              {user.role === 'superadmin' ? (
                <span id="header-superadmin-badge" className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-400/20 text-amber-300 border border-amber-400/40 uppercase">
                  Superadmin
                </span>
              ) : user.org_short_code ? (
                <span id="header-org-badge" className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-fort-gold/20 text-fort-gold border border-fort-gold/40 uppercase">
                  {user.org_short_code}
                </span>
              ) : null}
            </div>
            <p id="header-org-name" className="font-display text-[11px] text-fort-gold-light/90 mt-0.5 tracking-wide">
              {orgDisplayName}
            </p>
          </div>
        </div>

        {/* Action Controls & User Meta */}
        <div className="flex items-center gap-2">
          {/* Lagos Live Clock */}
          <div
            id="lagos-clock-badge"
            className="hidden sm:flex items-center gap-1.5 bg-fort-green-card px-2.5 py-1 rounded-lg border border-fort-green-border text-xs font-mono text-fort-mint"
            title="Current Time in Africa/Lagos (UTC+1)"
          >
            <Clock className="w-3.5 h-3.5 text-fort-gold" />
            <span>{lagosTime || '00:00:00'} WAT</span>
          </div>

          {/* Health Check Button */}
          <button
            id="btn-open-health-plate"
            onClick={onOpenHealth}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-fort-green-card hover:bg-fort-green-card-hover text-fort-mint text-xs font-display font-medium transition border border-fort-green-border"
            title="System Health & Telemetry"
          >
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden md:inline">Health</span>
          </button>

          {/* In-app PWA install button */}
          {canInstall && (
            <button
              id="btn-install-pwa"
              onClick={onInstall}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-fort-gold hover:bg-fort-gold-light text-slate-950 text-xs font-display font-bold tracking-wider uppercase shadow-sm transition"
              title="Install SAA App"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Install</span>
            </button>
          )}

          {/* Change Password */}
          <button
            id="btn-open-change-password"
            onClick={onOpenChangePassword}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-fort-green-card hover:bg-fort-green-card-hover text-fort-mint text-xs font-display font-medium transition border border-fort-green-border"
            title="Change My Password"
          >
            <KeyRound className="w-3.5 h-3.5 text-fort-gold" />
            <span className="hidden md:inline">Password</span>
          </button>

          {/* Logout */}
          <button
            id="btn-logout"
            onClick={onLogout}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 hover:text-white text-xs font-display font-medium transition border border-rose-900/40"
            title="Logout"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </div>
    </header>
  );
};
