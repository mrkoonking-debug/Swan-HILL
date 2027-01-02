import type { PosTab } from '../types';

export interface PosNavTheme {
  iconBg: string;
  activeBg: string;
  activeText: string;
  dot: string;
}

export const POS_NAV_THEME: Record<PosTab, PosNavTheme> = {
  checkout: {
    iconBg: 'bg-[#2563EB] text-white',
    activeBg: 'bg-[#EEF5FF]',
    activeText: 'text-[#1D4ED8]',
    dot: 'bg-[#2563EB]',
  },
  products: {
    iconBg: 'bg-[#EA8A00] text-white',
    activeBg: 'bg-[#FFF5E6]',
    activeText: 'text-[#A15C07]',
    dot: 'bg-[#EA8A00]',
  },
  stock: {
    iconBg: 'bg-[#8B5CF6] text-white',
    activeBg: 'bg-[#F5F0FF]',
    activeText: 'text-[#6D28D9]',
    dot: 'bg-[#8B5CF6]',
  },
  debtors: {
    iconBg: 'bg-[#E11D48]/90 text-white',
    activeBg: 'bg-[#FFF0F3]',
    activeText: 'text-[#BE123C]',
    dot: 'bg-[#E11D48]',
  },
  shift: {
    iconBg: 'bg-[#0D9488] text-white',
    activeBg: 'bg-[#EBF8F6]',
    activeText: 'text-[#0F766E]',
    dot: 'bg-[#0D9488]',
  },
  finance: {
    iconBg: 'bg-[#16A34A] text-white',
    activeBg: 'bg-[#ECFDF3]',
    activeText: 'text-[#15803D]',
    dot: 'bg-[#16A34A]',
  },
};

export interface PosCategoryStyle {
  badgeBg: string;
  badgeText: string;
  cardBg: string;
}

// Soft full-card pastel fills — zero thick top bars, zero colored borders
export const getCategoryStyle = (category: string): PosCategoryStyle => {
  switch (category) {
    case 'เครื่องดื่ม':
      return {
        badgeBg: 'bg-white/80',
        badgeText: 'text-[#1D4ED8]',
        cardBg: 'bg-[#EBF4FF] hover:bg-[#DCEBFF]',
      };
    case 'เบียร์ / แอลกอฮอล์':
      return {
        badgeBg: 'bg-white/80',
        badgeText: 'text-[#92400E]',
        cardBg: 'bg-[#FEF3C7] hover:bg-[#FDE68A]',
      };
    case 'ขนม':
      return {
        badgeBg: 'bg-white/80',
        badgeText: 'text-[#A15C07]',
        cardBg: 'bg-[#FFF2E5] hover:bg-[#FFE6CC]',
      };
    case 'อาหารสำเร็จรูป':
      return {
        badgeBg: 'bg-white/80',
        badgeText: 'text-[#BE123C]',
        cardBg: 'bg-[#FFECEF] hover:bg-[#FFDDE2]',
      };
    case 'ของสด / ไข่ / เครื่องปรุง':
      return {
        badgeBg: 'bg-white/80',
        badgeText: 'text-[#15803D]',
        cardBg: 'bg-[#ECFDF3] hover:bg-[#DCFCE7]',
      };
    case 'ของใช้':
    case 'ของใช้ส่วนตัว':
      return {
        badgeBg: 'bg-white/80',
        badgeText: 'text-[#6D28D9]',
        cardBg: 'bg-[#F3ECFF] hover:bg-[#E8DCFF]',
      };
    case 'ซักผ้า / ทำความสะอาด':
      return {
        badgeBg: 'bg-white/80',
        badgeText: 'text-[#0369A1]',
        cardBg: 'bg-[#E0F2FE] hover:bg-[#BAE6FD]',
      };
    case 'อาหารสัตว์':
      return {
        badgeBg: 'bg-white/80',
        badgeText: 'text-[#3F6212]',
        cardBg: 'bg-[#ECFCCB] hover:bg-[#D9F99D]',
      };
    default:
      return {
        badgeBg: 'bg-white/80',
        badgeText: 'text-[#0F766E]',
        cardBg: 'bg-[#E6F7F4] hover:bg-[#D4F0EB]',
      };
  }
};
