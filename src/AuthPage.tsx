import React, { useState } from 'react';
import {
  signInWithEmailAndPassword,
  signInWithPopup,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence
} from 'firebase/auth';
import { auth, googleProvider } from './lib/firebase';
import {
  findAccountPairByPhone,
  isEmailStrictlyAuthorized,
  normalizeEmail,
  normalizePhone,
  readCachedResortSettings,
} from './utils/authUtils';
import { Phone, Mail, Lock, Eye, EyeOff, ShieldCheck, Sparkles, CheckSquare, Square, UserCheck } from 'lucide-react';

interface AuthPageProps {
  onLoginSuccess?: () => void;
}

export default function AuthPage({ onLoginSuccess }: AuthPageProps) {
  // Prioritize Phone + Password as default method
  const [method, setMethod] = useState<'phone_pin' | 'email'>('phone_pin');

  // Phone + Password States
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  // Email / Password States
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showEmailPassword, setShowEmailPassword] = useState(false);

  // UI States
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Format phone number input nicely on typing (e.g. 0812345678 -> 081-234-5678)
  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.replace(/[^0-9]/g, '').slice(0, 10);
    if (val.length <= 3) {
      setPhone(val);
    } else if (val.length <= 6) {
      setPhone(`${val.slice(0, 3)}-${val.slice(3)}`);
    } else {
      setPhone(`${val.slice(0, 3)}-${val.slice(3, 6)}-${val.slice(6)}`);
    }
  };

  const applyPersistence = async () => {
    await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
  };

  const finishLogin = () => {
    localStorage.removeItem('swanhill_staff_session');
    sessionStorage.removeItem('swanhill_staff_session');
    window.dispatchEvent(new Event('swanhill_auth_changed'));
    if (onLoginSuccess) {
      onLoginSuccess();
    }
  };

  // 1. Phone + Password Login (verified strictly on Firebase Auth backend — ZERO passwords in frontend/Firestore)
  const handlePhonePinLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    const cleanInputPhone = normalizePhone(phone);
    const cleanInputPassword = pin.trim();

    if (!cleanInputPhone || cleanInputPhone.length < 9) {
      setError('กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง (9-10 หลัก)');
      setIsLoading(false);
      return;
    }

    if (!cleanInputPassword) {
      setError('กรุณากรอกรหัสผ่าน');
      setIsLoading(false);
      return;
    }

    const linkedAccount = findAccountPairByPhone(cleanInputPhone);
    if (!linkedAccount) {
      setError('เบอร์โทรศัพท์หรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบหรือติดต่อผู้ดูแลระบบ Swan HILL');
      setIsLoading(false);
      return;
    }

    try {
      await applyPersistence();
      const res = await signInWithEmailAndPassword(auth, linkedAccount.email, cleanInputPassword);
      const signedEmail = normalizeEmail(res.user.email || linkedAccount.email);

      if (!isEmailStrictlyAuthorized(signedEmail)) {
        await auth.signOut();
        setError('บัญชีนี้ไม่ได้รับอนุญาตให้เข้าใช้งานระบบ');
        setIsLoading(false);
        return;
      }

      finishLogin();
    } catch (err: any) {
      console.error('[AuthPage] Phone auth error:', err?.code || err);
      if (err?.code === 'auth/too-many-requests') {
        setError('กรอกรหัสผ่านผิดหลายครั้ง ระบบระงับชั่วคราว กรุณารอสักครู่แล้วลองใหม่');
      } else {
        setError('เบอร์โทรศัพท์หรือรหัสผ่านไม่ถูกต้อง');
      }
    } finally {
      setIsLoading(false);
    }
  };

  // 2. Email + Password Login (verified strictly on Firebase Auth backend + whitelist)
  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    const cleanEmail = normalizeEmail(email);

    if (!isEmailStrictlyAuthorized(cleanEmail)) {
      setError(`อีเมล (${cleanEmail}) ไม่ได้รับอนุญาตให้เข้าใช้งานระบบ อนุญาตเฉพาะอีเมลที่ลงทะเบียนไว้เท่านั้น`);
      setIsLoading(false);
      return;
    }

    try {
      await applyPersistence();
      const res = await signInWithEmailAndPassword(auth, cleanEmail, password);
      const signedEmail = normalizeEmail(res.user.email || cleanEmail);

      if (!isEmailStrictlyAuthorized(signedEmail)) {
        await auth.signOut();
        setError(`อีเมล (${signedEmail}) ไม่ได้รับอนุญาตให้เข้าใช้งานระบบ`);
        setIsLoading(false);
        return;
      }

      finishLogin();
    } catch (err: any) {
      console.error('[AuthPage] Email auth error:', err?.code || err);
      if (err?.code === 'auth/too-many-requests') {
        setError('กรอกรหัสผ่านผิดหลายครั้ง ระบบระงับชั่วคราว กรุณารอสักครู่แล้วลองใหม่');
      } else {
        setError('อีเมลหรือรหัสผ่านไม่ถูกต้อง');
      }
    } finally {
      setIsLoading(false);
    }
  };

  // 3. Google Login (เปิด Popup ทันที + ตรวจ Whitelist เข้มงวด)
  const handleGoogleLogin = async () => {
    setError('');
    setIsLoading(true);

    const cached = readCachedResortSettings();
    if (cached?.allowGoogleLogin === false) {
      setError('เจ้าของรีสอร์ทได้ปิดการเข้าสู่ระบบด้วย Google ชั่วคราว กรุณาใช้เบอร์โทร + รหัสผ่าน');
      setIsLoading(false);
      return;
    }

    try {
      await applyPersistence();
      const res = await signInWithPopup(auth, googleProvider);
      const userEmail = normalizeEmail(res.user.email);

      if (!isEmailStrictlyAuthorized(userEmail)) {
        await auth.signOut();
        setError(`บัญชี Google (${userEmail || 'ไม่ระบุอีเมล'}) ไม่ได้รับอนุญาตให้เข้าใช้งานระบบ กรุณาใช้อีเมลที่ลงทะเบียนไว้เท่านั้น`);
        setIsLoading(false);
        return;
      }

      finishLogin();
    } catch (err: any) {
      console.error('[AuthPage] Google auth error:', err?.code || err);
      if (!err?.message?.includes('popup-closed-by-user') && err?.code !== 'auth/popup-closed-by-user') {
        setError('เกิดข้อผิดพลาดในการเข้าสู่ระบบด้วย Google');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-100 p-3 sm:p-4 font-['Prompt'] relative overflow-hidden select-none">
      {/* Ambient Radial Luxury Glows */}
      <div className="absolute -top-32 -left-32 w-96 h-96 rounded-full bg-emerald-600/15 blur-3xl pointer-events-none" />
      <div className="absolute -bottom-32 -right-32 w-96 h-96 rounded-full bg-cyan-600/15 blur-3xl pointer-events-none" />

      <div className="max-w-md w-full bg-slate-900/95 border border-slate-800 backdrop-blur-2xl rounded-3xl shadow-2xl p-5 sm:p-8 relative z-10 animate-in fade-in zoom-in-95 duration-300">

        {/* Brand Header with Emblem + Typographic Wordmark */}
        <div className="text-center mb-6 flex flex-col items-center">
          <div className="w-18 h-18 sm:w-20 sm:h-20 rounded-2xl overflow-hidden shadow-xl shadow-emerald-500/20 border-2 border-emerald-500/40 bg-slate-950 p-1 mb-3 transition-transform hover:scale-105">
            <img
              src="/pwa-192x192.png"
              alt="Swan HILL Logo"
              className="w-full h-full object-cover rounded-xl"
            />
          </div>

          <img
            src="/swan-hill-white.png"
            alt="Swan HILL"
            className="h-6 sm:h-7 object-contain drop-shadow-md mb-1"
          />

          <div className="flex items-center gap-1.5 text-emerald-400 text-[10px] sm:text-[11px] font-extrabold tracking-widest uppercase">
            <Sparkles className="w-3.5 h-3.5" />
            <span>RESORT MANAGEMENT SYSTEM</span>
          </div>

          <p className="text-xs text-slate-400 font-medium mt-1">
            เข้าสู่ระบบจัดการบ้านพัก การจอง และการเงิน
          </p>
        </div>

        {/* Error Notification */}
        {error && (
          <div className="bg-red-950/50 border border-red-800/80 text-red-300 p-3 rounded-2xl text-xs mb-5 animate-in fade-in flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-red-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Mode Selector Tabs */}
        <div className="flex bg-slate-950/80 p-1 rounded-2xl border border-slate-800 mb-5">
          <button
            type="button"
            onClick={() => {
              setMethod('phone_pin');
              setError('');
            }}
            className={`flex-1 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              method === 'phone_pin'
                ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Phone className="w-3.5 h-3.5" />
            <span>เบอร์โทร + รหัสผ่าน</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMethod('email');
              setError('');
            }}
            className={`flex-1 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              method === 'email'
                ? 'bg-slate-800 text-white shadow-sm border border-slate-700'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            <span>อีเมลผู้ดูแล</span>
          </button>
        </div>

        {/* 1. Phone Number + Password Form */}
        {method === 'phone_pin' ? (
          <form onSubmit={handlePhonePinLogin} className="space-y-4">
            {/* Phone Input */}
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">
                เบอร์โทรศัพท์ผู้ดูแล
              </label>
              <div className="relative">
                <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-emerald-400" />
                <input
                  type="tel"
                  inputMode="numeric"
                  value={phone}
                  onChange={handlePhoneChange}
                  className="w-full pl-11 pr-4 py-3 bg-slate-950 border border-slate-800 rounded-2xl text-base sm:text-lg font-mono font-bold text-white placeholder-slate-600 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all tracking-wide"
                  placeholder="08X-XXX-XXXX"
                  autoComplete="tel"
                  required
                />
              </div>
              <p className="text-[11px] text-slate-500 mt-1 pl-1">
                กรอกเบอร์โทรที่ผูกไว้กับบัญชีรีสอร์ท
              </p>
            </div>

            {/* Password Input */}
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5 flex items-center justify-between">
                <span>รหัสผ่าน (Password)</span>
                <span className="text-[11px] text-emerald-400 font-normal">ยืนยันผ่านหลังบ้าน</span>
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-emerald-400" />
                <input
                  type={showPin ? "text" : "password"}
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  className="w-full pl-11 pr-12 py-3 bg-slate-950 border border-slate-800 rounded-2xl text-base sm:text-lg font-mono font-bold text-emerald-300 placeholder-slate-600 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all tracking-wider"
                  placeholder="กรอกรหัสผ่านของคุณ"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPin(!showPin)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-emerald-300 active:scale-95 p-2 rounded-xl transition-colors cursor-pointer touch-manipulation"
                  title={showPin ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                  aria-label={showPin ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                >
                  {showPin ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            {/* Remember Me Checkbox */}
            <div
              onClick={() => setRememberMe(!rememberMe)}
              className="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80 cursor-pointer select-none hover:bg-slate-950 transition-colors"
            >
              <button
                type="button"
                className="text-emerald-400 flex items-center justify-center shrink-0"
              >
                {rememberMe ? (
                  <CheckSquare className="w-5 h-5 fill-emerald-500/20 text-emerald-400 stroke-[2.5]" />
                ) : (
                  <Square className="w-5 h-5 text-slate-500" />
                )}
              </button>
              <div className="flex flex-col">
                <span className="text-xs font-bold text-slate-200">
                  จดจำการเข้าสู่ระบบไว้ในเครื่องนี้
                </span>
                <span className="text-[11px] text-slate-400">
                  เปิดแอพรอบต่อไปเข้าใช้งานได้ทันที ไม่ต้องกรอกซ้ำ
                </span>
              </div>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 active:scale-95 text-white font-bold text-sm py-3.5 rounded-2xl shadow-lg shadow-emerald-500/25 transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2 mt-2"
            >
              <UserCheck className="w-4 h-4 stroke-[2.5]" />
              <span>{isLoading ? 'กำลังตรวจสอบ...' : 'เข้าสู่ระบบด้วยเบอร์โทร'}</span>
            </button>

            {/* Quick Google Sign-in Alternative */}
            <div className="pt-2">
              <div className="relative flex py-2 items-center">
                <div className="flex-grow border-t border-slate-800"></div>
                <span className="shrink-0 mx-3 text-[11px] text-slate-500">หรือ</span>
                <div className="flex-grow border-t border-slate-800"></div>
              </div>
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={isLoading}
                className="w-full flex items-center justify-center gap-2.5 bg-slate-950 hover:bg-slate-800/80 active:scale-95 border border-slate-800 text-slate-200 text-xs font-bold py-3 rounded-2xl transition-all cursor-pointer shadow-sm"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24">
                  <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                  <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                  <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                  <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                </svg>
                <span>เข้าสู่ระบบด่วนด้วย Google</span>
              </button>
            </div>
          </form>
        ) : (
          /* 2. Email + Password Form */
          <form onSubmit={handleEmailLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">อีเมล (Email)</label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all"
                  placeholder="name@gmail.com"
                  autoComplete="email"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">รหัสผ่าน (Password)</label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                <input
                  type={showEmailPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-12 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all font-mono"
                  placeholder="••••••••"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowEmailPassword(!showEmailPassword)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-emerald-300 active:scale-95 p-2 rounded-lg transition-colors cursor-pointer touch-manipulation"
                  title={showEmailPassword ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                  aria-label={showEmailPassword ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                >
                  {showEmailPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Remember Me Checkbox */}
            <div
              onClick={() => setRememberMe(!rememberMe)}
              className="flex items-center gap-2 cursor-pointer select-none py-1"
            >
              <button type="button" className="text-emerald-400">
                {rememberMe ? <CheckSquare className="w-4 h-4 text-emerald-400" /> : <Square className="w-4 h-4 text-slate-500" />}
              </button>
              <span className="text-xs text-slate-300 font-medium">จดจำบัญชีไว้ในเครื่องนี้</span>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 active:scale-95 text-white font-bold text-xs py-3 rounded-xl shadow-lg shadow-emerald-500/20 transition-all cursor-pointer disabled:opacity-50"
            >
              {isLoading ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ (Sign In)'}
            </button>

            {/* Google Sign-in */}
            <div className="pt-2">
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={isLoading}
                className="w-full flex items-center justify-center gap-2 bg-slate-950 hover:bg-slate-800/80 active:scale-95 border border-slate-800 text-slate-300 text-xs font-bold py-2.5 rounded-xl transition-all cursor-pointer shadow-xs"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24">
                  <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                  <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                  <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                  <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                </svg>
                <span>เข้าสู่ระบบด้วย Google</span>
              </button>
            </div>
          </form>
        )}

        {/* Security Reassurance Footer */}
        <div className="mt-6 pt-4 border-t border-slate-800/80 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          <span>ความปลอดภัยสูง • ตรวจรหัสผ่านบนระบบหลังบ้าน Firebase Auth</span>
        </div>

      </div>
    </div>
  );
}
