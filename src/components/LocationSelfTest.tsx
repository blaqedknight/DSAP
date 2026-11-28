import React, { useState } from 'react';
import { Navigation, Loader2, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { LocationCheckResult } from '../types';

interface LocationSelfTestProps {
  token?: string | null;
  className?: string;
  onResult?: (result: LocationCheckResult) => void;
}

export const LocationSelfTest: React.FC<LocationSelfTestProps> = ({
  token,
  className = '',
  onResult,
}) => {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<LocationCheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleTestLocation = () => {
    setError(null);

    if (!('geolocation' in navigator)) {
      setError('Geolocation is not supported by your browser or device.');
      return;
    }

    setTesting(true);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const latitude = pos.coords.latitude;
          const longitude = pos.coords.longitude;
          const accuracy = Math.round(pos.coords.accuracy);

          const authToken = token || localStorage.getItem('csaa_token');
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
          };
          if (authToken) {
            headers['Authorization'] = `Bearer ${authToken}`;
          }

          const res = await fetch('/api/my/location-check', {
            method: 'POST',
            headers,
            credentials: 'include',
            body: JSON.stringify({
              latitude,
              longitude,
              accuracy,
            }),
          });

          const data = await res.json().catch(() => ({}));

          if (!res.ok) {
            throw new Error(data.error || 'Failed to verify location with server.');
          }

          const checkResult: LocationCheckResult = {
            inside: Boolean(data.inside),
            distance_m: Number(data.distance_m),
            accuracy_m: Number(data.accuracy_m),
            message: data.message || '',
          };

          setResult(checkResult);
          if (onResult) {
            onResult(checkResult);
          }
        } catch (err: any) {
          setError(err.message || 'Error occurred while contacting location-check service.');
        } finally {
          setTesting(false);
        }
      },
      (geoErr) => {
        setTesting(false);
        let msg = 'Unable to determine GPS location.';
        if (geoErr.code === 1) {
          msg = 'Location permission denied. Please allow location access in your mobile browser.';
        } else if (geoErr.code === 2) {
          msg = 'GPS signal unavailable. Please ensure your device location is enabled.';
        } else if (geoErr.code === 3) {
          msg = 'GPS request timed out. Please try again in an area with clear reception.';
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

  return (
    <div
      id="location-self-test-container"
      className={`rounded-2xl border border-fort-green-border bg-fort-green-card p-5 shadow-lg ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div>
          <h4 className="text-sm font-heading font-bold text-white flex items-center gap-2">
            <Navigation className="w-4 h-4 text-fort-gold" />
            <span>Location Self-Test</span>
          </h4>
          <p className="text-xs text-fort-mint/70 mt-0.5 font-body">
            Test your device GPS distance to church centre before clocking.
          </p>
        </div>

        <button
          id="btn-test-my-location"
          type="button"
          onClick={handleTestLocation}
          disabled={testing}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-fort-gold hover:bg-fort-gold-light active:bg-fort-gold-dark text-slate-950 font-display font-bold uppercase tracking-wider text-xs shadow-md shadow-fort-gold/20 transition disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
        >
          {testing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin text-slate-950" />
              <span>Checking Location...</span>
            </>
          ) : (
            <>
              <Navigation className="w-4 h-4" />
              <span>Test my location here</span>
            </>
          )}
        </button>
      </div>

      {/* Error Notice */}
      {error && (
        <div
          id="location-test-error"
          className="p-3.5 rounded-xl bg-rose-950/60 border border-rose-800/80 text-rose-200 text-xs flex items-start gap-2.5 mb-3"
        >
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold">GPS Test Notice</p>
            <p className="text-rose-300/90">{error}</p>
          </div>
        </div>
      )}

      {/* Result Display with big INSIDE or OUTSIDE result */}
      {result && (
        <div
          id="location-test-result"
          className={`p-4 rounded-xl border transition-all ${
            result.inside
              ? 'bg-emerald-950/60 border-emerald-700/80 text-emerald-100'
              : 'bg-rose-950/60 border-rose-800/80 text-rose-100'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {/* Big INSIDE or OUTSIDE result badge */}
              <span
                id="location-test-badge"
                className={`px-3.5 py-1.5 rounded-xl text-base sm:text-lg font-black tracking-wider uppercase shadow flex items-center gap-1.5 ${
                  result.inside
                    ? 'bg-emerald-500 text-slate-950 ring-2 ring-emerald-400'
                    : 'bg-rose-600 text-white ring-2 ring-rose-400'
                }`}
              >
                {result.inside ? (
                  <>
                    <CheckCircle2 className="w-5 h-5 stroke-[2.5]" />
                    <span>INSIDE</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-5 h-5 stroke-[2.5]" />
                    <span>OUTSIDE</span>
                  </>
                )}
              </span>

              <div>
                <p className="text-sm font-bold">
                  {result.inside ? 'Within Church Boundary' : 'Outside Allowed Boundary'}
                </p>
                <p className="text-xs font-mono opacity-90 mt-0.5">
                  Distance: <span className="font-bold text-white">{result.distance_m} metres</span> • GPS Accuracy: ±{result.accuracy_m}m
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleTestLocation}
              disabled={testing}
              className="self-start sm:self-auto text-xs font-display font-semibold px-3 py-1.5 rounded-lg bg-fort-green-deep hover:bg-fort-green text-fort-mint border border-fort-green-border flex items-center gap-1.5 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
              <span>Test Again</span>
            </button>
          </div>

          <p className="text-xs font-medium mt-2.5 pt-2.5 border-t border-slate-800/50 opacity-95">
            {result.message}
          </p>
        </div>
      )}

      <p className="text-[11px] text-slate-400 mt-2.5">
        Read-only measurement • Does not create, modify, or affect any attendance shifts.
      </p>
    </div>
  );
};
