import React, { useState, useEffect } from 'react';
import { MapPin, Navigation, Save, CheckCircle2, AlertTriangle, ShieldCheck, Loader2 } from 'lucide-react';
import { Site } from '../types';
import { formatLagosDateTime } from '../utils/date';
import { LocationSelfTest } from './LocationSelfTest';

interface ChurchLocationProps {
  token: string;
}

export const ChurchLocation: React.FC<ChurchLocationProps> = ({ token }) => {
  const [site, setSite] = useState<Site | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmationMessage, setConfirmationMessage] = useState<string | null>(null);

  // Form fields
  const [name, setName] = useState('');
  const [latitude, setLatitude] = useState<string>('');
  const [longitude, setLongitude] = useState<string>('');
  const [radiusMeters, setRadiusMeters] = useState<number>(100);
  const [locationAccuracy, setLocationAccuracy] = useState<number | null>(null);

  const fetchSite = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/sites', {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to load church site location');
      }

      const data = await res.json();
      if (data.sites && data.sites.length > 0) {
        const primary = data.sites[0];
        setSite(primary);
        setName(primary.name);
        setLatitude(String(primary.latitude));
        setLongitude(String(primary.longitude));
        setRadiusMeters(primary.radius_meters || 100);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to fetch site data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSite();
  }, [token]);

  const handleUseCurrentLocation = () => {
    setError(null);
    setConfirmationMessage(null);

    if (!('geolocation' in navigator)) {
      setError('Geolocation is not supported by your device or browser.');
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
        setLocationAccuracy(Math.round(pos.coords.accuracy));
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        let msg = 'Failed to obtain GPS coordinates.';
        if (err.code === 1) {
          msg = 'Permission denied. Please enable location services in your mobile browser settings.';
        } else if (err.code === 2) {
          msg = 'Position unavailable. Check your device GPS signal.';
        } else if (err.code === 3) {
          msg = 'GPS acquisition timed out. Please try again.';
        }
        setError(msg);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!site) return;

    setError(null);
    setConfirmationMessage(null);
    setSaving(true);

    const latNum = parseFloat(latitude);
    const lngNum = parseFloat(longitude);
    const radiusNum = Number(radiusMeters);

    if (isNaN(latNum) || latNum < -90 || latNum > 90) {
      setError('Latitude must be a valid coordinate between -90 and 90');
      setSaving(false);
      return;
    }

    if (isNaN(lngNum) || lngNum < -180 || lngNum > 180) {
      setError('Longitude must be a valid coordinate between -180 and 180');
      setSaving(false);
      return;
    }

    if (isNaN(radiusNum) || radiusNum < 20 || radiusNum > 2000) {
      setError('Radius must be between 20 and 2000 metres.');
      setSaving(false);
      return;
    }

    try {
      const res = await fetch(`/api/admin/sites/${site.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          latitude: latNum,
          longitude: lngNum,
          radius_meters: radiusNum,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update church location');
      }

      setSite(data.site);
      // Plain confirmation exactly per requirement:
      // "Church location saved. Clock-ins will only count within X metres of this point."
      setConfirmationMessage(data.message || `Church location saved. Clock-ins will only count within ${radiusNum} metres of this point.`);
    } catch (err: any) {
      setError(err.message || 'Failed to save church location');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-fort-mint">
        <Loader2 className="w-8 h-8 animate-spin text-fort-gold mb-3" />
        <p className="text-xs font-display tracking-wider uppercase text-fort-gold">Loading church site coordinates...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-2xl mx-auto">
      {/* Title & Description */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-fort-green-border">
        <div>
          <h2 className="text-xl font-heading font-bold text-white flex items-center gap-2">
            <MapPin className="w-5 h-5 text-fort-gold" />
            <span>Church Location & Geofence</span>
          </h2>
          <p className="text-xs text-fort-mint/70 mt-1 font-body">
            Configure the physical church boundaries. Mobile clock-ins will only validate within this radius.
          </p>
        </div>
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-fort-green-deep border border-fort-green-border text-fort-mint text-xs font-display self-start">
          <ShieldCheck className="w-3.5 h-3.5 text-fort-gold" />
          <span>Admin Role Verified</span>
        </div>
      </div>

      {/* Confirmation Banner */}
      {confirmationMessage && (
        <div
          id="location-save-confirmation"
          className="p-4 rounded-xl bg-emerald-950/70 border border-emerald-700/80 text-emerald-100 flex items-start gap-3 shadow-lg"
        >
          <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0 mt-0.5" />
          <div>
            <h4 className="text-sm font-semibold text-emerald-200">Configuration Saved</h4>
            <p className="text-sm mt-0.5 text-emerald-100 font-medium">{confirmationMessage}</p>
          </div>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div
          id="location-save-error"
          className="p-4 rounded-xl bg-rose-950/70 border border-rose-800 text-rose-200 flex items-start gap-3"
        >
          <AlertTriangle className="w-5 h-5 text-rose-400 flex-shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed">{error}</div>
        </div>
      )}

      {/* Saved Church Location Details */}
      {site && site.latitude !== null && site.longitude !== null && (
        <div
          id="saved-church-location-details"
          className="bg-fort-green-card border border-fort-green-border rounded-2xl p-5 shadow-lg space-y-3"
        >
          <div className="flex items-center justify-between pb-3 border-b border-fort-green-border">
            <h3 className="text-sm font-heading font-bold text-white flex items-center gap-2">
              <MapPin className="w-4 h-4 text-fort-gold" />
              <span>Saved Active Church Geofence</span>
            </h3>
            <span className="text-[11px] font-display font-semibold px-2.5 py-0.5 rounded-full bg-fort-green text-fort-gold border border-fort-gold/30">
              Active Geofence
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 bg-fort-green-deep rounded-xl border border-fort-green-border">
              <span className="text-fort-mint/70 block mb-1 font-display font-medium">Centre Coordinates</span>
              <span className="font-mono text-white font-semibold text-xs sm:text-sm">
                {Number(site.latitude).toFixed(6)}, {Number(site.longitude).toFixed(6)}
              </span>
            </div>

            <div className="p-3 bg-fort-green-deep rounded-xl border border-fort-green-border">
              <span className="text-fort-mint/70 block mb-1 font-display font-medium">Allowed Radius</span>
              <span className="font-mono text-fort-gold font-bold text-sm">
                {site.radius_meters} metres
              </span>
            </div>

            <div className="p-3 bg-fort-green-deep rounded-xl border border-fort-green-border">
              <span className="text-fort-mint/70 block mb-1 font-display font-medium">Last Changed</span>
              <span className="font-medium text-white font-mono">
                {formatLagosDateTime(site.updated_at)} (WAT)
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Location Self-Test Control */}
      <LocationSelfTest token={token} />

      {/* GPS Capture Action Card */}
      <div className="bg-fort-green-card border border-fort-gold/30 rounded-2xl p-5 shadow-lg">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-heading font-bold text-white flex items-center gap-2">
              <Navigation className="w-4 h-4 text-fort-gold" />
              <span>Stand inside church & capture GPS</span>
            </h3>
            <p className="text-xs text-fort-mint/70 mt-1 max-w-md font-body">
              Tap the button while physically present at the church sanctuary to accurately lock the latitude and longitude.
            </p>
          </div>

          <button
            id="btn-use-current-location"
            type="button"
            onClick={handleUseCurrentLocation}
            disabled={locating}
            className="w-full sm:w-auto flex-shrink-0 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 font-display font-bold text-xs shadow-md transition disabled:opacity-50 cursor-pointer"
          >
            {locating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Reading GPS...</span>
              </>
            ) : (
              <>
                <Navigation className="w-4 h-4" />
                <span>Use my current location</span>
              </>
            )}
          </button>
        </div>

        {locationAccuracy !== null && (
          <div className="mt-3 pt-3 border-t border-fort-green-border flex items-center gap-2 text-xs text-fort-cream font-display">
            <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
            <span>GPS signal accuracy: ~{locationAccuracy} metres</span>
          </div>
        )}
      </div>

      {/* Location Form */}
      <form onSubmit={handleSubmit} className="bg-fort-green-card border border-fort-green-border rounded-2xl p-5 sm:p-6 space-y-5 shadow-xl">
        <div>
          <label htmlFor="site-name" className="block text-xs font-display font-semibold text-fort-mint mb-1.5">
            Church Site / Sanctuary Name
          </label>
          <input
            id="site-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Main Church Sanctuary"
            className="w-full px-3.5 py-2.5 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm text-white placeholder-fort-mint/40 focus:outline-none focus:ring-2 focus:ring-fort-gold"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="site-latitude" className="block text-xs font-display font-semibold text-fort-mint mb-1.5">
              Latitude
            </label>
            <input
              id="site-latitude"
              type="number"
              step="any"
              required
              value={latitude}
              onChange={(e) => setLatitude(e.target.value)}
              placeholder="e.g. 6.524400"
              className="w-full px-3.5 py-2.5 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm font-mono text-white placeholder-fort-mint/40 focus:outline-none focus:ring-2 focus:ring-fort-gold"
            />
          </div>

          <div>
            <label htmlFor="site-longitude" className="block text-xs font-display font-semibold text-fort-mint mb-1.5">
              Longitude
            </label>
            <input
              id="site-longitude"
              type="number"
              step="any"
              required
              value={longitude}
              onChange={(e) => setLongitude(e.target.value)}
              placeholder="e.g. 3.379200"
              className="w-full px-3.5 py-2.5 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm font-mono text-white placeholder-fort-mint/40 focus:outline-none focus:ring-2 focus:ring-fort-gold"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="site-radius" className="block text-xs font-display font-semibold text-fort-mint">
              Geofence Radius (metres)
            </label>
            <span className="text-xs font-mono text-fort-gold font-bold">{radiusMeters} metres</span>
          </div>
          <input
            id="site-radius"
            type="number"
            min="20"
            max="2000"
            required
            value={radiusMeters}
            onChange={(e) => setRadiusMeters(Number(e.target.value))}
            className="w-full px-3.5 py-2.5 bg-fort-green-deep border border-fort-green-border rounded-xl text-sm font-mono text-white placeholder-fort-mint/40 focus:outline-none focus:ring-2 focus:ring-fort-gold"
          />
          <p className="text-[11px] text-fort-mint/70 mt-1 font-body">
            Must be between 20 and 2000 metres. Default is 100m. Allows staff in the compound, parking lot, or sanctuary to clock in successfully.
          </p>
        </div>

        <div className="pt-3 border-t border-fort-green-border flex items-center justify-end">
          <button
            id="btn-save-church-location"
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 font-display font-bold text-sm shadow-md transition disabled:opacity-50 cursor-pointer"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving Location...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Save Church Location</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
