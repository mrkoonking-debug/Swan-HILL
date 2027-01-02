import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ShoppingCart,
  Package,
  ArrowLeftRight,
  Users,
  Clock,
  Wallet,
  Home,
  LogOut,
  Wifi,
  WifiOff,
  Menu,
  X,
  RotateCw,
  Globe,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { clearAppCacheAndReload } from '../utils/cacheUtils';
import type { AuthUser } from '../App';
import { formatLocalDate } from '../utils/dateUtils';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  subscribeToPosDebtors,
  subscribeToPosProducts,
  subscribeToTodayPosSales,
} from './services/posFirestore';
import type { PosDebtor, PosProduct, PosSale, PosTab } from './types';
import { PosProductsView } from './views/PosProductsView';
import { PosCheckoutView } from './views/PosCheckoutView';
import { PosStockView } from './views/PosStockView';
import { PosDebtorsView } from './views/PosDebtorsView';
import { PosShiftView } from './views/PosShiftView';
import { PosFinanceView } from './views/PosFinanceView';
import { POS_NAV_THEME } from './utils/posTheme';

interface PosAppProps {
  user: AuthUser;
}

const NAV_ITEMS: { id: PosTab; label: string; icon: React.FC<{ className?: string }>; ready: boolean; phase?: string }[] = [
  { id: 'checkout', label: 'ขายหน้าร้าน', icon: ShoppingCart, ready: true },
  { id: 'products', label: 'สินค้า & รับเข้า', icon: Package, ready: true },
  { id: 'stock', label: 'สต็อก & ตัดจ่าย', icon: ArrowLeftRight, ready: true },
  { id: 'debtors', label: 'ลงบิล / ลูกหนี้', icon: Users, ready: true },
  { id: 'shift', label: 'ปิดกะนับเงินสด', icon: Clock, ready: true },
  { id: 'finance', label: 'เงินทุน & กำไร', icon: Wallet, ready: true },
];

const POS_LAST_TAB_KEY = 'swanhill_pos_last_tab_v1';
const VALID_POS_TABS: PosTab[] = [
  'checkout',
  'products',
  'stock',
  'debtors',
  'shift',
  'finance',
];

const parsePosTabFromPath = (pathname: string): PosTab | null => {
  const seg = pathname.replace(/^\/pos\/?/, '').split('/')[0] as PosTab;
  return VALID_POS_TABS.includes(seg) ? seg : null;
};

export const PosApp: React.FC<PosAppProps> = ({ user }) => {
  const isOnline = useOnlineStatus();
  const location = useLocation();
  const navigate = useNavigate();

  // Derive activeTab directly from browser URL (/pos/products, /pos/stock, etc.)
  // so Recache / browser refresh ALWAYS stays on the exact same page!
  const urlTab = parsePosTabFromPath(location.pathname);
  const activeTab: PosTab = urlTab || 'checkout';

  const [resumePromptTab, setResumePromptTab] = useState<PosTab | null>(() => {
    // Only show resume prompt when opening bare /pos (not when already on a specific /pos/<tab>)
    if (parsePosTabFromPath(window.location.pathname)) return null;
    try {
      const saved = localStorage.getItem(POS_LAST_TAB_KEY) as PosTab | null;
      if (saved && saved !== 'checkout' && VALID_POS_TABS.includes(saved)) {
        return saved;
      }
    } catch {
      // Ignore storage errors
    }
    return null;
  });

  const setActiveTab = (next: PosTab) => {
    setResumePromptTab(null);
    try {
      localStorage.setItem(POS_LAST_TAB_KEY, next);
    } catch {
      // Ignore storage errors
    }
    navigate(`/pos/${next}`);
  };
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isClearingCache, setIsClearingCache] = useState(false);
  const [products, setProducts] = useState<PosProduct[]>([]);
  const [debtors, setDebtors] = useState<PosDebtor[]>([]);
  const [todaySales, setTodaySales] = useState<PosSale[]>([]);
  const todayKey = formatLocalDate(new Date());

  useEffect(() => {
    const unsubProducts = subscribeToPosProducts(setProducts);
    const unsubDebtors = subscribeToPosDebtors(setDebtors);
    const unsubSales = subscribeToTodayPosSales(todayKey, setTodaySales);
    return () => {
      unsubProducts();
      unsubDebtors();
      unsubSales();
    };
  }, [todayKey]);

  const currentNav = NAV_ITEMS.find((i) => i.id === activeTab) || NAV_ITEMS[0];

  const handleLogout = async () => {
    localStorage.removeItem('swanhill_staff_session');
    sessionStorage.removeItem('swanhill_staff_session');
    try { await auth.signOut(); } catch {}
    window.location.href = '/login';
  };

  const handleRecache = async () => {
    setIsClearingCache(true);
    // Ensure current tab is in URL before reloading so browser lands right back on this page
    const targetPath = `/pos/${activeTab}`;
    if (window.location.pathname !== targetPath) {
      window.history.replaceState(null, '', targetPath);
    }
    await clearAppCacheAndReload();
  };

  return (
    <div className="fixed inset-0 md:static flex h-[100dvh] w-full max-w-[100vw] bg-[#ECEEF2] text-[#1d1d1f] overflow-hidden overscroll-none font-['Prompt']">
      {/* Desktop Sidebar — iOS Settings Style */}
      <aside className="hidden md:flex w-64 bg-white border-r border-[#D5D9E0] flex-col h-screen sticky top-0 shrink-0 shadow-[2px_0_16px_-8px_rgba(15,23,42,0.08)]">
        <div className="px-5 h-16 border-b border-[#E5E8EE] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src="/swan-hill-dark.png"
              alt="Swan HILL"
              className="h-6 w-auto object-contain"
            />
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#E5F1FF] text-[#0055B8] border border-[#B3D7FF] shrink-0">
              POS
            </span>
          </div>
        </div>

        {/* Mode Switcher back to Resort PMS & Public Page */}
        <div className="p-3.5 border-b border-[#E5E8EE] space-y-2">
          <Link
            to="/dashboard"
            className="w-full h-11 px-4 rounded-full bg-[#F2F4F7] hover:bg-[#E4E7EC] text-[#1d1d1f] text-[13px] font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <Home className="w-4 h-4 text-[#007AFF]" />
            <span>สลับไประบบบ้านพัก</span>
          </Link>
          <Link
            to="/"
            className="w-full h-9 px-4 rounded-full bg-white hover:bg-[#F2F4F7] text-[#475467] border border-black/[0.08] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
          >
            <Globe className="w-3.5 h-3.5 text-[#667085]" />
            <span>ดูหน้าเว็บลูกค้า</span>
          </Link>
        </div>

        <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const theme = POS_NAV_THEME[item.id];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between gap-2.5 pl-1.5 pr-3.5 py-1.5 rounded-full text-[14px] font-semibold transition-all duration-200 cursor-pointer ${
                  isActive
                    ? `${theme.activeBg} ${theme.activeText}`
                    : 'bg-transparent text-[#3A3A3C] hover:bg-[#F2F4F7]'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 shadow-xs ${theme.iconBg}`}
                  >
                    <Icon className="w-[18px] h-[18px]" />
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
                {isActive && (
                  <span className={`w-2 h-2 rounded-full shrink-0 ${theme.dot}`} />
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3.5 border-t border-[#E5E8EE] bg-[#F7F8FA] space-y-2.5">
          <div className="text-[13px] font-medium text-[#475467] truncate px-2">
            {user.displayName || user.email}
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full h-10 rounded-full bg-[#FFEBE9] hover:bg-[#FFD8D4] text-[#C92A2A] border border-[#FFB8B2] text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>ออกจากระบบ</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-[#ECEEF2]">
        {/* Top Bar (Permanently locked at top — never scrolls out of view) */}
        <header className="shrink-0 pt-[env(safe-area-inset-top)] bg-white/95 backdrop-blur-xl border-b border-[#D5D9E0] sticky top-0 z-30 shadow-[0_2px_12px_-6px_rgba(15,23,42,0.08)]">
          <div className="px-3 sm:px-4 md:px-6 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {/* Mobile Hamburger Button */}
              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(true)}
                aria-label="เปิดเมนู"
                className="md:hidden w-10 h-10 rounded-full bg-[#F2F4F7] hover:bg-[#E5E8EE] flex items-center justify-center text-[#1d1d1f] shrink-0 cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>

              <span
                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 shadow-xs ${POS_NAV_THEME[activeTab].iconBg}`}
              >
                {(() => {
                  const ActiveIcon = currentNav.icon;
                  return <ActiveIcon className="w-4.5 h-4.5" />;
                })()}
              </span>
              <div className="min-w-0">
                <h1 className="text-[15px] md:text-lg font-bold text-[#1d1d1f] truncate">
                  {currentNav.label}
                </h1>
                <p className="text-[11px] text-[#667085] hidden sm:block leading-tight">
                  Swan HILL มินิมาร์ท
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Quick 1-Tap Switch to Resort Dashboard */}
              <Link
                to="/dashboard"
                className="h-9 px-2.5 sm:px-3 rounded-full bg-[#EEF5FF] hover:bg-[#DBEAFE] active:scale-95 text-[#1D4ED8] border border-[#93C5FD]/60 text-xs font-semibold inline-flex items-center gap-1.5 transition-all shrink-0"
                title="สลับไปหน้าระบบบ้านพัก"
              >
                <Home className="w-3.5 h-3.5 shrink-0" />
                <span>บ้านพัก</span>
              </Link>

              {/* Recache Button (Mobile & Desktop) */}
              <button
                type="button"
                onClick={() => void handleRecache()}
                disabled={isClearingCache}
                className="h-9 px-3 rounded-full bg-[#F2F4F7] hover:bg-[#E5E8EE] active:scale-95 text-[#344054] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-50"
                title="ล้างแคชและโหลดข้อมูลใหม่ (รีแคช)"
                aria-label="รีแคช"
              >
                <RotateCw className={`w-3.5 h-3.5 shrink-0 ${isClearingCache ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">รีแคช</span>
              </button>

              {/* Online / Offline Status Pill */}
              <span
                className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-xs font-semibold border ${
                  isOnline
                    ? 'bg-[#E6F6EA] text-[#1A7331] border-[#A5DFB3]'
                    : 'bg-[#FFF3E0] text-[#B86000] border-[#FFD699]'
                }`}
              >
                {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                <span>{isOnline ? 'Online' : 'Offline'}</span>
              </span>
            </div>
          </div>
        </header>

        <main className="flex-1 min-w-0 w-full overflow-y-auto overflow-x-hidden overscroll-y-contain p-3 sm:p-5 md:p-6 pb-28 md:pb-8 max-w-6xl mx-auto">
          {resumePromptTab && activeTab === 'checkout' && (() => {
            const targetNav = NAV_ITEMS.find((i) => i.id === resumePromptTab);
            if (!targetNav) return null;
            const TargetIcon = targetNav.icon;
            const targetTheme = POS_NAV_THEME[resumePromptTab];
            return (
              <div className="mb-3.5 rounded-2xl bg-white border border-black/[0.08] px-4 py-3 shadow-[0_4px_18px_-8px_rgba(15,23,42,0.12)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${targetTheme.iconBg}`}
                  >
                    <TargetIcon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-[#1d1d1f] truncate">
                      เมื่อกี้ค้างอยู่ที่หน้า "{targetNav.label}"
                    </p>
                    <p className="text-[11px] text-[#6e6e73]">
                      ต้องการกลับไปทำต่อหน้าเดิม หรือเริ่มขายหน้าร้านใหม่?
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab(resumePromptTab)}
                    className="h-9 px-4 rounded-full bg-[#1d1d1f] hover:bg-black text-white text-xs font-semibold cursor-pointer"
                  >
                    ทำต่อหน้าเดิม
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('checkout')}
                    className="h-9 px-3.5 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] text-xs font-medium cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                </div>
              </div>
            );
          })()}

          {activeTab === 'checkout' ? (
            <PosCheckoutView
              products={products}
              debtors={debtors}
              todaySales={todaySales}
              isOnline={isOnline}
              userName={user.displayName || user.email || 'พนักงาน'}
            />
          ) : activeTab === 'products' ? (
            <PosProductsView
              products={products}
              isOnline={isOnline}
              userName={user.displayName || user.email || 'พนักงาน'}
            />
          ) : activeTab === 'stock' ? (
            <PosStockView
              products={products}
              userName={user.displayName || user.email || 'พนักงาน'}
            />
          ) : activeTab === 'debtors' ? (
            <PosDebtorsView
              debtors={debtors}
              isOnline={isOnline}
              userName={user.displayName || user.email || 'พนักงาน'}
            />
          ) : activeTab === 'shift' ? (
            <PosShiftView
              todaySales={todaySales}
              userName={user.displayName || user.email || 'พนักงาน'}
            />
          ) : (
            <PosFinanceView
              isOnline={isOnline}
              userName={user.displayName || user.email || 'พนักงาน'}
            />
          )}
        </main>
      </div>

      {/* Mobile Floating Frosted-Glass Capsule Bottom Bar (4 frequent shortcuts, matching Resort PMS style) */}
      {(() => {
        const bottomShortcuts: {
          id: PosTab;
          label: string;
          icon: React.FC<{ className?: string }>;
        }[] = [
          { id: 'checkout', label: 'ขายหน้าร้าน', icon: ShoppingCart },
          { id: 'products', label: 'สินค้า', icon: Package },
          { id: 'debtors', label: 'ลงบิล', icon: Users },
          { id: 'shift', label: 'ปิดกะ', icon: Clock },
        ];
        const activeIdx = bottomShortcuts.findIndex((s) => s.id === activeTab);
        const activeTheme =
          activeIdx >= 0 ? POS_NAV_THEME[bottomShortcuts[activeIdx].id] : null;

        return (
          <nav
            aria-label="ทางลัดหลักมือถือ"
            className="md:hidden fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] inset-x-0 z-40 px-3 pointer-events-none flex justify-center"
          >
            <div className="pointer-events-auto w-full max-w-[365px] bg-[#fbfbfd]/92 backdrop-blur-2xl border border-black/[0.08] shadow-[0_12px_36px_rgba(0,0,0,0.08),0_2px_8px_rgba(0,0,0,0.03)] rounded-full p-1.5 relative select-none">
              {/* Sliding Spring Capsule Indicator */}
              <div
                aria-hidden="true"
                className="absolute top-1.5 bottom-1.5 left-1.5 w-[calc((100%-12px)/4)] flex items-center justify-center pointer-events-none z-10 will-change-transform"
                style={{
                  transform: `translate3d(${Math.max(0, activeIdx) * 100}%, 0, 0)`,
                  opacity: activeIdx >= 0 ? 1 : 0,
                  transition:
                    'transform 320ms cubic-bezier(0.34, 1.56, 0.64, 1), opacity 200ms ease',
                }}
              >
                <div
                  className={`w-[92%] h-[92%] rounded-full border border-black/[0.05] transition-colors duration-200 ${
                    activeTheme ? activeTheme.activeBg : 'bg-[#f2f2f7]'
                  }`}
                />
              </div>

              {/* 4 Shortcut Buttons */}
              <div className="grid grid-cols-4 items-center relative z-20">
                {bottomShortcuts.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  const theme = POS_NAV_THEME[item.id];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setIsMobileDrawerOpen(false);
                      }}
                      className="flex flex-col items-center justify-center py-2 px-1 rounded-full transition-all duration-200 active:scale-90 cursor-pointer"
                    >
                      <Icon
                        className={`w-[18px] h-[18px] transition-transform duration-300 ${
                          isActive
                            ? `stroke-[2.5] scale-110 ${theme.activeText}`
                            : 'stroke-2 text-slate-400'
                        }`}
                      />
                      <span
                        className={`text-[10.5px] mt-0.5 tracking-tight whitespace-nowrap transition-colors duration-200 ${
                          isActive
                            ? `font-bold ${theme.activeText}`
                            : 'font-semibold text-slate-400'
                        }`}
                      >
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </nav>
        );
      })()}

      {/* Mobile Left Slide-Out Drawer */}
      <div
        className={`md:hidden fixed inset-0 z-50 transition-opacity duration-250 ${
          isMobileDrawerOpen
            ? 'pointer-events-auto opacity-100'
            : 'pointer-events-none opacity-0'
        }`}
        aria-hidden={!isMobileDrawerOpen}
      >
        {/* Backdrop */}
        <div
          className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
          onClick={() => setIsMobileDrawerOpen(false)}
        />

        {/* Drawer Panel */}
        <aside
          className="absolute top-0 bottom-0 left-0 w-[280px] max-w-[82vw] bg-white shadow-2xl flex flex-col will-change-transform"
          style={{
            transform: isMobileDrawerOpen
              ? 'translate3d(0, 0, 0)'
              : 'translate3d(-100%, 0, 0)',
            transition: 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <div className="px-4 h-16 border-b border-[#E5E8EE] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <img
                src="/swan-hill-dark.png"
                alt="Swan HILL"
                className="h-6 w-auto object-contain"
              />
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#E5F1FF] text-[#0055B8] shrink-0">
                POS
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsMobileDrawerOpen(false)}
              aria-label="ปิดเมนู"
              className="w-9 h-9 rounded-full bg-[#F2F4F7] flex items-center justify-center text-[#475467] cursor-pointer"
            >
              <X className="w-4.5 h-4.5" />
            </button>
          </div>

          <div className="flex-1 p-3.5 space-y-1.5 overflow-y-auto">
            <p className="text-[11px] font-semibold text-[#667085] px-2 pb-1">
              เมนูระบบ POS ทั้งหมด
            </p>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const theme = POS_NAV_THEME[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setIsMobileDrawerOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2.5 pl-1.5 pr-3.5 py-2 rounded-full text-[14px] font-semibold cursor-pointer transition-colors ${
                    isActive
                      ? `${theme.activeBg} ${theme.activeText}`
                      : 'text-[#3A3A3C] hover:bg-[#F2F4F7]'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 shadow-xs ${theme.iconBg}`}
                    >
                      <Icon className="w-[18px] h-[18px]" />
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {isActive && (
                    <span className={`w-2 h-2 rounded-full shrink-0 ${theme.dot}`} />
                  )}
                </button>
              );
            })}

            <div className="border-t border-[#E5E8EE] my-3 pt-3 space-y-2">
              <Link
                to="/dashboard"
                onClick={() => setIsMobileDrawerOpen(false)}
                className="w-full h-11 px-4 rounded-full bg-[#F2F4F7] hover:bg-[#E4E7EC] text-[#1d1d1f] text-[13px] font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <Home className="w-4 h-4 text-[#2563EB]" />
                <span>สลับไประบบบ้านพัก</span>
              </Link>
              <Link
                to="/"
                onClick={() => setIsMobileDrawerOpen(false)}
                className="w-full h-10 px-4 rounded-full bg-white hover:bg-[#F2F4F7] text-[#475467] border border-black/[0.08] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                <Globe className="w-3.5 h-3.5 text-[#667085]" />
                <span>ดูหน้าเว็บลูกค้า</span>
              </Link>
            </div>
          </div>

          <div className="p-4 border-t border-[#E5E8EE] bg-[#F7F8FA] space-y-2.5 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="text-[13px] font-medium text-[#475467] truncate px-2">
              {user.displayName || user.email}
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="w-full h-11 rounded-full bg-[#FFEBE9] hover:bg-[#FFD8D4] text-[#C92A2A] border border-[#FFB8B2] text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>ออกจากระบบ</span>
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
};

export default PosApp;
