import { useState, useRef, useEffect } from 'react';
import { useApp } from '@/context/AppContext';
import { Eye, EyeOff, Loader2, ArrowLeft, Phone, Mail, Lock, KeyRound, ShieldCheck } from 'lucide-react';
import { apiLogin, apiRequestOtp, apiVerifyOtp } from '@/services/api';
import { AnimatedCheckmark } from '@/components/ui/SuccessAnimation';
import { AuthShowcaseShell } from '@/components/auth/AuthShowcaseShell';

const OTP_LANGUAGES: { code: 'en' | 'hi' | 'te'; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'te', label: 'Telugu' },
];

export function LoginPage() {
  const { login, setAuthView } = useApp();
  const [tab, setTab] = useState<'password' | 'otp'>('password');
  const [loading, setLoading] = useState(false);
  const [successState, setSuccessState] = useState(false);
  const [error, setError] = useState('');

  // Password form
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);


  // OTP form
  const [phone, setPhone] = useState('');
  const [language, setLanguage] = useState<'en' | 'hi' | 'te'>('en');
  const [otpSent, setOtpSent] = useState(false);
  const [requestId, setRequestId] = useState('');
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [resendTimer, setResendTimer] = useState(0);
  const otpRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (resendTimer <= 0) return;
    const t = setInterval(() => setResendTimer((s) => s - 1), 1000);
    return () => clearInterval(t);
  }, [resendTimer]);

  const handlePasswordLogin = async () => {
    if (!identifier.trim()) {
      setError('Phone number or email is required');
      return;
    }
    if (!password) {
      setError('Password is required');
      return;
    }
    setError('');
    setLoading(true);

    try {
      // Calls POST /api/v1/auth/login
      await apiLogin({
        email: identifier.trim(),
        password,
      });

      // Show celebratory success animation state for ~900ms before routing
      setLoading(false);
      setSuccessState(true);
      setTimeout(async () => {
        await login();
      }, 950);
    } catch (err: any) {
      setLoading(false);
      setError(err?.message || 'Invalid credentials');
    }
  };

  const handleSendOtp = async () => {
    const trimmedPhone = phone.trim();
    if (!trimmedPhone || trimmedPhone.length < 10) {
      setError('Enter a valid phone number (at least 10 digits)');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const res = await apiRequestOtp({ phone: trimmedPhone, language });
      setRequestId(res.request_id);
      setOtpSent(true);
      setResendTimer(60);
      setTimeout(() => otpRefs.current[0]?.focus(), 100);
    } catch (err: any) {
      const msg: string = err?.message || 'Failed to send OTP. Please try again.';
      if (msg.includes('429') || msg.toLowerCase().includes('wait')) {
        setError('Please wait before requesting another OTP.');
      } else if (msg.includes('400') || msg.toLowerCase().includes('phone')) {
        setError('Unable to send OTP to this number. Please check and try again.');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleOtpChange = (index: number, val: string) => {
    if (!/^\d?$/.test(val)) return;
    const next = [...otp];
    next[index] = val;
    setOtp(next);
    if (val && index < 5) otpRefs.current[index + 1]?.focus();
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && !otp[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpLogin = async () => {
    if (otp.some((d) => !d)) {
      setError('Enter the 6-digit OTP');
      return;
    }
    if (!requestId) {
      setError('Session expired. Please request a new OTP.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await apiVerifyOtp({
        request_id: requestId,
        phone: phone.trim(),
        otp: otp.join(''),
      });
      setLoading(false);
      setSuccessState(true);
      setTimeout(async () => {
        await login();
      }, 950);
    } catch (err: any) {
      setLoading(false);
      const msg: string = err?.message || 'OTP verification failed';
      if (msg.includes('401') || msg.toLowerCase().includes('invalid') || msg.toLowerCase().includes('expired')) {
        setError('Invalid or expired OTP. Please check the code and try again.');
      } else if (msg.includes('429') || msg.toLowerCase().includes('wait')) {
        setError('Too many attempts. Please wait before trying again.');
      } else {
        setError(msg);
      }
    }
  };

  const resetOtp = () => {
    setOtpSent(false);
    setOtp(['', '', '', '', '', '']);
    setRequestId('');
    setResendTimer(0);
    setError('');
  };

  // Brief animated success state before routing
  if (successState) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#fbf6ec] dark:bg-gray-950 px-4 py-8 relative overflow-hidden">
        <div className="relative w-full max-w-sm animate-fade-in rounded-3xl bg-white dark:bg-gray-900 border border-amber-200/80 dark:border-gray-800 p-8 text-center shadow-elevated">
          <div className="flex justify-center mb-5">
            <AnimatedCheckmark size="lg" variant="emerald" />
          </div>
          <h2 className="text-xl font-bold text-[#2b1810] dark:text-white mb-1.5">Login Successful!</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Checking registration status...
          </p>
        </div>
      </div>
    );
  }

  return (
    <AuthShowcaseShell
      title="Partner Login"
      subtitle="Manage orders, menu, and earnings with VIGO Feast"
      footer={
        <p className="text-center text-sm text-gray-600 dark:text-gray-400">
          New restaurant partner?{' '}
          <button
            type="button"
            onClick={() => setAuthView('signup')}
            className="font-semibold text-brand-600 dark:text-brand-400 hover:underline"
          >
            Register here
          </button>
        </p>
      }
    >
      {/* Underline Tabs */}
      <div className="flex border-b border-gray-200 dark:border-gray-800 mb-5">
        <button
          type="button"
          onClick={() => {
            setTab('password');
            setError('');
          }}
          className={`flex-1 pb-2.5 text-sm font-semibold transition-all border-b-2 ${
            tab === 'password'
              ? 'border-brand-500 text-brand-600 dark:border-brand-400 dark:text-brand-400'
              : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
          }`}
        >
          Password Login
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('otp');
            setError('');
          }}
          className={`flex-1 pb-2.5 text-sm font-semibold transition-all border-b-2 ${
            tab === 'otp'
              ? 'border-brand-500 text-brand-600 dark:border-brand-400 dark:text-brand-400'
              : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
          }`}
        >
          OTP Login
        </button>
      </div>

      {/* Password tab */}
      {tab === 'password' && (
        <div className="space-y-4 animate-fade-in">
          <div>
            <label className="text-xs font-semibold text-gray-600 dark:text-gray-400">
              Phone or Email
            </label>
            <div className="relative mt-1.5">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                className="input pl-10"
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  setError('');
                }}
                placeholder="you@restaurant.com"
                onKeyDown={(e) => e.key === 'Enter' && handlePasswordLogin()}
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold text-gray-600 dark:text-gray-400">
              Password
            </label>
            <div className="relative mt-1.5">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type={showPassword ? 'text' : 'password'}
                className="input pl-10 pr-10"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError('');
                }}
                placeholder="Enter your password"
                onKeyDown={(e) => e.key === 'Enter' && handlePasswordLogin()}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && <p className="text-xs text-red-500 animate-fade-in">{error}</p>}

          <button
            type="button"
            onClick={handlePasswordLogin}
            disabled={loading}
            className="btn-primary w-full"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Logging in...
              </>
            ) : (
              'Login'
            )}
          </button>
        </div>
      )}

      {/* OTP tab */}
      {tab === 'otp' && (
        <div className="space-y-4 animate-fade-in">
          {!otpSent ? (
            <>
              <div>
                <label className="text-[11px] font-bold tracking-wider uppercase text-gray-500 dark:text-gray-400">
                  OTP Language
                </label>
                <div className="grid grid-cols-3 gap-2 mt-2">
                  {OTP_LANGUAGES.map((item) => {
                    const active = language === item.code;
                    return (
                      <button
                        key={item.code}
                        type="button"
                        onClick={() => setLanguage(item.code)}
                        className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all ${
                          active
                            ? 'bg-brand-500 text-white border-brand-500 shadow-sm'
                            : 'bg-[#fdf9f0] dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-amber-200/80 dark:border-gray-700 hover:border-brand-400'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-600 dark:text-gray-400">
                  Phone Number
                </label>
                <div className="mt-1.5 flex items-center rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/50 overflow-hidden focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20">
                  <span className="px-3.5 py-2.5 text-sm font-semibold text-gray-600 dark:text-gray-300 bg-[#fdf9f0] dark:bg-gray-800 border-r border-gray-200 dark:border-gray-700 shrink-0">
                    +91
                  </span>
                  <input
                    type="tel"
                    className="flex-1 min-w-0 bg-transparent px-3.5 py-2.5 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 outline-none"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      setError('');
                    }}
                    placeholder="Mobile Number"
                    onKeyDown={(e) => e.key === 'Enter' && handleSendOtp()}
                  />
                  <Phone className="w-4 h-4 text-gray-400 mr-3 shrink-0" />
                </div>
              </div>

              {error && <p className="text-xs text-red-500 animate-fade-in">{error}</p>}

              <button
                type="button"
                onClick={handleSendOtp}
                disabled={loading}
                className="btn-primary w-full"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Sending OTP...
                  </>
                ) : (
                  <>
                    <KeyRound className="w-4 h-4" /> Send OTP
                  </>
                )}
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 p-3 rounded-xl bg-brand-50 dark:bg-brand-500/10 border border-brand-200/60 dark:border-brand-800/40">
                <ShieldCheck className="w-5 h-5 text-brand-600 dark:text-brand-400 shrink-0" />
                <p className="text-xs text-gray-700 dark:text-gray-300">
                  OTP sent to <span className="font-semibold">{phone}</span>
                </p>
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-600 dark:text-gray-400">
                  Enter 6-digit OTP
                </label>
                <div className="grid grid-cols-6 gap-2 mt-2">
                  {otp.map((digit, i) => (
                    <input
                      key={i}
                      ref={(el) => {
                        otpRefs.current[i] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      maxLength={1}
                      value={digit}
                      onChange={(e) => handleOtpChange(i, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(i, e)}
                      className="input h-11 sm:h-12 text-center text-lg font-bold p-0"
                    />
                  ))}
                </div>
              </div>

              {error && <p className="text-xs text-red-500 animate-fade-in">{error}</p>}

              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={resetOtp}
                  className="text-xs font-medium text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 flex items-center gap-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Change number
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (resendTimer > 0 || loading) return;
                    setOtp(['', '', '', '', '', '']);
                    setError('');
                    setLoading(true);
                    try {
                      const res = await apiRequestOtp({ phone: phone.trim(), language });
                      setRequestId(res.request_id);
                      setResendTimer(60);
                    } catch (err: any) {
                      const msg: string = err?.message || 'Failed to resend OTP.';
                      if (msg.includes('429') || msg.toLowerCase().includes('wait')) {
                        setError('Please wait before requesting another OTP.');
                      } else {
                        setError(msg);
                      }
                    } finally {
                      setLoading(false);
                    }
                  }}
                  disabled={resendTimer > 0 || loading}
                  className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline disabled:opacity-50 disabled:no-underline"
                >
                  {resendTimer > 0 ? `Resend in ${resendTimer}s` : 'Resend OTP'}
                </button>
              </div>

              <button
                type="button"
                onClick={handleOtpLogin}
                disabled={loading || otp.some((d) => !d)}
                className="btn-primary w-full"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Verifying...
                  </>
                ) : (
                  'Verify & Login'
                )}
              </button>
            </>
          )}
        </div>
      )}
    </AuthShowcaseShell>
  );
}
