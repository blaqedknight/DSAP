import React, { useState, useRef, useEffect } from 'react';
import { Camera, Shield, AlertTriangle, CheckCircle, X, RefreshCw, Key } from 'lucide-react';
import {
  generateDeviceKeyPair,
  extractFaceVectorFromCanvas,
  compareVectors,
  storeLocalFaceTemplate,
  getLocalFaceTemplate,
  signChallengeNonce,
} from '../utils/faceBiometrics';

interface StaffFaceModalProps {
  mode: 'enrol' | 'verify';
  userId: string;
  onSuccess: (faceClockInData?: {
    verification_method: 'face_on_device';
    nonce: string;
    signature: string;
    device_key_id: string;
  }) => void;
  onFallback?: () => void;
  onClose: () => void;
}

export const StaffFaceModal: React.FC<StaffFaceModalProps> = ({
  mode,
  userId,
  onSuccess,
  onFallback,
  onClose,
}) => {
  const [step, setStep] = useState<'notice' | 'camera' | 'processing' | 'success' | 'error'>('notice');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [livenessStatus, setLivenessStatus] = useState<string>('Position your face inside the oval');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Stop camera tracks on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const startCamera = async () => {
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
      setCameraActive(true);
      setStep('camera');

      if (mode === 'verify') {
        runVerificationLoop();
      }
    } catch {
      setErrorMsg('Unable to access camera. Please check your camera permissions or use the Password + Geofence alternative.');
      setStep('error');
    }
  };

  const handleCaptureEnrolment = async () => {
    if (!videoRef.current || !canvasRef.current) return;
    setStep('processing');

    try {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      canvas.width = video.videoWidth || 320;
      canvas.height = video.videoHeight || 240;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not access 2D canvas context.');

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const templateVector = extractFaceVectorFromCanvas(canvas, ctx);

      if (!templateVector || templateVector.length === 0) {
        throw new Error('No face detected in the oval. Please adjust lighting and try again.');
      }

      // Generate device key pair locally
      const { deviceKeyId, publicKeySpkiBase64 } = await generateDeviceKeyPair(userId);

      // Save template locally on device ONLY
      await storeLocalFaceTemplate(userId, deviceKeyId, templateVector);

      // Register public key with server (ZERO biometric data sent!)
      const res = await fetch('/api/staff/face/enrol', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          device_key_id: deviceKeyId,
          public_key: publicKeySpkiBase64,
          consent: true,
          consent_version: 'v1.0',
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to register device key on church server.');
      }

      // Stop camera
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }

      setStep('success');
      setTimeout(() => {
        onSuccess();
      }, 1200);
    } catch (err: any) {
      setErrorMsg(err.message || 'Face enrolment failed.');
      setStep('error');
    }
  };

  const runVerificationLoop = async () => {
    let attempts = 0;
    const maxAttempts = 20;

    const interval = setInterval(async () => {
      attempts++;
      if (attempts > maxAttempts) {
        clearInterval(interval);
        setErrorMsg('Face match timed out. Please try again or use the Password & Geofence alternative.');
        setStep('error');
        return;
      }

      if (!videoRef.current || !canvasRef.current || !cameraActive) return;

      const canvas = canvasRef.current;
      const video = videoRef.current;
      canvas.width = video.videoWidth || 320;
      canvas.height = video.videoHeight || 240;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const liveVector = extractFaceVectorFromCanvas(canvas, ctx);

      // Retrieve local device template
      const localData = await getLocalFaceTemplate(userId);
      if (!localData || !localData.templateVector) {
        clearInterval(interval);
        setErrorMsg('No enrolled face template found on this device. Please re-enrol or use password clock-in.');
        setStep('error');
        return;
      }

      const similarity = compareVectors(liveVector, localData.templateVector);
      if (similarity >= 0.70) {
        clearInterval(interval);
        setLivenessStatus('Face matched locally! Signing challenge nonce...');
        setStep('processing');

        try {
          // 1. Request short-lived nonce from server
          const challengeRes = await fetch('/api/face/challenge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ device_key_id: localData.deviceKeyId }),
          });

          if (!challengeRes.ok) {
            const data = await challengeRes.json();
            throw new Error(data.error || 'Challenge nonce request failed.');
          }

          const { nonce } = await challengeRes.json();

          // 2. Sign nonce locally with device private key
          const signature = await signChallengeNonce(localData.deviceKeyId, nonce);

          // 3. Stop camera
          if (streamRef.current) {
            streamRef.current.getTracks().forEach((track) => track.stop());
          }

          setStep('success');
          onSuccess({
            verification_method: 'face_on_device',
            nonce,
            signature,
            device_key_id: localData.deviceKeyId,
          });
        } catch (err: any) {
          setErrorMsg(err.message || 'Signature verification failed.');
          setStep('error');
        }
      } else {
        setLivenessStatus(`Matching face locally (${Math.round(similarity * 100)}%)...`);
      }
    }, 400);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl relative text-left">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg transition"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Title */}
        <div className="flex items-center space-x-2.5 mb-4">
          <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400">
            <Camera className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-white">
              {mode === 'enrol' ? 'Enrol Device Face Verification' : 'On-Device Face Verification'}
            </h3>
            <p className="text-xs text-slate-400">
              {mode === 'enrol' ? 'Setup device-only biometric template' : 'Clock in with local face matching'}
            </p>
          </div>
        </div>

        {/* STEP 1: PRIVACY NOTICE */}
        {step === 'notice' && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5 text-xs text-slate-300">
              <div className="flex items-center space-x-2 text-emerald-400 font-medium">
                <Shield className="w-4 h-4" />
                <span>Strict Device-Only Biometric Protection</span>
              </div>
              <p>
                • <strong>No Cloud Uploads:</strong> Camera frames, face images, and biometric templates are processed <em>only</em> on this browser and are <strong>never</strong> transmitted to church servers.
              </p>
              <p>
                • <strong>Encrypted Storage:</strong> Your template is stored securely in this browser&apos;s IndexedDB. Changing devices or clearing browser cache will require re-enrolment.
              </p>
              <p>
                • <strong>Voluntary Refusal Alternative:</strong> You can opt out or delete your template at any time and continue clocking in using your existing password and geofence.
              </p>
            </div>

            <div className="pt-2 flex flex-col space-y-2">
              <button
                id="face-start-camera-button"
                onClick={startCamera}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg shadow transition flex items-center justify-center space-x-2"
              >
                <Camera className="w-4 h-4" />
                <span>Grant Camera Access & Continue</span>
              </button>

              {onFallback && (
                <button
                  onClick={onFallback}
                  className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium rounded-lg transition"
                >
                  Use Password & Geofence Instead
                </button>
              )}
            </div>
          </div>
        )}

        {/* STEP 2: CAMERA CAPTURE */}
        {(step === 'camera' || step === 'processing') && (
          <div className="space-y-4">
            <div className="relative bg-black rounded-xl overflow-hidden aspect-[4/3] flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                className="w-full h-full object-cover transform -scale-x-100"
              />
              <canvas ref={canvasRef} className="hidden" />

              {/* Face Guide Oval */}
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="w-48 h-64 border-2 border-dashed border-emerald-400/80 rounded-[50%] shadow-[0_0_20px_rgba(16,185,129,0.3)] flex items-center justify-center">
                  <span className="text-[10px] text-emerald-400 bg-black/60 px-2 py-0.5 rounded-full">
                    Face Guide
                  </span>
                </div>
              </div>

              {step === 'processing' && (
                <div className="absolute inset-0 bg-black/70 flex flex-col items-center justify-center space-y-2 text-emerald-400">
                  <RefreshCw className="w-6 h-6 animate-spin" />
                  <span className="text-xs font-medium">Processing on-device...</span>
                </div>
              )}
            </div>

            <p className="text-center text-xs text-slate-400">{livenessStatus}</p>

            {mode === 'enrol' && step === 'camera' && (
              <button
                id="face-capture-enrol-button"
                onClick={handleCaptureEnrolment}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg shadow transition"
              >
                Capture & Save Template On This Device
              </button>
            )}

            {onFallback && (
              <button
                onClick={onFallback}
                className="w-full py-2 text-slate-400 hover:text-slate-300 text-xs text-center transition"
              >
                Switch to Password & Geofence
              </button>
            )}
          </div>
        )}

        {/* STEP 3: SUCCESS */}
        {step === 'success' && (
          <div className="text-center py-6 space-y-3">
            <div className="w-12 h-12 rounded-full bg-emerald-500/10 text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-semibold text-white">
              {mode === 'enrol' ? 'Face Verification Enrolled' : 'Face Matched Successfully'}
            </h4>
            <p className="text-xs text-slate-400">
              {mode === 'enrol'
                ? 'Your device key is registered. You can now use face verification during clock-in.'
                : 'Completing attendance clock-in with signed nonce...'}
            </p>
          </div>
        )}

        {/* STEP 4: ERROR */}
        {step === 'error' && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs flex items-start space-x-3">
              <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
              <div>
                <strong>Face verification unavailable:</strong>
                <p className="mt-1 text-rose-300/80">{errorMsg}</p>
              </div>
            </div>

            <div className="flex flex-col space-y-2">
              <button
                onClick={() => {
                  setStep('notice');
                  startCamera();
                }}
                className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold rounded-lg transition"
              >
                Try Again
              </button>

              {onFallback && (
                <button
                  id="face-fallback-to-password-button"
                  onClick={onFallback}
                  className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg transition"
                >
                  Continue with Password & Geofence
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
