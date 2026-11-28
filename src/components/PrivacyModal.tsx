import React from 'react';
import { Shield, MapPin, Eye, Clock, X, Lock, FileCheck } from 'lucide-react';

interface PrivacyModalProps {
  onClose: () => void;
}

export const PrivacyModal: React.FC<PrivacyModalProps> = ({ onClose }) => {
  return (
    <div
      id="privacy-policy-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-xl max-h-[90vh] flex flex-col bg-fort-green-card border border-fort-green-border rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-fort-green-border bg-fort-green-deep">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-fort-green flex items-center justify-center text-fort-gold border border-fort-gold/20">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-heading font-bold text-white">NDPA Privacy Notice</h3>
              <p className="text-[11px] text-fort-mint/60 font-body">
                Nigeria Data Protection Act 2023 Compliance
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-fort-mint/60 hover:text-white hover:bg-fort-green/50 transition cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-4 text-xs text-fort-cream font-body leading-relaxed">
          {/* Official Verbatim Notice Box */}
          <div className="p-4 rounded-xl bg-fort-green/40 border border-fort-gold/30 text-white space-y-2">
            <div className="flex items-center gap-2 text-fort-gold font-display font-semibold text-xs">
              <FileCheck className="w-4 h-4" />
              <span>Official NDPA Notice</span>
            </div>
            <p className="text-xs text-fort-cream/90 italic leading-relaxed">
              &quot;This app records your device location when you clock in or out, to verify you are
              on church grounds. Your attendance record (name, date, times, hours) is visible to
              church administrators and is processed under the Nigeria Data Protection Act 2023 for
              attendance management. By tapping Accept you consent to this processing. You may
              withdraw consent by contacting the church administrator; doing so means you cannot
              clock in with this app.&quot;
            </p>
          </div>

          {/* Privacy & Safeguard Pillars */}
          <div className="space-y-3 pt-2">
            <div className="p-3.5 rounded-xl bg-fort-green-deep border border-fort-green-border flex items-start gap-3">
              <MapPin className="w-4 h-4 text-fort-gold flex-shrink-0 mt-0.5" />
              <div>
                <h4 className="font-heading font-semibold text-white text-xs">
                  Foreground Active-Shift Verification Only
                </h4>
                <p className="text-[11px] text-fort-mint/80 mt-0.5">
                  Location checking is active <strong>only</strong> while an active shift is in progress
                  and the staff attendance screen is open in the foreground. The app does not track your location
                  before clock-in, after clock-out, in the background, when the browser is closed, or when the phone is locked.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-fort-green-deep border border-fort-green-border flex items-start gap-3">
              <Eye className="w-4 h-4 text-fort-gold flex-shrink-0 mt-0.5" />
              <div>
                <h4 className="font-heading font-semibold text-white text-xs">
                  Who Accesses Your Data
                </h4>
                <p className="text-[11px] text-fort-mint/80 mt-0.5">
                  Only designated church administrators have access to your attendance logs (name,
                  work date, shift start/end times, and total duty hours) for workforce planning and
                  reporting.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-fort-green-deep border border-fort-green-border flex items-start gap-3">
              <Clock className="w-4 h-4 text-fort-gold flex-shrink-0 mt-0.5" />
              <div>
                <h4 className="font-heading font-semibold text-white text-xs">
                  Data Retention Policy (v1)
                </h4>
                <p className="text-[11px] text-fort-mint/80 mt-0.5">
                  Attendance logs are retained securely until audited or archived according to church
                  administrative records policy. Staff members may inspect their own attendance
                  history at any time via the staff portal.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-fort-green-deep border border-fort-green-border flex items-start gap-3">
              <Lock className="w-4 h-4 text-fort-gold flex-shrink-0 mt-0.5" />
              <div>
                <h4 className="font-heading font-semibold text-white text-xs">
                  Consent Withdrawal
                </h4>
                <p className="text-[11px] text-fort-mint/80 mt-0.5">
                  Under the Nigeria Data Protection Act 2023, you have the right to withdraw your
                  consent at any time by notifying the church administration. Withdrawing consent
                  prevents further automated mobile clock-ins.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-fort-green-border bg-fort-green-deep flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 font-display font-semibold text-xs transition cursor-pointer"
          >
            Understood
          </button>
        </div>
      </div>
    </div>
  );
};
