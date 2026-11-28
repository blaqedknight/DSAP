import React, { useState } from 'react';
import { Shield, Check, Loader2, FileCheck } from 'lucide-react';

interface NdpaConsentModalProps {
  onConsentAccepted: (consentAt: string) => void;
  onClose?: () => void;
  canDismiss?: boolean;
}

export const NdpaConsentModal: React.FC<NdpaConsentModalProps> = ({
  onConsentAccepted,
  onClose,
  canDismiss = false,
}) => {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAccept = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/my/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to record consent');
      }
      onConsentAccepted(data.consent_at || new Date().toISOString());
    } catch (err: any) {
      setError(err.message || 'Unable to record consent. Please check your internet connection.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      id="ndpa-consent-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-lg bg-fort-green-card border border-fort-gold/40 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 bg-fort-green-deep border-b border-fort-green-border flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-fort-green flex items-center justify-center text-fort-gold border border-fort-gold/30 flex-shrink-0">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-heading font-bold text-white">
              Data Processing Consent Required
            </h3>
            <p className="text-[11px] text-fort-mint/70 font-body">
              Nigeria Data Protection Act (NDPA) 2023
            </p>
          </div>
        </div>

        {/* Notice content */}
        <div className="p-6 space-y-4 text-xs text-fort-cream font-body leading-relaxed">
          <div className="p-4 rounded-xl bg-fort-green-deep/80 border border-fort-green-border space-y-2">
            <div className="flex items-center gap-2 text-fort-gold font-display font-semibold text-xs">
              <FileCheck className="w-4 h-4" />
              <span>NDPA Statutory Notice</span>
            </div>
            <p className="text-white text-xs leading-relaxed italic">
              &quot;This app records your device location when you clock in or out, to verify you are on
              church grounds. Your attendance record (name, date, times, hours) is visible to
              church administrators and is processed under the Nigeria Data Protection Act 2023 for
              attendance management. By tapping Accept you consent to this processing. You may
              withdraw consent by contacting the church administrator; doing so means you cannot
              clock in with this app.&quot;
            </p>
          </div>

          <div className="text-[11px] text-fort-mint/70 space-y-1">
            <p>• Verification occurs solely during clock-in and clock-out.</p>
            <p>• Your device is not tracked in the background.</p>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-800 text-rose-200 text-xs">
              {error}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="px-6 py-4 bg-fort-green-deep border-t border-fort-green-border flex items-center justify-end gap-3">
          {canDismiss && onClose && (
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-xl text-fort-mint/70 hover:text-white hover:bg-fort-green/40 text-xs font-display font-medium transition cursor-pointer"
            >
              Cancel
            </button>
          )}

          <button
            id="btn-accept-ndpa-consent"
            type="button"
            onClick={handleAccept}
            disabled={submitting}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 font-display font-bold text-xs shadow-md transition cursor-pointer disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Recording Consent...</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4" />
                <span>Accept &amp; Continue</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
