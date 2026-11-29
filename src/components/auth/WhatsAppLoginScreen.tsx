import React, { useEffect, useState } from 'react';
import { signInWithCustomToken } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  Lock,
  MessageSquare,
  ShieldCheck,
} from 'lucide-react';
import { useTenantContext } from '../../context/TenantContext';
import { auth } from '../../lib/firebase';
import { WorkPulseLogo } from '../common/WorkPulseLogo';
import { FormField, StatusBanner } from '../ui/FormControls';

interface WhatsAppLoginScreenProps {
  onBackToWorkspace: () => void;
}

export const WhatsAppLoginScreen: React.FC<WhatsAppLoginScreenProps> = ({
  onBackToWorkspace,
}) => {
  const { refreshSession } = useTenantContext();
  const [mobileNumber, setMobileNumber] = useState('+923001234567');
  const [otpCode, setOtpCode] = useState('');
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [loading, setLoading] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [feedback, setFeedback] = useState<{
    variant: 'info' | 'error' | 'success' | 'loading';
    title: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFeedback({
      variant: 'loading',
      title: 'Requesting WhatsApp verification code',
      message: 'Validating mobile number and Meta WhatsApp Cloud API readiness...',
    });

    try {
      const res = await fetch('/api/v1/auth/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobileNumber }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        code?: string;
        message?: string;
        pendingConfiguration?: boolean;
        resendCooldownSeconds?: number;
      };

      if (res.ok && payload.ok) {
        setFeedback({
          variant: 'success',
          title: 'Verification Request Accepted',
          message:
            payload.message ||
            'If your mobile number is active on WorkPulse, a 6-digit code has been sent via WhatsApp.',
        });
        setCooldownSeconds(payload.resendCooldownSeconds || 60);
        setStep('otp');
      } else if (res.status === 503 && payload.pendingConfiguration) {
        setFeedback({
          variant: 'info',
          title: 'WhatsApp Cloud API Credentials Pending',
          message:
            payload.message ||
            'Meta WhatsApp Cloud API credentials are not configured yet. Real OTP delivery is paused until credentials are supplied.',
        });
      } else {
        setFeedback({
          variant: 'error',
          title: 'OTP Request Blocked',
          message: payload.message || 'Unable to process OTP request.',
        });
      }
    } catch {
      setFeedback({
        variant: 'error',
        title: 'Network Error',
        message: 'Unable to reach /api/v1/auth/otp/request.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[0-9]{6}$/.test(otpCode.trim())) {
      setFeedback({
        variant: 'error',
        title: 'Invalid OTP Format',
        message: 'Enter the 6-digit numeric code sent to your WhatsApp.',
      });
      return;
    }

    setLoading(true);
    setFeedback({
      variant: 'loading',
      title: 'Verifying code & issuing session',
      message: 'Validating cryptographic OTP digest and resolving tenant membership...',
    });

    try {
      const res = await fetch('/api/v1/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobileNumber, otp: otpCode.trim() }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        message?: string;
        customToken?: string;
      };

      if (res.ok && payload.ok && payload.customToken) {
        await signInWithCustomToken(auth, payload.customToken);
        await refreshSession();
        setFeedback({
          variant: 'success',
          title: 'Authenticated',
          message: 'Firebase Custom Token verified. Loading your tenant workspace...',
        });
        onBackToWorkspace();
      } else {
        setFeedback({
          variant: 'error',
          title: 'Verification Failed',
          message: payload.message || 'Invalid or expired verification code.',
        });
      }
    } catch {
      setFeedback({
        variant: 'error',
        title: 'Authentication Error',
        message: 'Unable to complete Firebase sign-in.',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-slate-50 dark:bg-slate-950">
      {/* Brand & Module Suite Showcase Column */}
      <div className="lg:col-span-6 bg-gradient-to-br from-[#0B192C] via-[#0F2747] to-[#143B70] text-white p-8 sm:p-10 flex flex-col justify-between">
        <div>
          <WorkPulseLogo tone="light" />
          <h1 className="mt-8 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white max-w-lg">
            Multi-tenant HRMS, Payroll &amp; Provident Fund in one workspace
          </h1>
          <p className="mt-2.5 text-sm text-blue-100/85 leading-relaxed max-w-lg">
            Zero-trust company isolation with Meta WhatsApp Cloud API verification and Firebase Custom Tokens. Built for Asia/Karachi &amp; PKR operations.
          </p>

          <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="rounded-xl border border-white/15 bg-white/10 p-4">
              <div className="text-xs font-semibold text-teal-300">Workforce &amp; Org</div>
              <ul className="mt-2 space-y-1 text-xs text-blue-100/90">
                <li>· Departments &amp; Designations</li>
                <li>· CNIC &amp; Contract Document Vault</li>
                <li>· Configurable Company RBAC</li>
              </ul>
            </div>
            <div className="rounded-xl border border-white/15 bg-white/10 p-4">
              <div className="text-xs font-semibold text-sky-300">Attendance &amp; Leave</div>
              <ul className="mt-2 space-y-1 text-xs text-blue-100/90">
                <li>· Fixed &amp; Flexi PKT Shift Windows</li>
                <li>· Office GPS Geofence &amp; Direct Duty</li>
                <li>· Overlap-Safe Leave Balances</li>
              </ul>
            </div>
            <div className="rounded-xl border border-white/15 bg-white/10 p-4">
              <div className="text-xs font-semibold text-violet-300">Payroll &amp; Provident Fund</div>
              <ul className="mt-2 space-y-1 text-xs text-blue-100/90">
                <li>· Duplicate-Locked Monthly PKR Runs</li>
                <li>· Immutable PF Contribution Ledger</li>
                <li>· Profit Markup &amp; PF Loan Engine</li>
              </ul>
            </div>
            <div className="rounded-xl border border-white/15 bg-white/10 p-4">
              <div className="text-xs font-semibold text-amber-300">Operations &amp; Approvals</div>
              <ul className="mt-2 space-y-1 text-xs text-blue-100/90">
                <li>· Dynamic Multi-Tier Workflows</li>
                <li>· Route A/B Travel &amp; Settlements</li>
                <li>· WhatsApp, FCM &amp; In-App Alerts</li>
              </ul>
            </div>
          </div>

          <dl className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-white/15 pt-5 text-xs">
            <div>
              <dt className="font-semibold text-teal-300">No Public Registration</dt>
              <dd className="mt-0.5 text-blue-100/80">
                Only Platform Owner provisions companies; Company Super Admin / HR invites staff.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-teal-300">Cryptographic OTP Rules</dt>
              <dd className="mt-0.5 text-blue-100/80 tabular-nums">
                HMAC-SHA256 digests · 5m expiry · 5 attempts · 60s cooldown.
              </dd>
            </div>
          </dl>
        </div>

        <div className="mt-8 pt-4 border-t border-white/15 flex items-center justify-between text-xs text-blue-200/75">
          <span>WorkPulse Enterprise SaaS</span>
          <span>Asia/Karachi · PKR · Custom Auth</span>
        </div>
      </div>

      {/* Authentication Form Column */}
      <div className="lg:col-span-6 flex flex-col justify-center items-center p-6 sm:p-12">
        <div className="w-full max-w-md">
          <button
            type="button"
            onClick={onBackToWorkspace}
            className="mb-6 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to Workspace
          </button>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400">
                <MessageSquare className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                  Sign in with WhatsApp
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {step === 'phone'
                    ? 'Enter your company-registered mobile number'
                    : 'Enter the 6-digit code sent to your WhatsApp'}
                </p>
              </div>
            </div>

            {step === 'phone' ? (
              <form onSubmit={handleRequestOtp} className="mt-6 space-y-4">
                <FormField
                  id="login-mobile"
                  label="Mobile Number"
                  hint="Accepted formats: +923XXXXXXXXX or 03XXXXXXXXX"
                >
                  <input
                    id="login-mobile"
                    type="tel"
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                    placeholder="+923001234567"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    required
                  />
                </FormField>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60 transition-colors"
                >
                  <span>{loading ? 'Requesting OTP...' : 'Send WhatsApp OTP'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
                <FormField
                  id="login-otp"
                  label="6-Digit Verification Code"
                  hint={`Target number: ${mobileNumber}${cooldownSeconds > 0 ? ` · Resend in ${cooldownSeconds}s` : ''}`}
                >
                  <input
                    id="login-otp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-center text-lg tracking-widest font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </FormField>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setStep('phone');
                      setFeedback(null);
                    }}
                    className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    Change Number
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-60 transition-colors"
                  >
                    <Lock className="h-4 w-4" />
                    <span>{loading ? 'Verifying...' : 'Verify OTP'}</span>
                  </button>
                </div>
              </form>
            )}

            {feedback && (
              <div className="mt-5">
                <StatusBanner
                  variant={feedback.variant}
                  title={feedback.title}
                  message={feedback.message}
                />
              </div>
            )}

            <div className="mt-6 flex items-center gap-2 border-t border-slate-100 dark:border-slate-800 pt-4 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <span>Unregistered numbers never receive account enumeration hints.</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
