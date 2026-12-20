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
  Store,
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

interface PosAppProps {
  user: AuthUser;
}

const NAV_ITEMS: { id: PosTab; label: string; icon: React.FC<{ className?: string }>; ready: boolean; phase?: string }[] = [
  { id: 'checkout', label: 'ขายหน้าร้าน', icon: ShoppingCart, ready: true },
  { id: 'products', label: 'สินค้า & รับเข้า', icon: Package, ready: true },
  { id: 'stock', label: 'สต็อก & ตัดจ่าย', icon: ArrowLeftRight, ready: true },
  { id: 'debtors', label: 'ลงบิล / ลูกหนี้', icon: Users, ready: true },
  { id: 'shift', label: 'ปิดกะนับเงินสด', icon: Clock, ready: true },
  { id: 'finance', label: 'เงินทุน & กำไร', icon: Wallet, ready: false, phase: 'Phase 4' },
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
    <div className="flex h-screen bg-[#f5f5f7] text-[#1d1d1f] overflow-hidden font-['Prompt']">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-60 bg-[#fbfbfd] border-r border-black/[0.06] flex-col h-screen sticky top-0 shrink-0">
        <div className="px-5 h-16 border-b border-black/[0.06] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src="/swan-hill-dark.png"
              alt="Swan HILL"
              className="h-6 w-auto object-contain"
            />
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#f2f2f7] text-[#1d1d1f] shrink-0">
              POS
            </span>
          </div>
        </div>

        {/* Mode Switcher back to Resort PMS */}
        <div className="p-3.5 border-b border-black/[0.06]">
          <Link
            to="/dashboard"
            className="w-full h-9 px-3.5 rounded-full bg-[#f2f2f7] hover:bg-black/[0.07] text-[#1d1d1f] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
          >
            <Home className="w-3.5 h-3.5 text-[#6e6e73]" />
            <span>สลับไประบบบ้านพัก</span>
          </Link>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-full text-[13px] font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#1d1d1f] text-[#fbfbfd] shadow-xs'
                    : 'text-[#6e6e73] hover:bg-[#f2f2f7] hover:text-[#1d1d1f]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {!item.ready && item.phase && (
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${
                      isActive ? 'bg-white/20 text-white' : 'bg-black/[0.06] text-[#86868b]'
                    }`}
                  >
                    {item.phase}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3.5 border-t border-black/[0.06] bg-[#f5f5f7]/60 space-y-2.5">
          <div className="text-xs text-[#6e6e73] truncate px-2">
            {user.displayName || user.email}
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full h-9 rounded-full bg-[#fdeff0]/80 hover:bg-[#fdeff0] text-[#b4232c] border border-[#d70015]/15 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>ออกจากระบบ</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-[#f5f5f7]">
        {/* Top Bar */}
        <header className="bg-[#fbfbfd]/85 backdrop-blur-xl border-b border-black/[0.06] sticky top-0 z-30">
          <div className="px-4 md:px-6 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Store className="w-5 h-5 text-[#1d1d1f] shrink-0" />
              <div className="min-w-0">
                <h1 className="text-sm md:text-base font-semibold text-[#1d1d1f] truncate">
                  Swan HILL มินิมาร์ท • {currentNav.label}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* Online / Offline Status Pill */}
              <span
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium border ${
                  isOnline
                    ? 'bg-[#edf8f0] text-[#1d6f3a] border-[#248a3d]/20'
                    : 'bg-[#fff6e5] text-[#9a5b00] border-[#d97706]/25'
                }`}
              >
                {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                <span>{isOnline ? 'Online' : 'Offline'}</span>
              </span>

              {/* Mobile Mode Switcher */}
              <Link
                to="/dashboard"
                className="md:hidden h-8 px-3 rounded-full bg-[#f2f2f7] text-[#1d1d1f] text-xs font-medium inline-flex items-center gap-1"
              >
                <Home className="w-3.5 h-3.5" />
                <span>บ้านพัก</span>
              </Link>
            </div>
          </div>

          {/* Mobile horizontal tab bar */}
          <div className="md:hidden px-3 pb-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`h-8 px-3.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#1d1d1f] text-[#fbfbfd]'
                      : 'bg-[#f2f2f7] text-[#6e6e73]'
                  }`}
                >
                  {item.label}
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
            <div className="bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] p-10 text-center space-y-2 max-w-lg mx-auto mt-8">
              <p className="text-base font-semibold text-[#1d1d1f]">{currentNav.label}</p>
              <p className="text-xs text-[#86868b]">
                โมดูลนี้จะเปิดใช้งานใน {currentNav.phase}
              </p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default PosApp;
