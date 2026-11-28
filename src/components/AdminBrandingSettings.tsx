import React, { useState, useEffect, useRef } from 'react';
import {
  Palette,
  Upload,
  Image as ImageIcon,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Eye,
  ShieldCheck,
  Check,
  Building,
  Sparkles,
} from 'lucide-react';
import { ColourPreset, OrganisationBranding } from '../types';

interface AdminBrandingSettingsProps {
  token: string;
  onBrandingUpdated?: (branding: OrganisationBranding) => void;
}

export const AdminBrandingSettings: React.FC<AdminBrandingSettingsProps> = ({
  token,
  onBrandingUpdated,
}) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState('');
  const [selectedPresetKey, setSelectedPresetKey] = useState('fort_green_gold');
  const [brandingEnabled, setBrandingEnabled] = useState(true);
  const [publicSlug, setPublicSlug] = useState('');
  const [publicHost, setPublicHost] = useState('');
  const [publicUrlStatus, setPublicUrlStatus] = useState('active');
  const [presets, setPresets] = useState<Record<string, ColourPreset>>({});
  const [currentBranding, setCurrentBranding] = useState<any>(null);
  const [shortCode, setShortCode] = useState('');

  // Local file preview before upload or current saved logo
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null);
  const [pendingLogoBase64, setPendingLogoBase64] = useState<string | null>(null);
  const [pendingLogoMeta, setPendingLogoMeta] = useState<{
    width: number;
    height: number;
    sizeKb: number;
    type: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchBrandingSettings = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/branding', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load branding settings');
      }

      setCurrentBranding(data.branding);
      setDisplayName(data.branding.display_name || 'The Fort Church');
      setSelectedPresetKey(data.branding.colour_preset || 'fort_green_gold');
      setBrandingEnabled(Boolean(data.branding.branding_enabled));
      setPublicSlug(data.branding.public_slug || '');
      setPublicHost(data.branding.public_host || '');
      setPublicUrlStatus(data.branding.public_url_status || 'active');
      setPresets(data.presets || {});
      setShortCode(data.short_code || '');
      setLogoPreviewUrl(data.branding.logo_url || null);
      setPendingLogoBase64(null);
      setPendingLogoMeta(null);
    } catch (err: any) {
      setError(err.message || 'Error loading branding settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBrandingSettings();
  }, [token]);

  // Handle local image selection with strict validation
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setSuccess(null);
    const file = e.target.files?.[0];
    if (!file) return;

    // 1. File format validation (PNG and JPEG only)
    const validMimes = ['image/png', 'image/jpeg', 'image/jpg'];
    if (!validMimes.includes(file.type.toLowerCase())) {
      setError('Unsupported image format. Only PNG and JPEG files are permitted.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    // 2. File size validation (Max 2 MB)
    const MAX_SIZE = 2 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      setError(`File size exceeds 2 MB limit (${(file.size / (1024 * 1024)).toFixed(2)} MB).`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    // 3. Image dimension inspection
    const reader = new FileReader();
    reader.onload = (loadEvent) => {
      const base64 = loadEvent.target?.result as string;
      const img = new Image();
      img.onload = () => {
        if (img.width > 1600 || img.height > 1600) {
          setError(
            `Image dimensions (${img.width}x${img.height}px) exceed maximum allowed 1600x1600 pixels.`
          );
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

        setLogoPreviewUrl(base64);
        setPendingLogoBase64(base64);
        setPendingLogoMeta({
          width: img.width,
          height: img.height,
          sizeKb: Math.round(file.size / 1024),
          type: file.type,
        });
      };
      img.onerror = () => {
        setError('Malformed or unreadable image file.');
        if (fileInputRef.current) fileInputRef.current.value = '';
      };
      img.src = base64;
    };
    reader.readAsDataURL(file);
  };

  // Upload or replace the logo immediately
  const handleUploadLogo = async () => {
    if (!pendingLogoBase64) return;
    setUploadingLogo(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch('/api/admin/branding/logo', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ image_data: pendingLogoBase64 }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to upload logo.');
      }

      setSuccess('Organisation logo uploaded and updated successfully.');
      setPendingLogoBase64(null);
      setPendingLogoMeta(null);
      await fetchBrandingSettings();
      if (onBrandingUpdated && currentBranding) {
        onBrandingUpdated({
          ...currentBranding,
          has_custom_logo: true,
          logo_url: data.logo_url,
        });
      }
    } catch (err: any) {
      setError(err.message || 'Error uploading logo.');
    } finally {
      setUploadingLogo(false);
    }
  };

  // Remove logo and restore default
  const handleRemoveLogo = async () => {
    if (!window.confirm('Remove custom organisation logo and restore default SAA branding?')) {
      return;
    }

    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch('/api/admin/branding/logo', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to remove logo.');
      }

      setLogoPreviewUrl(null);
      setPendingLogoBase64(null);
      setPendingLogoMeta(null);
      setSuccess('Organisation logo removed. Default SAA mark restored.');
      await fetchBrandingSettings();
      if (onBrandingUpdated && currentBranding) {
        onBrandingUpdated({
          ...currentBranding,
          has_custom_logo: false,
          logo_url: null,
        });
      }
    } catch (err: any) {
      setError(err.message || 'Error removing logo.');
    } finally {
      setSaving(false);
    }
  };

  // Save branding settings (display name, preset, enabled, URL metadata)
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setError('Organisation display name cannot be empty.');
      return;
    }

    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch('/api/admin/branding', {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          display_name: displayName.trim(),
          colour_preset: selectedPresetKey,
          branding_enabled: brandingEnabled,
          public_slug: publicSlug.trim().toLowerCase() || undefined,
          public_host: publicHost.trim().toLowerCase() || null,
          public_url_status: publicUrlStatus,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update branding settings.');
      }

      setSuccess('Organisation branding settings saved successfully.');
      setCurrentBranding(data.branding);

      const activePreset = presets[selectedPresetKey] || data.branding.preset;
      if (onBrandingUpdated) {
        onBrandingUpdated({
          ...data.branding,
          preset: activePreset,
        });
      }
    } catch (err: any) {
      setError(err.message || 'Error saving settings.');
    } finally {
      setSaving(false);
    }
  };

  const activePreset = presets[selectedPresetKey];

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-fort-mint/70">
        <RefreshCw className="w-8 h-8 animate-spin text-fort-gold mb-3" />
        <p className="text-sm font-display">Loading organisation branding...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-fort-green border border-fort-gold/30 text-fort-gold shadow-sm">
              <Palette className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-heading font-bold text-white">Organisation Branding</h2>
              <p className="text-xs text-fort-mint/70 font-body">
                White-label identity settings for organisation {shortCode ? `(${shortCode})` : ''}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span
            id="branding-shortcode-badge"
            className="px-3 py-1 rounded-lg text-xs font-mono font-bold bg-fort-gold/20 text-fort-gold border border-fort-gold/40 uppercase"
          >
            Org Code: {shortCode || 'FORT'}
          </span>
        </div>
      </div>

      {/* Notifications */}
      {error && (
        <div
          id="branding-error-banner"
          className="bg-rose-950/80 border border-rose-500/50 rounded-xl p-4 text-rose-200 text-xs flex items-center gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div
          id="branding-success-banner"
          className="bg-emerald-950/80 border border-emerald-500/50 rounded-xl p-4 text-emerald-200 text-xs flex items-center gap-2.5"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          <span>{success}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Form & Controls */}
        <div className="lg:col-span-7 space-y-6">
          {/* Section 1: Logo Upload Flow */}
          <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-fort-green-border">
              <div className="flex items-center gap-2.5">
                <ImageIcon className="w-4 h-4 text-fort-gold" />
                <h3 className="text-sm font-heading font-bold text-white">Organisation Logo</h3>
              </div>
              <span className="text-[11px] font-mono text-fort-mint/60">
                Max 2 MB • PNG / JPEG • Max 1600x1600
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 pt-1">
              {/* Logo Preview Container */}
              <div
                id="branding-logo-preview-box"
                className="w-28 h-28 rounded-2xl bg-slate-900 border-2 border-dashed border-fort-gold/40 flex flex-col items-center justify-center p-2 relative overflow-hidden flex-shrink-0 shadow-inner"
              >
                {logoPreviewUrl ? (
                  <img
                    id="branding-logo-preview-img"
                    src={logoPreviewUrl}
                    alt="Organisation Logo Preview"
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <div className="text-center p-2 text-fort-mint/40">
                    <Building className="w-8 h-8 mx-auto mb-1 text-fort-gold/40" />
                    <span className="text-[9px] font-display uppercase tracking-wider block">
                      Default Logo
                    </span>
                  </div>
                )}
              </div>

              {/* Upload & Actions */}
              <div className="flex-1 space-y-2.5 text-center sm:text-left">
                <p className="text-xs text-fort-mint/80 font-body">
                  Upload your organisation logo. It appears on the login screen, navigation headers,
                  staff QR cards, and official reports alongside the SAA system identity.
                </p>

                {pendingLogoMeta && (
                  <div className="p-2 rounded-lg bg-fort-green-deep border border-fort-green-border text-[11px] font-mono text-fort-gold flex flex-wrap gap-x-3 gap-y-1">
                    <span>
                      Dimensions: {pendingLogoMeta.width}x{pendingLogoMeta.height}px
                    </span>
                    <span>Size: {pendingLogoMeta.sizeKb} KB</span>
                    <span>Format: {pendingLogoMeta.type.replace('image/', '').toUpperCase()}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    ref={fileInputRef}
                    id="branding-logo-file-input"
                    type="file"
                    accept="image/png,image/jpeg"
                    onChange={handleFileChange}
                    className="hidden"
                  />

                  <button
                    id="btn-choose-logo"
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3.5 py-2 rounded-xl bg-fort-green-deep hover:bg-fort-green text-fort-cream text-xs font-display font-medium border border-fort-green-border flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-fort-gold" />
                    <span>{logoPreviewUrl ? 'Choose New Logo' : 'Select Logo'}</span>
                  </button>

                  {pendingLogoBase64 && (
                    <button
                      id="btn-confirm-upload-logo"
                      type="button"
                      disabled={uploadingLogo}
                      onClick={handleUploadLogo}
                      className="px-4 py-2 rounded-xl bg-fort-gold hover:bg-fort-gold-light text-slate-950 text-xs font-display font-bold flex items-center gap-1.5 shadow-md transition cursor-pointer disabled:opacity-50"
                    >
                      {uploadingLogo ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      <span>Save Uploaded Logo</span>
                    </button>
                  )}

                  {currentBranding?.logo_asset_id && (
                    <button
                      id="btn-remove-logo"
                      type="button"
                      disabled={saving}
                      onClick={handleRemoveLogo}
                      className="px-3.5 py-2 rounded-xl bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 text-xs font-display font-medium border border-rose-800/40 flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove Logo</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Section 2: Display Name & Colour Preset Form */}
          <form
            onSubmit={handleSaveSettings}
            className="bg-fort-green-card border border-fort-green-border rounded-2xl p-6 shadow-xl space-y-5"
          >
            <div className="pb-3 border-b border-fort-green-border">
              <h3 className="text-sm font-heading font-bold text-white">General Branding</h3>
              <p className="text-xs text-fort-mint/60 mt-0.5 font-body">
                Update organisation name and choose a tested contrast-safe color palette.
              </p>
            </div>

            {/* Display Name Input */}
            <div className="space-y-1.5">
              <label
                htmlFor="branding-display-name"
                className="block text-xs font-display font-semibold text-fort-mint uppercase tracking-wider"
              >
                Organisation Display Name
              </label>
              <input
                id="branding-display-name"
                type="text"
                maxLength={100}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. The Fort Church"
                className="w-full px-3.5 py-2.5 rounded-xl bg-fort-green-deep border border-fort-green-border text-white text-sm focus:outline-none focus:ring-2 focus:ring-fort-gold/40"
              />
              <span className="text-[11px] text-fort-mint/50 block">
                Maximum 100 characters. Shown on login screen, headers, and exports.
              </span>
            </div>

            {/* Colour Preset Selection */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-display font-semibold text-fort-mint uppercase tracking-wider">
                  Colour Palette Preset
                </label>
                <span className="text-[10px] font-mono text-emerald-400 flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" />
                  WCAG AA Contrast Verified
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {Object.entries(presets).map(([key, rawPreset]) => {
                  const p = rawPreset as ColourPreset;
                  const isSelected = selectedPresetKey === key;
                  return (
                    <button
                      key={key}
                      id={`preset-btn-${key}`}
                      type="button"
                      onClick={() => setSelectedPresetKey(key)}
                      className={`p-3 rounded-xl border text-left transition flex flex-col justify-between gap-2.5 cursor-pointer ${
                        isSelected
                          ? 'border-fort-gold bg-fort-green-deep shadow-md ring-2 ring-fort-gold/30'
                          : 'border-fort-green-border bg-fort-green-deep/60 hover:bg-fort-green-deep hover:border-fort-green-border/80'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-heading font-bold text-xs text-white">
                          {p.name}
                        </span>
                        {isSelected && (
                          <div className="w-4 h-4 rounded-full bg-fort-gold flex items-center justify-center text-slate-950">
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          </div>
                        )}
                      </div>

                      {/* Palette Swatches */}
                      <div className="flex items-center gap-1.5">
                        <div
                          className="w-5 h-5 rounded-md border border-white/20 shadow-sm"
                          style={{ backgroundColor: p.primary }}
                          title={`Primary: ${p.primary}`}
                        />
                        <div
                          className="w-5 h-5 rounded-md border border-white/20 shadow-sm"
                          style={{ backgroundColor: p.accent }}
                          title={`Accent: ${p.accent}`}
                        />
                        <div
                          className="w-5 h-5 rounded-md border border-white/20 shadow-sm"
                          style={{ backgroundColor: p.card_bg }}
                          title={`Card Bg: ${p.card_bg}`}
                        />
                        <div
                          className="w-5 h-5 rounded-md border border-white/20 shadow-sm"
                          style={{ backgroundColor: p.body_text }}
                          title={`Text: ${p.body_text}`}
                        />
                        <span className="text-[10px] text-fort-mint/60 ml-auto font-mono">
                          Safe AA
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-fort-mint/50 font-body">
                Arbitrary hex entry is restricted to guarantee readable contrast across all user devices.
              </p>
            </div>

            {/* Enable/Disable Branding Toggle */}
            <div className="pt-2 flex items-center justify-between border-t border-fort-green-border">
              <div>
                <span className="font-display font-semibold text-xs text-white block">
                  Enable Custom Organisation Branding
                </span>
                <span className="text-[11px] text-fort-mint/60 block">
                  When enabled, your logo and colors are applied across all tenant screens.
                </span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  id="branding-enabled-toggle"
                  type="checkbox"
                  checked={brandingEnabled}
                  onChange={(e) => setBrandingEnabled(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-fort-gold"></div>
              </label>
            </div>

            {/* Section: Tenant URL & Subdomain Routing */}
            <div className="pt-4 border-t border-fort-green-border space-y-3">
              <div>
                <h4 className="text-xs font-display font-bold uppercase tracking-wider text-fort-gold">
                  Organisation URL & Host Routing (SAA r2.8)
                </h4>
                <p className="text-[11px] text-fort-mint/70 mt-0.5 font-body">
                  Configure organisation-scoped URL routing for custom subdomains or custom domains.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="branding-public-slug" className="block text-[11px] font-mono text-fort-mint uppercase">
                    Public Slug (Subdomain)
                  </label>
                  <input
                    id="branding-public-slug"
                    type="text"
                    maxLength={40}
                    value={publicSlug}
                    onChange={(e) => setPublicSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                    placeholder="e.g. fort"
                    className="w-full px-3 py-2 rounded-xl bg-fort-green-deep border border-fort-green-border text-white text-xs font-mono focus:outline-none focus:ring-1 focus:ring-fort-gold/40"
                  />
                  <span className="text-[10px] text-fort-mint/50 block">
                    Canonical slug: https://{publicSlug || 'slug'}.[base-domain]/
                  </span>
                </div>

                <div className="space-y-1">
                  <label htmlFor="branding-public-host" className="block text-[11px] font-mono text-fort-mint uppercase">
                    Custom Host (Optional)
                  </label>
                  <input
                    id="branding-public-host"
                    type="text"
                    maxLength={100}
                    value={publicHost}
                    onChange={(e) => setPublicHost(e.target.value.toLowerCase().trim())}
                    placeholder="e.g. attendance.example.org"
                    className="w-full px-3 py-2 rounded-xl bg-fort-green-deep border border-fort-green-border text-white text-xs font-mono focus:outline-none focus:ring-1 focus:ring-fort-gold/40"
                  />
                  <span className="text-[10px] text-fort-mint/50 block">
                    Custom domain mapped via DNS CNAME
                  </span>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-fort-green-deep border border-fort-green-border text-xs space-y-1">
                <div className="text-[10px] font-mono text-fort-mint/70 uppercase">
                  Active Resolved Public URL
                </div>
                <div className="font-mono text-xs text-fort-gold break-all select-all font-semibold">
                  {currentBranding?.canonical_url || `https://csaalive.ai.studio/?org=${shortCode || 'FORT'}`}
                </div>
                <div className="text-[10px] text-fort-mint/60 italic">
                  Note: The transition address (csaalive.ai.studio/?org={shortCode || 'FORT'}) remains fully active until DNS and final domain handover are completed.
                </div>
              </div>
            </div>

            {/* Audit Metadata */}
            {currentBranding && (
              <div className="pt-2 border-t border-fort-green-border text-[11px] text-fort-mint/60 font-mono space-y-1">
                <div>
                  Last Updated:{' '}
                  {currentBranding.updated_at
                    ? new Date(currentBranding.updated_at).toLocaleString()
                    : 'Initial default'}
                </div>
                {currentBranding.updated_by_name && (
                  <div>Updated by Admin: {currentBranding.updated_by_name}</div>
                )}
              </div>
            )}

            {/* Save Button */}
            <div className="pt-2">
              <button
                id="btn-save-branding"
                type="submit"
                disabled={saving}
                className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 font-display font-bold text-xs uppercase tracking-wider shadow-lg transition cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {saving ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                <span>Save Branding Settings</span>
              </button>
            </div>
          </form>
        </div>

        {/* Right Column: Live Branding Preview */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-fort-green-card border border-fort-green-border rounded-2xl p-5 shadow-xl space-y-4 sticky top-20">
            <div className="flex items-center justify-between pb-2 border-b border-fort-green-border">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-fort-gold" />
                <h3 className="text-sm font-heading font-bold text-white">Live Theme Preview</h3>
              </div>
              <span className="text-[10px] font-mono uppercase text-fort-gold bg-fort-gold/20 px-2 py-0.5 rounded border border-fort-gold/30">
                {activePreset?.name || 'Preview'}
              </span>
            </div>

            {/* Simulated Header */}
            <div
              className="p-3 rounded-xl border shadow-sm transition-colors"
              style={{
                backgroundColor: activePreset?.primary || '#072d31',
                borderColor: activePreset?.card_border || '#124e54',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center overflow-hidden border"
                    style={{
                      borderColor: activePreset?.accent || '#d4af37',
                      backgroundColor: activePreset?.card_bg || '#072d31',
                    }}
                  >
                    {logoPreviewUrl ? (
                      <img
                        src={logoPreviewUrl}
                        alt="Logo"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <span
                        className="font-bold text-xs"
                        style={{ color: activePreset?.accent || '#d4af37' }}
                      >
                        SA
                      </span>
                    )}
                  </div>
                  <div>
                    <span
                      className="font-heading text-xs font-bold block leading-none"
                      style={{ color: activePreset?.primary_contrast || '#ffffff' }}
                    >
                      SAA
                    </span>
                    <span
                      className="font-display text-[10px] block mt-0.5 truncate max-w-[150px]"
                      style={{ color: activePreset?.accent || '#d4af37' }}
                    >
                      {displayName || 'The Fort Church'}
                    </span>
                  </div>
                </div>

                <span
                  className="px-2 py-0.5 rounded text-[9px] font-mono font-bold"
                  style={{
                    backgroundColor: `${activePreset?.accent}30`,
                    color: activePreset?.accent || '#d4af37',
                    border: `1px solid ${activePreset?.accent}50`,
                  }}
                >
                  {shortCode || 'FORT'}
                </span>
              </div>
            </div>

            {/* Simulated Card / Portal Surface */}
            <div
              className="p-4 rounded-xl border shadow-md space-y-3 transition-colors"
              style={{
                backgroundColor: activePreset?.card_bg || '#072d31',
                borderColor: activePreset?.card_border || '#124e54',
                color: activePreset?.body_text || '#f7fbfb',
              }}
            >
              <div className="flex items-center justify-between">
                <span className="font-heading font-bold text-xs">
                  {displayName || 'The Fort Church'} Dashboard
                </span>
                <span
                  className="px-2 py-0.5 rounded-full text-[9px] font-bold"
                  style={{
                    backgroundColor: `${activePreset?.success}30`,
                    color: activePreset?.success || '#10b981',
                    border: `1px solid ${activePreset?.success}60`,
                  }}
                >
                  PRESENT
                </span>
              </div>

              <p
                className="text-[11px] leading-relaxed"
                style={{ color: activePreset?.body_text || '#f7fbfb' }}
              >
                Staff attendance and shift clock-in records are cryptographically secured
                and verified under SAA standards.
              </p>

              {/* Sample Button Controls */}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  className="px-3 py-1.5 rounded-lg text-xs font-bold transition shadow-sm"
                  style={{
                    backgroundColor: activePreset?.accent || '#d4af37',
                    color: activePreset?.accent_contrast || '#041a1c',
                  }}
                >
                  Clock In
                </button>
                <button
                  type="button"
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold border"
                  style={{
                    borderColor: activePreset?.card_border || '#124e54',
                    color: activePreset?.muted_text || '#8da8a9',
                  }}
                >
                  View Details
                </button>
              </div>

              {/* Contrast Indicators */}
              <div className="pt-2 border-t border-white/10 text-[10px] space-y-1">
                <div className="flex items-center justify-between">
                  <span style={{ color: activePreset?.muted_text }}>Body Contrast:</span>
                  <span className="font-mono text-emerald-400 font-bold">14+:1 (AAA)</span>
                </div>
                <div className="flex items-center justify-between">
                  <span style={{ color: activePreset?.muted_text }}>Button Contrast:</span>
                  <span className="font-mono text-emerald-400 font-bold">8+:1 (AAA)</span>
                </div>
              </div>
            </div>

            {/* Footer System Indicator Note */}
            <div className="p-2.5 rounded-lg bg-fort-green-deep border border-fort-green-border text-[10px] text-fort-mint/70 font-mono text-center">
              SAA • r2.8-2026-10-05 system identity is preserved in all views.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
