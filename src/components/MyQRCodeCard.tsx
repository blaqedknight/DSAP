import React, { useState, useEffect } from 'react';
import { QrCode, Download, Printer, Copy, Check, ShieldCheck, Sparkles } from 'lucide-react';
import { generateStaffQRCode, getStaffQRUrl } from '../utils/qr';
import { User, OrganisationBranding } from '../types';

interface MyQRCodeCardProps {
  user: User;
  branding?: OrganisationBranding | null;
}

export const MyQRCodeCard: React.FC<MyQRCodeCardProps> = ({ user, branding }) => {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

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
        console.error('Error generating personal QR', err);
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
    link.download = `saa-my-attendance-qr.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      id="my-staff-qr-card"
      className="bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-xl space-y-4"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-fort-green-border">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-fort-green border border-fort-gold/40 flex items-center justify-center text-fort-gold shadow-sm ring-2 ring-fort-gold/10">
            <QrCode className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-heading font-bold text-white">My Attendance QR Code</h3>
              <span className="text-[10px] font-display font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-fort-green text-fort-gold border border-fort-gold/30">
                Quick Sign-In
              </span>
            </div>
            <p className="text-xs text-fort-mint/70 mt-0.5 font-body">
              Save or print this QR badge for instant sign-in email pre-fill.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto">
          <button
            id="btn-copy-my-qr-link"
            type="button"
            onClick={handleCopyUrl}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-fort-green-deep hover:bg-fort-green text-fort-cream text-xs font-display transition border border-fort-green-border cursor-pointer"
            title="Copy pre-fill URL"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-fort-gold" />}
            <span>{copied ? 'Copied Link' : 'Copy Link'}</span>
          </button>
        </div>
      </div>

      {/* Main Display: QR Box + Instructions */}
      <div className="flex flex-col md:flex-row items-center md:items-stretch gap-6 pt-2">
        {/* White QR Badge Container (Ideal for screenshot/printing) */}
        <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-md flex flex-col items-center justify-between text-center max-w-[240px] w-full flex-shrink-0">
          <div className="pb-1.5 mb-1.5 border-b border-slate-100 w-full text-center flex flex-col items-center">
            {branding?.logo_url ? (
              <img
                src={branding.logo_url}
                alt={branding.organisation_name}
                className="h-8 max-w-[120px] object-contain mb-1"
              />
            ) : null}
            <span id="my-qr-org-name" className="font-heading font-black text-xs uppercase tracking-tight text-slate-900 block">
              {branding?.organisation_name || user.org_name || 'THE FORT CHURCH'}
            </span>
            <span className="font-display text-[9px] font-bold text-slate-500 uppercase tracking-wider block">
              SAA • Staff Attendance App
            </span>
          </div>

          <div className="p-1 flex items-center justify-center">
            {loading ? (
              <div className="w-48 h-48 flex flex-col items-center justify-center text-slate-400 gap-2">
                <div className="w-7 h-7 border-3 border-emerald-800 border-t-transparent rounded-full animate-spin" />
                <span className="text-[11px] font-display">Generating QR...</span>
              </div>
            ) : qrDataUrl ? (
              <img
                id="my-qr-image"
                src={qrDataUrl}
                alt="My Attendance QR Code"
                className="w-48 h-48 object-contain rounded"
              />
            ) : (
              <div className="w-48 h-48 flex items-center justify-center text-rose-500 text-xs">
                QR generation error
              </div>
            )}
          </div>

          {/* Email in plain text beneath it */}
          <div className="mt-2 pt-2 border-t border-slate-100 w-full">
            <p className="font-heading font-bold text-xs text-slate-900 truncate">
              {user.full_name}
            </p>
            <p
              id="my-qr-email-caption"
              className="font-mono text-[11px] font-bold text-slate-800 break-all select-all mt-0.5"
            >
              {user.email}
            </p>
          </div>
        </div>

        {/* Informational & Action Column */}
        <div className="flex-1 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="bg-fort-green-deep rounded-xl p-3.5 border border-fort-green-border space-y-2">
              <div className="flex items-center gap-2 text-fort-gold text-xs font-heading font-semibold">
                <Sparkles className="w-4 h-4" />
                <span>How to use your Personal QR Code</span>
              </div>
              <ul className="text-xs text-fort-cream/90 font-body space-y-1.5 list-disc list-inside">
                <li>
                  Scan this code using any phone camera to open SAA with your email address automatically filled in.
                </li>
                <li>
                  Your password input is immediately focused for quick, seamless sign-in.
                </li>
                <li>
                  Save this card to your photos or print it out to keep at your workstation.
                </li>
              </ul>
            </div>

            <div className="bg-fort-green-deep rounded-xl p-3 border border-fort-green-border flex items-start gap-2.5 text-xs text-fort-mint/80 font-body">
              <ShieldCheck className="w-4 h-4 text-fort-gold flex-shrink-0 mt-0.5" />
              <p>
                <strong>Security Guarantee:</strong> This QR code encodes ONLY your email address. It contains zero passwords, tokens, or session keys. You will always enter your own password and verify church geofence to clock in.
              </p>
            </div>
          </div>

          {/* Buttons: Download & Print */}
          <div className="grid grid-cols-2 gap-3 pt-2">
            <button
              id="btn-download-my-qr"
              type="button"
              onClick={handleDownload}
              disabled={!qrDataUrl}
              className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-fort-green-deep hover:bg-fort-green text-fort-cream text-xs font-display font-semibold border border-fort-green-border transition cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4 text-fort-gold" />
              <span>Download Image</span>
            </button>
            <button
              id="btn-print-my-qr"
              type="button"
              onClick={handlePrint}
              className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 text-xs font-display font-bold transition shadow cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print QR Card</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
