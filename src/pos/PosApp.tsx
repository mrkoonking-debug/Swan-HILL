import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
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
} from 'lucide-react';
import { auth } from '../lib/firebase';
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

export const PosApp: React.FC<PosAppProps> = ({ user }) => {
  const isOnline = useOnlineStatus();
  const [activeTab, setActiveTab] = useState<PosTab>('checkout');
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

  return (
    <div className="flex h-screen bg-[#ECEEF2] text-[#1d1d1f] overflow-hidden font-['Prompt']">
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

        {/* Mode Switcher back to Resort PMS */}
        <div className="p-3.5 border-b border-[#E5E8EE]">
          <Link
            to="/dashboard"
            className="w-full h-11 px-4 rounded-2xl bg-[#F2F4F7] hover:bg-[#E4E7EC] border border-[#D5D9E0] text-[#1d1d1f] text-[13px] font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <Home className="w-4 h-4 text-[#007AFF]" />
            <span>สลับไประบบบ้านพัก</span>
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
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-2xl text-[14px] font-semibold border transition-all cursor-pointer ${
                  isActive
                    ? `${theme.activeBg} ${theme.activeText} ${theme.activeBorder} shadow-[0_2px_8px_-4px_rgba(15,23,42,0.12)]`
                    : 'bg-transparent border-transparent text-[#3A3A3C] hover:bg-[#F2F4F7]'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 shadow-xs ${theme.iconBg}`}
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
            className="w-full h-10 rounded-2xl bg-[#FFEBE9] hover:bg-[#FFD8D4] text-[#C92A2A] border border-[#FFB8B2] text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>ออกจากระบบ</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-[#ECEEF2]">
        {/* Top Bar */}
        <header className="bg-white/95 backdrop-blur-xl border-b border-[#D5D9E0] sticky top-0 z-30 shadow-[0_2px_12px_-6px_rgba(15,23,42,0.08)]">
          <div className="px-4 md:px-6 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span
                className={`w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 shadow-xs ${POS_NAV_THEME[activeTab].iconBg}`}
              >
                {(() => {
                  const ActiveIcon = currentNav.icon;
                  return <ActiveIcon className="w-5 h-5" />;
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

            <div className="flex items-center gap-2 shrink-0">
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

              {/* Mobile Mode Switcher */}
              <Link
                to="/dashboard"
                className="md:hidden h-9 px-3 rounded-full bg-[#F2F4F7] border border-[#D5D9E0] text-[#1d1d1f] text-xs font-semibold inline-flex items-center gap-1"
              >
                <Home className="w-3.5 h-3.5 text-[#007AFF]" />
                <span>บ้านพัก</span>
              </Link>
            </div>
          </div>

          {/* Mobile horizontal tab bar with colored icon badges */}
          <div className="md:hidden px-3 pb-3 flex items-center gap-2 overflow-x-auto no-scrollbar">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const theme = POS_NAV_THEME[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`h-10 pl-2 pr-3.5 rounded-2xl text-[13px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border inline-flex items-center gap-2 transition-all ${
                    isActive
                      ? `${theme.activeBg} ${theme.activeText} ${theme.activeBorder} shadow-xs`
                      : 'bg-white border-[#D5D9E0] text-[#3A3A3C]'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-[7px] flex items-center justify-center shrink-0 ${theme.iconBg}`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-5 md:p-6 overflow-y-auto max-w-6xl w-full mx-auto">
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
    </div>
  );
};

export default PosApp;
