import React, { useState, useEffect, useRef } from 'react';
import { Lock, Mail, Eye, EyeOff, Church, ShieldAlert, ArrowRight, Building2, Building } from 'lucide-react';
import { isValidEmailPattern } from '../utils/qr';
import { OrganisationBranding } from '../types';

interface LoginScreenProps {
  onLoginSuccess: (token: string, user: any) => void;
  onOpenHealth?: () => void;
  initialBranding?: OrganisationBranding | null;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLoginSuccess, initialBranding }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [orgCode, setOrgCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  // Resolved public branding for the login page
  const [branding, setBranding] = useState<OrganisationBranding | null>(initialBranding || null);
  const [hasOrgInUrl, setHasOrgInUrl] = useState(false);

  // CSAA r2.0 & r2.7: Pre-fill via ?org=<code>&email=<address> and load safe public branding
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const orgParam = params.get('org');
      if (orgParam) {
        const cleanOrg = orgParam.trim().toUpperCase();
        setOrgCode(cleanOrg);
        setHasOrgInUrl(true);
        fetchPublicBranding(cleanOrg);
      } else {
        // Safe default branding when no ?org= is supplied
        setBranding(null);
      }

      const emailParam = params.get('email');
      if (emailParam) {
        const trimmed = emailParam.trim();
        if (isValidEmailPattern(trimmed)) {
          setEmail(trimmed);
          setTimeout(() => {
            passwordInputRef.current?.focus();
          }, 50);
        }
      }
    } catch {
      // Benign fallback if URL parsing fails
    }
  }, []);

  const fetchPublicBranding = async (code: string) => {
    if (!code) {
      setBranding(null);
      return;
    }
    try {
      const res = await fetch(`/api/public/branding?org=${encodeURIComponent(code)}`);
      if (res.ok) {
        const data = await res.json();
        setBranding(data);
      }
    } catch {
      // Fail benignly to default
    }
  };

  const handleOrgCodeChange = (val: string) => {
    const upper = val.toUpperCase();
    setOrgCode(upper);
    if (upper.trim().length >= 2) {
      fetchPublicBranding(upper.trim());
    } else if (!hasOrgInUrl && upper.trim().length === 0) {
      setBranding(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const payload: Record<string, any> = {
        email,
        password,
      };
      if (orgCode.trim()) {
        payload.org_code = orgCode.trim().toUpperCase();
      }

      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'ORG_CODE_REQUIRED') {
          throw new Error('Organisation code required. Please enter your Organisation Code (e.g. FORT) to sign in.');
        }
        throw new Error(data.error || 'Login failed. Please verify credentials.');
      }

      onLoginSuccess(data.token, data.user);
    } catch (err: any) {
      if (!navigator.onLine || err.message === 'Failed to fetch' || err.name === 'TypeError') {
        setError('You are offline - actions will need connection');
      } else {
        setError(err.message || 'An unexpected error occurred.');
      }
    } finally {
      setLoading(false);
    }
  };

  // Determine display styling based on resolved branding or safe default
  const isDefaultSAA = (!branding || branding.organisation_name === 'SAA') && orgCode !== 'FORT';
  const orgName = branding?.organisation_name && branding.organisation_name !== 'SAA'
    ? branding.organisation_name
    : (orgCode === 'FORT' ? 'THE FORT CHURCH' : 'STAFF ATTENDANCE APP');
  const logoUrl = branding?.logo_url || null;

  return (
    <div
      id="login-screen-container"
      className="min-h-screen bg-fort-green-deep bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-fort-green-dark/40 via-fort-green-deep to-fort-green-deep flex flex-col justify-center text-fort-cream p-4 sm:p-6"
    >
      <div className="w-full max-w-md mx-auto my-auto py-8">
        {/* Top Branding Card */}
        <div id="login-branding-header" className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-fort-green border-2 border-fort-gold/40 shadow-xl shadow-fort-green-dark/60 text-fort-gold mb-4 ring-4 ring-fort-gold/10 overflow-hidden">
            {logoUrl ? (
              <img
                id="login-organisation-logo"
                src={logoUrl}
                alt={`${orgName} Logo`}
                className="max-h-full max-w-full object-contain p-1"
              />
            ) : (
              <span className="font-heading font-black text-xl tracking-wider text-fort-gold">
                SAA
              </span>
            )}
          </div>

          <h1 id="login-org-name" className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-white uppercase">
            {orgName}
          </h1>

          <p id="login-app-subtitle" className="font-display text-xs text-fort-gold uppercase tracking-widest mt-1.5 font-semibold">
            STAFF ATTENDANCE APP - SAA
          </p>

          {!isDefaultSAA && orgCode && (
            <p className="font-display text-xs text-fort-gold/80 uppercase tracking-widest mt-0.5 font-semibold">
              {orgCode === 'FORT' ? 'THE FORT CHURCH • ORG: FORT' : `ORG: ${orgCode}`}
            </p>
          )}
        </div>

        {/* Login Box */}
        <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-6 sm:p-8 shadow-2xl shadow-black/50">
          <h2 className="font-heading text-xl font-bold text-white mb-1">Sign In</h2>
          <p className="text-xs text-fort-mint/70 mb-6 font-body">
            Enter your registered staff or admin credentials.
          </p>

          {error && (
            <div
              id="login-error-alert"
              className="mb-5 p-3.5 rounded-xl bg-rose-950/60 border border-rose-800/80 text-rose-200 text-xs flex items-start gap-2.5"
            >
              <ShieldAlert className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-org-code"
                className="block text-xs font-display font-medium text-fort-mint/90 mb-1.5 uppercase tracking-wider"
              >
                Organisation Code{' '}
                <span className="text-[10px] text-fort-mint/60 lowercase">
                  (e.g. FORT)
                </span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-fort-gold/70">
                  <Building2 className="w-4 h-4" />
                </div>
                <input
                  id="login-org-code"
                  type="text"
                  maxLength={12}
                  value={orgCode}
                  onChange={(e) => handleOrgCodeChange(e.target.value)}
                  placeholder="e.g. FORT"
                  className="w-full pl-9 pr-3 py-2.5 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm font-mono uppercase text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-fort-gold focus:border-transparent transition"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-display font-medium text-fort-mint/90 mb-1.5 uppercase tracking-wider"
              >
                Email Address
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-fort-gold/70">
                  <Mail className="w-4 h-4" />
                </div>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@church.org"
                  className="w-full pl-9 pr-3 py-2.5 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-fort-gold focus:border-transparent transition"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-display font-medium text-fort-mint/90 mb-1.5 uppercase tracking-wider"
              >
                Password
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-fort-gold/70">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  id="login-password"
                  ref={passwordInputRef}
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full pl-9 pr-10 py-2.5 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-fort-gold focus:border-transparent transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-fort-gold transition cursor-pointer"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              id="btn-submit-login"
              type="submit"
              disabled={loading}
              className="w-full mt-2 flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 font-display font-bold uppercase tracking-wider text-xs shadow-lg shadow-fort-gold/20 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {loading ? (
                <div className="w-5 h-5 border-2 border-slate-950/30 border-t-slate-950 rounded-full animate-spin" />
              ) : (
                <>
                  <span>Sign In</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
