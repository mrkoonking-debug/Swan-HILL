import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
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
import { Phone, Mail, Lock, Eye, EyeOff, ArrowRight } from 'lucide-react';

interface AuthPageProps {
  onLoginSuccess?: () => void;
}

const REDIRECT_PENDING_KEY = 'swanhill_google_redirect_pending';
const POPUP_TIMEOUT_MS = 15000;

const detectEnvironment = () => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { isInAppWebView: false, isStandalonePwa: false, isMobileBrowser: false };
  }
  const ua = navigator.userAgent || '';
  const isInAppWebView = /\b(Line|FBAN|FBAV|Instagram|MicroMessenger|KAKAOTALK)\b/i.test(ua);
  const isStandalonePwa =
    Boolean(window.matchMedia?.('(display-mode: standalone)').matches) ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  const isMobileBrowser = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  return { isInAppWebView, isStandalonePwa, isMobileBrowser };
};

const getAuthErrorCode = (err: unknown): string => {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  return '';
};

const formatGoogleError = (err: unknown): string => {
  const code = getAuthErrorCode(err);
  const codeSuffix = code ? ` (${code})` : '';
  switch (code) {
    case 'auth/popup-blocked':
      return `เบราว์เซอร์บล็อกหน้าต่าง Google${codeSuffix} กรุณากดแบบเปลี่ยนหน้า (Redirect) หรือใช้อีเมล/เบอร์โทร + รหัสผ่าน`;
    case 'auth/unauthorized-domain':
      return `โดเมนนี้ยังไม่ได้เพิ่มใน Firebase Authorized domains${codeSuffix}`;
    case 'auth/network-request-failed':
      return `เชื่อมต่ออินเทอร์เน็ตไม่สำเร็จ${codeSuffix} กรุณาตรวจสอบสัญญาณเน็ตแล้วลองใหม่`;
    case 'auth/operation-not-supported-in-this-environment':
      return `เบราว์เซอร์นี้ไม่รองรับป๊อปอัป Google${codeSuffix} กรุณาใช้แบบเปลี่ยนหน้าหรืออีเมล/เบอร์โทร + รหัสผ่าน`;
    case 'auth/web-storage-unsupported':
      return `เบราว์เซอร์ปิดการเก็บข้อมูลคุกกี้/Storage${codeSuffix} กรุณาเปิดใช้คุกกี้หรือใช้เบราว์เซอร์หลัก`;
    default:
      return `ไม่สามารถเข้าสู่ระบบด้วย Google ได้${codeSuffix} กรุณาลองใหม่หรือใช้อีเมล/เบอร์โทร + รหัสผ่าน`;
  }
};

export default function AuthPage({ onLoginSuccess }: AuthPageProps) {
  const [loginMode, setLoginMode] = useState<'phone' | 'email'>('phone');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isFormLoading, setIsFormLoading] = useState(false);
  const [showRedirectFallback, setShowRedirectFallback] = useState(false);

  const popupTimeoutRef = useRef<number | null>(null);
  const onLoginSuccessRef = useRef(onLoginSuccess);

  useEffect(() => {
    onLoginSuccessRef.current = onLoginSuccess;
  }, [onLoginSuccess]);

  const clearPopupTimeout = () => {
    if (popupTimeoutRef.current !== null) {
      window.clearTimeout(popupTimeoutRef.current);
      popupTimeoutRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearPopupTimeout();
  }, []);

  // Keep Firebase persistence synced outside the click handler so mobile browsers preserve user gesture for signInWithPopup
  useEffect(() => {
    setPersistence(
      auth,
      rememberMe ? browserLocalPersistence : browserSessionPersistence
    ).catch((err) => {
      console.warn('[AuthPage] setPersistence warning:', err);
    });
  }, [rememberMe]);

  const finishLogin = () => {
    clearPopupTimeout();
    localStorage.removeItem('swanhill_staff_session');
    sessionStorage.removeItem('swanhill_staff_session');
    sessionStorage.removeItem(REDIRECT_PENDING_KEY);
    window.dispatchEvent(new Event('swanhill_auth_changed'));
    if (onLoginSuccessRef.current) {
      onLoginSuccessRef.current();
    }
  };

  // Handle Google Redirect result when returning from signInWithRedirect (Standalone PWA / mobile fallback)
  useEffect(() => {
    let active = true;
    const hadPendingRedirect =
      sessionStorage.getItem(REDIRECT_PENDING_KEY) === '1';

    getRedirectResult(auth)
      .then(async (res) => {
        if (!active) return;
        if (res?.user) {
          const userEmail = normalizeEmail(res.user.email);
          if (!isEmailStrictlyAuthorized(userEmail)) {
            await auth.signOut();
            if (!active) return;
            sessionStorage.removeItem(REDIRECT_PENDING_KEY);
            setIsGoogleLoading(false);
            setError(
              `บัญชี Google (${userEmail || 'ไม่ระบุอีเมล'}) ไม่ได้รับอนุญาตให้เข้าใช้งานระบบ กรุณาใช้อีเมลที่ลงทะเบียนไว้เท่านั้น`
            );
            return;
          }
          finishLogin();
          return;
        }
        if (hadPendingRedirect) {
          sessionStorage.removeItem(REDIRECT_PENDING_KEY);
          setIsGoogleLoading(false);
          setShowRedirectFallback(true);
          setError(
            'ไม่ได้รับผลลัพธ์จาก Google Redirect กรุณาลองใหม่ หรือใช้อีเมล/เบอร์โทร + รหัสผ่านด้านล่าง'
          );
        }
      })
      .catch((err) => {
        if (!active) return;
        console.error('[AuthPage] Google redirect result error:', err);
        sessionStorage.removeItem(REDIRECT_PENDING_KEY);
        setIsGoogleLoading(false);
        setShowRedirectFallback(true);
        setError(formatGoogleError(err));
      });

    return () => {
      active = false;
    };
  }, []);

  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(/[^0-9-\s]/g, '');
    const digits = raw.replace(/[^0-9]/g, '');
    if (digits.length <= 10) {
      setPhone(raw);
    }
  };

  const applyPersistence = async () => {
    await setPersistence(
      auth,
      rememberMe ? browserLocalPersistence : browserSessionPersistence
    );
  };

  // Phone + Password OR Email + Password Login (verified strictly on Firebase Auth backend)
  const handleFormLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsFormLoading(true);

    const cleanInputPassword = pin.trim();
    if (!cleanInputPassword) {
      setError('กรุณากรอกรหัสผ่าน');
      setIsFormLoading(false);
      return;
    }

    let targetEmail = '';
    if (loginMode === 'email') {
      targetEmail = normalizeEmail(email);
      if (!targetEmail || !targetEmail.includes('@')) {
        setError('กรุณากรอกอีเมลให้ถูกต้อง');
        setIsFormLoading(false);
        return;
      }
      if (!isEmailStrictlyAuthorized(targetEmail)) {
        setError('อีเมลนี้ไม่ได้รับอนุญาตให้เข้าใช้งานระบบ Swan HILL');
        setIsFormLoading(false);
        return;
      }
    } else {
      const cleanInputPhone = normalizePhone(phone);
      if (!cleanInputPhone || cleanInputPhone.length < 9) {
        setError('กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง (9-10 หลัก)');
        setIsFormLoading(false);
        return;
      }
      const linkedAccount = findAccountPairByPhone(cleanInputPhone);
      if (!linkedAccount) {
        setError(
          'เบอร์โทรศัพท์หรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบหรือติดต่อผู้ดูแลระบบ Swan HILL'
        );
        setIsFormLoading(false);
        return;
      }
      targetEmail = linkedAccount.email;
    }

    try {
      await applyPersistence();
      const res = await signInWithEmailAndPassword(
        auth,
        targetEmail,
        cleanInputPassword
      );
      const signedEmail = normalizeEmail(res.user.email || targetEmail);

      if (!isEmailStrictlyAuthorized(signedEmail)) {
        await auth.signOut();
        setError('บัญชีนี้ไม่ได้รับอนุญาตให้เข้าใช้งานระบบ');
        setIsFormLoading(false);
        return;
      }

      finishLogin();
    } catch (err: unknown) {
      const code = getAuthErrorCode(err);
      console.error('[AuthPage] Form auth error:', code || err);
      if (code === 'auth/too-many-requests') {
        setError(
          'กรอกรหัสผ่านผิดหลายครั้ง ระบบระงับชั่วคราว กรุณารอสักครู่แล้วลองใหม่'
        );
      } else if (code === 'auth/network-request-failed') {
        setError('เชื่อมต่ออินเทอร์เน็ตไม่สำเร็จ กรุณาตรวจสอบสัญญาณเน็ตแล้วลองใหม่');
      } else if (loginMode === 'email') {
        setError(
          `อีเมลหรือรหัสผ่านไม่ถูกต้อง${code ? ` (${code})` : ''}`
        );
      } else {
        setError('เบอร์โทรศัพท์หรือรหัสผ่านไม่ถูกต้อง');
      }
    } finally {
      setIsFormLoading(false);
    }
  };

  const startGoogleRedirect = async () => {
    clearPopupTimeout();
    setError('');
    setIsGoogleLoading(true);
    try {
      sessionStorage.setItem(REDIRECT_PENDING_KEY, '1');
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      console.error('[AuthPage] Google redirect error:', err);
      sessionStorage.removeItem(REDIRECT_PENDING_KEY);
      setIsGoogleLoading(false);
      setShowRedirectFallback(true);
      setError(formatGoogleError(err));
    }
  };

  // Google Sign-In: preserve synchronous user gesture (no await before signInWithPopup) + PWA redirect + hang timeout
  const handleGoogleLogin = () => {
    clearPopupTimeout();
    setError('');

    const cached = readCachedResortSettings();
    if (cached?.allowGoogleLogin === false) {
      setError(
        'เจ้าของรีสอร์ทได้ปิดการเข้าสู่ระบบด้วย Google ชั่วคราว กรุณาใช้อีเมลหรือเบอร์โทร + รหัสผ่าน'
      );
      return;
    }

    const { isInAppWebView, isStandalonePwa, isMobileBrowser } =
      detectEnvironment();

    if (isInAppWebView) {
      setShowRedirectFallback(true);
      setError(
        'ไม่สามารถล็อกอิน Google ผ่านเบราว์เซอร์ในแอป (LINE/Facebook/IG) ได้ กรุณาเปิดด้วย Safari/Chrome หรือใช้อีเมล/เบอร์โทร + รหัสผ่านด้านล่าง'
      );
      return;
    }

    if (isStandalonePwa) {
      void startGoogleRedirect();
      return;
    }

    setIsGoogleLoading(true);
    let settled = false;

    popupTimeoutRef.current = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      setIsGoogleLoading(false);
      setShowRedirectFallback(true);
      setError(
        'หน้าต่าง Google ไม่เด้งขึ้นมาหรือถูกบล็อก (timeout) กรุณากด "เข้าสู่ระบบ Google แบบเปลี่ยนหน้า" หรือใช้อีเมล/เบอร์โทร + รหัสผ่านด้านล่าง'
      );
    }, POPUP_TIMEOUT_MS);

    signInWithPopup(auth, googleProvider)
      .then(async (res) => {
        clearPopupTimeout();
        settled = true;
        const userEmail = normalizeEmail(res.user.email);

        if (!isEmailStrictlyAuthorized(userEmail)) {
          await auth.signOut();
          setIsGoogleLoading(false);
          setError(
            `บัญชี Google (${userEmail || 'ไม่ระบุอีเมล'}) ไม่ได้รับอนุญาตให้เข้าใช้งานระบบ กรุณาใช้อีเมลที่ลงทะเบียนไว้เท่านั้น`
          );
          return;
        }

        finishLogin();
      })
      .catch(async (err: unknown) => {
        clearPopupTimeout();
        if (settled) return;
        settled = true;

        const code = getAuthErrorCode(err);
        console.error('[AuthPage] Google popup error:', code || err);

        if (
          code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment' ||
          (isMobileBrowser && code === 'auth/internal-error')
        ) {
          await startGoogleRedirect();
          return;
        }

        setIsGoogleLoading(false);
        if (
          code === 'auth/popup-closed-by-user' ||
          code === 'auth/cancelled-popup-request'
        ) {
          if (isMobileBrowser) {
            setShowRedirectFallback(true);
          }
          return;
        }

        setShowRedirectFallback(true);
        setError(formatGoogleError(err));
      });
  };

  const anyLoading = isGoogleLoading || isFormLoading;

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f5f5f7] text-[#1d1d1f] p-4 sm:p-6 font-['Prompt']">
      <div className="w-full max-w-[390px] bg-[#fbfbfd] rounded-[32px] border border-black/[0.06] shadow-[0_20px_50px_-15px_rgba(0,0,0,0.08)] px-6 py-8 sm:px-8 sm:py-9 animate-view-transition">
        {/* Minimal Brand Header */}
        <div className="flex flex-col items-center text-center mb-7">
          <img
            src="/swan-hill-dark.png"
            alt="Swan HILL"
            className="h-11 sm:h-12 w-auto object-contain mb-2.5"
          />
          <p className="text-[13px] text-[#86868b] font-normal">
            ลงชื่อเข้าใช้ระบบจัดการรีสอร์ท
          </p>
        </div>

        {/* Error Pill */}
        {error && (
          <div className="rounded-2xl bg-[#fff2f2] border border-[#ff3b30]/20 text-[#d70015] px-4 py-2.5 text-xs mb-5 text-center leading-relaxed break-words">
            {error}
          </div>
        )}

        {/* 1. Google Sign-In Capsule */}
        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={anyLoading}
          className="w-full h-12 rounded-full bg-[#fbfbfd] hover:bg-[#f2f2f7] active:scale-[0.985] border border-black/[0.12] shadow-[0_1px_2px_rgba(0,0,0,0.04)] text-[#1d1d1f] text-[14px] font-medium flex items-center justify-center gap-2.5 transition-all cursor-pointer disabled:opacity-50"
        >
          <svg className="h-[18px] w-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
          </svg>
          <span>
            {isGoogleLoading ? 'กำลังเชื่อมต่อ Google...' : 'ดำเนินการต่อด้วย Google'}
          </span>
        </button>

        {/* Optional Redirect fallback when popup hangs/blocked */}
        {showRedirectFallback && (
          <button
            type="button"
            disabled={anyLoading}
            onClick={() => void startGoogleRedirect()}
            className="w-full h-10 mt-2.5 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
          >
            <span>เข้าสู่ระบบ Google แบบเปลี่ยนหน้า (Redirect)</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}

        {/* Fallback toggle right under Google button for Standalone PWA / Mobile */}
        <button
          type="button"
          disabled={anyLoading}
          onClick={() => {
            setError('');
            setLoginMode((prev) => (prev === 'phone' ? 'email' : 'phone'));
          }}
          className="w-full h-10 mt-2.5 rounded-full bg-transparent hover:bg-[#f2f2f7] border border-black/[0.08] text-[#6e6e73] hover:text-[#1d1d1f] text-[12.5px] font-medium inline-flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
        >
          {loginMode === 'phone' ? (
            <>
              <Mail className="w-3.5 h-3.5" />
              <span>เข้าสู่ระบบด้วยอีเมลและรหัสผ่าน</span>
            </>
          ) : (
            <>
              <Phone className="w-3.5 h-3.5" />
              <span>สลับไปใช้เบอร์โทรศัพท์และรหัสผ่าน</span>
            </>
          )}
        </button>

        {/* Minimal Hairline Divider */}
        <div className="flex items-center my-5">
          <div className="h-px flex-1 bg-black/[0.08]" />
          <span className="text-[12px] text-[#86868b] px-3">
            {loginMode === 'email' ? 'หรือใช้อีเมลและรหัสผ่าน' : 'หรือใช้เบอร์โทร'}
          </span>
          <div className="h-px flex-1 bg-black/[0.08]" />
        </div>

        {/* 2. Phone / Email + Password Capsule Form */}
        <form onSubmit={handleFormLogin} className="space-y-3">
          {loginMode === 'email' ? (
            <div className="relative">
              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#86868b] pointer-events-none" />
              <input
                type="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="อีเมลผู้ดูแล"
                autoComplete="email"
                required
                className="w-full h-12 pl-11 pr-4 rounded-full bg-[#f5f5f7] focus:bg-white border border-transparent focus:border-black/20 focus:ring-4 focus:ring-black/[0.04] text-[15px] text-[#1d1d1f] placeholder-[#86868b] outline-none transition-all"
              />
            </div>
          ) : (
            <div className="relative">
              <Phone className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#86868b] pointer-events-none" />
              <input
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={handlePhoneChange}
                placeholder="เบอร์โทรศัพท์"
                autoComplete="tel"
                required
                className="w-full h-12 pl-11 pr-4 rounded-full bg-[#f5f5f7] focus:bg-white border border-transparent focus:border-black/20 focus:ring-4 focus:ring-black/[0.04] text-[15px] text-[#1d1d1f] placeholder-[#86868b] outline-none transition-all tracking-wide"
              />
            </div>
          )}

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
            disabled={anyLoading}
            className="w-full h-12 rounded-full bg-[#1d1d1f] hover:bg-black active:scale-[0.985] text-white text-[14px] font-medium shadow-xs transition-all cursor-pointer disabled:opacity-50"
          >
            {isFormLoading ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
          </button>
        </form>

        {/* Minimal Footer */}
        <p className="mt-6 text-center text-[11px] text-[#86868b]">
          เฉพาะบัญชีผู้ดูแล Swan HILL ที่ได้รับอนุญาตเท่านั้น
        </p>
        <div className="mt-3 text-center">
          <Link
            to="/"
            className="text-xs text-[#6e6e73] hover:text-[#1d1d1f] transition-colors"
          >
            ← กลับไปหน้าดูบ้านว่าง
          </Link>
        </div>
      </div>
    </div>
  );
}
