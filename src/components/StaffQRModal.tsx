import React, { useState, useEffect } from 'react';
import { X, QrCode, Download, Printer, Copy, Check, ShieldCheck, ExternalLink } from 'lucide-react';
import { generateStaffQRCode, getStaffQRUrl } from '../utils/qr';
import { User, OrganisationBranding } from '../types';

interface StaffQRModalProps {
  user: User;
  branding?: OrganisationBranding | null;
  onClose: () => void;
}

export const StaffQRModal: React.FC<StaffQRModalProps> = ({ user, branding, onClose }) => {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);

  const orgCode = user.org_short_code || 'FORT';
  const qrUrl = getStaffQRUrl(user.email, orgCode, branding?.canonical_url);

  useEffect(() => {
    let isMounted = true;
    setLoading(true);
    generateStaffQRCode(user.email, orgCode, 260, branding?.canonical_url)
      .then((dataUrl) => {
        if (isMounted) {
          setQrDataUrl(dataUrl);
          setLoading(false);
        }
      })
      .catch((err) => {
        console.error('Failed to generate QR code', err);
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [user.email, orgCode, branding?.canonical_url]);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(qrUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  const handleDownload = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `saa-qr-${user.email.replace(/[^a-zA-Z0-9]/g, '_')}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      id="staff-qr-modal-backdrop"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        id="staff-qr-modal-content"
        className="bg-fort-green-card border border-fort-green-border rounded-2xl max-w-sm w-full p-6 shadow-2xl relative text-fort-cream flex flex-col items-center text-center"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-lg text-fort-mint/60 hover:text-white hover:bg-fort-green transition cursor-pointer"
          title="Close"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header Icon */}
        <div className="w-12 h-12 rounded-xl bg-fort-green border border-fort-gold/40 flex items-center justify-center text-fort-gold mb-3 ring-4 ring-fort-gold/10">
          <QrCode className="w-6 h-6" />
        </div>

        {/* Staff Name & Badge */}
        <div className="mb-4">
          <span className="text-[10px] font-display font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-fort-green border border-fort-gold/30 text-fort-gold">
            Staff Attendance QR
          </span>
          <h3 id="staff-qr-name" className="text-lg font-heading font-bold text-white mt-1.5 leading-snug">
            {user.full_name}
          </h3>
        </div>

        {/* Printable/Display QR Card */}
        <div className="w-full bg-white p-4 rounded-2xl shadow-inner border border-slate-200 flex flex-col items-center">
          <div className="pb-2 mb-2 border-b border-slate-100 w-full text-center flex flex-col items-center">
            {branding?.logo_url ? (
              <img
                src={branding.logo_url}
                alt={branding.organisation_name}
                className="h-8 max-w-[140px] object-contain mb-1"
              />
            ) : null}
            <span id="staff-qr-org-name" className="font-heading font-black text-xs uppercase tracking-tight text-slate-900 block">
              {branding?.organisation_name || user.org_name || 'THE FORT CHURCH'}
            </span>
            <span className="font-display text-[9px] font-bold text-slate-500 uppercase tracking-wider block">
              SAA • Attendance Sign-In Pass
            </span>
          </div>

          {loading ? (
            <div className="w-56 h-56 flex flex-col items-center justify-center text-slate-400 gap-2">
              <div className="w-8 h-8 border-3 border-emerald-800 border-t-transparent rounded-full animate-spin" />
              <span className="text-xs font-display">Generating QR...</span>
            </div>
          ) : qrDataUrl ? (
            <img
              id="staff-qr-image"
              src={qrDataUrl}
              alt={`Attendance QR code for ${user.full_name}`}
              className="w-56 h-56 object-contain rounded-lg"
            />
          ) : (
            <div className="w-56 h-56 flex items-center justify-center text-rose-500 text-xs">
              Failed to load QR code
            </div>
          )}

          {/* Email in plain text beneath it */}
          <div className="mt-3 pt-2.5 border-t border-slate-100 w-full text-center">
            <p className="text-[10px] uppercase font-display font-bold tracking-wider text-slate-500">
              Staff Email Address
            </p>
            <p id="staff-qr-email" className="font-mono text-xs font-bold text-slate-900 break-all select-all mt-0.5">
              {user.email}
            </p>
          </div>
        </div>

        {/* Security explanation */}
        <div className="mt-3 flex items-start gap-1.5 text-left bg-fort-green-deep p-2.5 rounded-xl border border-fort-green-border text-[11px] text-fort-mint/80 font-body">
          <ShieldCheck className="w-4 h-4 text-fort-gold flex-shrink-0 mt-0.5" />
          <p>
            Encodes email only for instant login pre-fill. Password entry and GPS geofence clocking are still strictly required.
          </p>
        </div>

        {/* Encoded URL Preview */}
        <div className="mt-3 w-full text-left">
          <div className="flex items-center justify-between text-[10px] text-fort-mint/60 mb-1 font-display">
            <span>Encoded Target URL</span>
            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex items-center gap-1 text-fort-gold hover:underline cursor-pointer"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <p
            id="staff-qr-raw-url"
            className="font-mono text-[10px] bg-fort-green-deep text-fort-mint/80 p-2 rounded-lg border border-fort-green-border truncate select-all"
            title={qrUrl}
          >
            {qrUrl}
          </p>
        </div>

        {/* Actions */}
        <div className="mt-4 grid grid-cols-2 gap-2 w-full">
          <button
            type="button"
            onClick={handleDownload}
            disabled={!qrDataUrl}
            className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-fort-green-deep hover:bg-fort-green text-fort-cream text-xs font-display font-medium border border-fort-green-border transition cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-fort-gold" />
            <span>Download</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 text-xs font-display font-bold transition shadow cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Card</span>
          </button>
        </div>
      </div>
    </div>
  );
};
