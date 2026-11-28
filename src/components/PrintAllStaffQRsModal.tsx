import React, { useState, useEffect } from 'react';
import { X, Printer, QrCode, Shield, Check, AlertCircle } from 'lucide-react';
import { generateStaffQRCode, getStaffQRUrl } from '../utils/qr';
import { User, OrganisationBranding } from '../types';

interface PrintAllStaffQRsModalProps {
  users: User[];
  branding?: OrganisationBranding | null;
  onClose: () => void;
}

interface StaffQRItem {
  id: string;
  name: string;
  email: string;
  qrDataUrl: string;
  url: string;
}

export const PrintAllStaffQRsModal: React.FC<PrintAllStaffQRsModalProps> = ({ users, branding, onClose }) => {
  const [items, setItems] = useState<StaffQRItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Filter ONLY active staff
  const activeStaff = users.filter((u) => u.is_active === 1);

  useEffect(() => {
    let isMounted = true;
    setLoading(true);

    const generateAll = async () => {
      const generated: StaffQRItem[] = [];
      for (const staff of activeStaff) {
        try {
          const orgCode = staff.org_short_code || 'FORT';
          const qrDataUrl = await generateStaffQRCode(staff.email, orgCode, 220, branding?.canonical_url);
          generated.push({
            id: staff.id,
            name: staff.full_name,
            email: staff.email,
            qrDataUrl,
            url: getStaffQRUrl(staff.email, orgCode, branding?.canonical_url),
          });
        } catch (err) {
          console.error(`Failed to generate QR for ${staff.email}`, err);
        }
      }
      if (isMounted) {
        setItems(generated);
        setLoading(false);
      }
    };

    generateAll();

    return () => {
      isMounted = false;
    };
  }, [users, branding?.canonical_url]);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      id="print-all-qrs-modal"
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex flex-col items-center justify-start p-2 sm:p-6 overflow-y-auto print:p-0 print:bg-white print:static print:overflow-visible"
    >
      {/* Top Action Bar (Hidden when printing) */}
      <div className="w-full max-w-5xl bg-fort-green-card border border-fort-green-border rounded-2xl p-4 mb-4 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-2xl print:hidden text-fort-cream">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-fort-green border border-fort-gold/40 flex items-center justify-center text-fort-gold">
            <Printer className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-heading font-bold text-white">
              Print All Active Staff QR Cards
            </h2>
            <p className="text-xs text-fort-mint/70 font-body">
              Listing {items.length} active staff members • Formatted for paper printout
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            id="btn-trigger-print-all"
            type="button"
            onClick={handlePrint}
            disabled={loading || items.length === 0}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 font-display font-bold text-xs shadow-lg transition cursor-pointer disabled:opacity-50"
          >
            <Printer className="w-4 h-4" />
            <span>Print {items.length} QR Cards</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-2.5 rounded-xl bg-fort-green-deep hover:bg-fort-green text-fort-mint hover:text-white transition border border-fort-green-border cursor-pointer"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Printable Sheet Container */}
      <div className="w-full max-w-5xl bg-white text-slate-900 rounded-2xl p-6 sm:p-8 shadow-2xl print:shadow-none print:p-0 print:w-full print:max-w-none print:rounded-none">
        {/* Printable Header */}
        <div className="border-b-2 border-slate-900 pb-4 mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {branding?.logo_url ? (
              <img
                src={branding.logo_url}
                alt={branding.organisation_name}
                className="h-10 max-w-[120px] object-contain rounded"
              />
            ) : null}
            <div>
              <h1 id="print-sheet-org-name" className="font-heading text-xl sm:text-2xl font-black tracking-tight text-slate-950 uppercase">
                {branding?.organisation_name || 'STAFF ATTENDANCE APP'}
              </h1>
              <p className="text-xs font-display font-semibold uppercase tracking-wider text-slate-700 mt-0.5">
                Staff Attendance App (SAA) • Staff QR Badges
              </p>
            </div>
          </div>
          <div className="text-right text-[11px] font-mono text-slate-600">
            <span>{items.length} Active Staff</span>
            <div className="text-[10px] text-slate-500 uppercase tracking-wider">Email Pre-fill Only</div>
          </div>
        </div>

        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center text-slate-500 gap-3">
            <div className="w-10 h-10 border-4 border-slate-300 border-t-slate-800 rounded-full animate-spin" />
            <p className="text-xs font-display font-semibold tracking-wider uppercase">
              Generating {activeStaff.length} QR codes client-side...
            </p>
          </div>
        ) : items.length === 0 ? (
          <div className="py-12 text-center text-slate-500 text-xs italic">
            No active staff members found to print.
          </div>
        ) : (
          /* Printable Grid: 2 columns on paper / small screens, 3 columns on wide */
          <div
            id="printable-staff-qr-grid"
            className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5 print:grid-cols-3 print:gap-4"
          >
            {items.map((item, idx) => (
              <div
                key={item.id}
                id={`print-qr-block-${item.id}`}
                className="border-2 border-slate-300 rounded-xl p-4 flex flex-col items-center justify-between text-center bg-white shadow-sm print:shadow-none print:border-slate-800 print:break-inside-avoid"
              >
                {/* Header */}
                <div className="w-full pb-2 mb-2 border-b border-slate-100 flex items-center justify-between">
                  <span className="text-[9px] font-mono uppercase font-bold text-slate-400">
                    SAA #{idx + 1}
                  </span>
                  <span className="text-[9px] font-display font-bold text-emerald-800 uppercase tracking-wider px-1.5 py-0.5 bg-emerald-50 rounded">
                    Active
                  </span>
                </div>

                {/* Staff Name */}
                <h3 className="font-heading font-bold text-sm text-slate-950 line-clamp-1 mb-2">
                  {item.name}
                </h3>

                {/* QR Code */}
                <div className="p-2 bg-slate-50 border border-slate-200 rounded-lg">
                  <img
                    src={item.qrDataUrl}
                    alt={`QR for ${item.name}`}
                    className="w-40 h-40 object-contain"
                  />
                </div>

                {/* Plain text email beneath QR */}
                <div className="mt-2.5 pt-2 border-t border-slate-100 w-full">
                  <p className="font-mono text-xs font-bold text-slate-900 break-all select-all">
                    {item.email}
                  </p>
                  <p className="text-[9px] font-display uppercase tracking-widest text-slate-500 mt-1">
                    Scan to pre-fill email on SAA
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Printable Footer */}
        <div className="mt-8 pt-4 border-t border-slate-300 text-center text-[10px] text-slate-500 font-display flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>{branding?.organisation_name || 'Staff Attendance App'} • SAA</span>
          <span>Security Notice: QR codes encode email addresses only. Passwords and GPS geofence remain strictly required.</span>
        </div>
      </div>
    </div>
  );
};
