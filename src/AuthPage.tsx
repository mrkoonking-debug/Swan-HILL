import React, { useState } from 'react';
import {
  signInWithEmailAndPassword,
  signInWithPopup,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
} from 'firebase/auth';
import { auth, googleProvider } from './lib/firebase';
import {
  findAccountPairByPhone,
  isEmailStrictlyAuthorized,
  normalizeEmail,
  normalizePhone,
  readCachedResortSettings,
} from './utils/authUtils';
import { Phone, Lock, Eye, EyeOff } from 'lucide-react';

interface AuthPageProps {
  onLoginSuccess?: () => void;
}

export default function AuthPage({ onLoginSuccess }: AuthPageProps) {
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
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

  // Phone + Password Login (verified strictly on Firebase Auth backend)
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

  // Google Sign-In (strictly limited to whitelisted Firebase emails)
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
    <div className="min-h-screen flex items-center justify-center bg-[#f5f5f7] text-[#1d1d1f] p-4 sm:p-6 font-['Prompt'] select-none">
      <div className="w-full max-w-[390px] bg-white rounded-[32px] border border-black/[0.06] shadow-[0_20px_50px_-15px_rgba(0,0,0,0.08)] px-6 py-8 sm:px-8 sm:py-9 animate-view-transition">
        {/* Minimal Brand Header */}
        <div className="flex flex-col items-center text-center mb-7">
          <div className="w-16 h-16 rounded-[20px] overflow-hidden shadow-xs ring-1 ring-black/[0.06] mb-3.5">
            <img
              src="/pwa-192x192.png"
              alt="Swan HILL Logo"
              className="w-full h-full object-cover"
            />
          </div>
          <img
            src="/swan-hill-dark.png"
            alt="Swan HILL"
            className="h-6 object-contain mb-1.5"
          />
          <p className="text-[13px] text-[#86868b] font-normal">
            ลงชื่อเข้าใช้ระบบจัดการรีสอร์ท
          </p>
        </div>

        {/* Error Pill */}
        {error && (
          <div className="rounded-2xl bg-[#fff2f2] border border-[#ff3b30]/20 text-[#d70015] px-4 py-2.5 text-xs mb-5 text-center leading-relaxed">
            {error}
          </div>
        )}

        {/* 1. Google Sign-In Capsule */}
        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={isLoading}
          className="w-full h-12 rounded-full bg-white hover:bg-[#f5f5f7] active:scale-[0.985] border border-black/[0.12] shadow-[0_1px_2px_rgba(0,0,0,0.04)] text-[#1d1d1f] text-[14px] font-medium flex items-center justify-center gap-2.5 transition-all cursor-pointer disabled:opacity-50"
        >
          <svg className="h-[18px] w-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
          </svg>
          <span>ดำเนินการต่อด้วย Google</span>
        </button>

        {/* Minimal Hairline Divider */}
        <div className="flex items-center my-5">
          <div className="h-px flex-1 bg-black/[0.08]" />
          <span className="text-[12px] text-[#86868b] px-3">หรือใช้เบอร์โทร</span>
          <div className="h-px flex-1 bg-black/[0.08]" />
        </div>

        {/* 2. Phone + Password Capsule Form */}
        <form onSubmit={handlePhonePinLogin} className="space-y-3">
          <div className="relative">
            <Phone className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#86868b] pointer-events-none" />
            <input
              type="tel"
              inputMode="numeric"
              value={phone}
              onChange={handlePhoneChange}
              placeholder="เบอร์โทรศัพท์ (08X-XXX-XXXX)"
              autoComplete="tel"
              required
              className="w-full h-12 pl-11 pr-4 rounded-full bg-[#f5f5f7] focus:bg-white border border-transparent focus:border-black/20 focus:ring-4 focus:ring-black/[0.04] text-[15px] text-[#1d1d1f] placeholder-[#86868b] outline-none transition-all tracking-wide"
            />
          </div>

          <div className="relative">
            <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#86868b] pointer-events-none" />
            <input
              type={showPin ? 'text' : 'password'}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="รหัสผ่าน"
              autoComplete="current-password"
              required
              className="w-full h-12 pl-11 pr-12 rounded-full bg-[#f5f5f7] focus:bg-white border border-transparent focus:border-black/20 focus:ring-4 focus:ring-black/[0.04] text-[15px] text-[#1d1d1f] placeholder-[#86868b] outline-none transition-all"
            />
            <button
              type="button"
              onClick={() => setShowPin(!showPin)}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full text-[#86868b] hover:text-[#1d1d1f] hover:bg-black/[0.04] active:scale-95 transition-all cursor-pointer touch-manipulation"
              title={showPin ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
              aria-label={showPin ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
            >
              {showPin ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
            </button>
          </div>

          {/* Apple iOS-style Capsule Switch */}
          <div className="flex items-center justify-between px-2 pt-1 pb-1.5">
            <span className="text-[13px] text-[#6e6e73]">จดจำการเข้าสู่ระบบในเครื่องนี้</span>
            <button
              type="button"
              role="switch"
              aria-checked={rememberMe}
              aria-label="จดจำการเข้าสู่ระบบในเครื่องนี้"
              onClick={() => setRememberMe(!rememberMe)}
              className={`w-10 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
                rememberMe ? 'bg-[#1d1d1f]' : 'bg-black/15'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                  rememberMe ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full h-12 rounded-full bg-[#1d1d1f] hover:bg-black active:scale-[0.985] text-white text-[14px] font-medium shadow-xs transition-all cursor-pointer disabled:opacity-50"
          >
            {isLoading ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
          </button>
        </form>

        {/* Minimal Footer */}
        <p className="mt-6 text-center text-[11px] text-[#86868b]">
          เฉพาะบัญชีผู้ดูแล Swan HILL ที่ได้รับอนุญาตเท่านั้น
        </p>
      </div>
    </div>
  );
}
