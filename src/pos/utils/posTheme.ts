import type { PosTab } from '../types';

export interface PosNavTheme {
  iconBg: string;
  activeBg: string;
  activeText: string;
  activeBorder: string;
  dot: string;
}

export const POS_NAV_THEME: Record<PosTab, PosNavTheme> = {
  checkout: {
    iconBg: 'bg-[#007AFF] text-white',
    activeBg: 'bg-[#E5F1FF]',
    activeText: 'text-[#0055B8]',
    activeBorder: 'border-[#B3D7FF]',
    dot: 'bg-[#007AFF]',
  },
  products: {
    iconBg: 'bg-[#FF9500] text-white',
    activeBg: 'bg-[#FFF3E0]',
    activeText: 'text-[#B86000]',
    activeBorder: 'border-[#FFD699]',
    dot: 'bg-[#FF9500]',
  },
  stock: {
    iconBg: 'bg-[#AF52DE] text-white',
    activeBg: 'bg-[#F5E8FC]',
    activeText: 'text-[#7D2BB0]',
    activeBorder: 'border-[#E0B8F5]',
    dot: 'bg-[#AF52DE]',
  },
  debtors: {
    iconBg: 'bg-[#FF2D55] text-white',
    activeBg: 'bg-[#FFE8EE]',
    activeText: 'text-[#B81437]',
    activeBorder: 'border-[#FFB8C7]',
    dot: 'bg-[#FF2D55]',
  },
  shift: {
    iconBg: 'bg-[#00A9B5] text-white',
    activeBg: 'bg-[#E0F7F9]',
    activeText: 'text-[#006F78]',
    activeBorder: 'border-[#9CE0E6]',
    dot: 'bg-[#00A9B5]',
  },
  finance: {
    iconBg: 'bg-[#28A745] text-white',
    activeBg: 'bg-[#E6F6EA]',
    activeText: 'text-[#1A7331]',
    activeBorder: 'border-[#A5DFB3]',
    dot: 'bg-[#28A745]',
  },
};

export interface PosCategoryStyle {
  bar: string;
  badgeBg: string;
  badgeText: string;
  cardBorder: string;
  cardBg: string;
}

export const getCategoryStyle = (category: string): PosCategoryStyle => {
  switch (category) {
    case 'เครื่องดื่ม':
      return {
        bar: 'bg-[#007AFF]',
        badgeBg: 'bg-[#E5F1FF]',
        badgeText: 'text-[#0055B8]',
        cardBorder: 'border-[#CFE4FF] hover:border-[#007AFF]',
        cardBg: 'bg-[#F7FBFF] hover:bg-[#EDF5FF]',
      };
    case 'ขนม':
      return {
        bar: 'bg-[#FF9500]',
        badgeBg: 'bg-[#FFF3E0]',
        badgeText: 'text-[#B86000]',
        cardBorder: 'border-[#FFE0B2] hover:border-[#FF9500]',
        cardBg: 'bg-[#FFFBF5] hover:bg-[#FFF4E5]',
      };
    case 'อาหารสำเร็จรูป':
      return {
        bar: 'bg-[#FF3B30]',
        badgeBg: 'bg-[#FFEBE9]',
        badgeText: 'text-[#B42318]',
        cardBorder: 'border-[#FFCECA] hover:border-[#FF3B30]',
        cardBg: 'bg-[#FFFAF9] hover:bg-[#FFF0EE]',
      };
    case 'ของใช้':
      return {
        bar: 'bg-[#AF52DE]',
        badgeBg: 'bg-[#F5E8FC]',
        badgeText: 'text-[#7D2BB0]',
        cardBorder: 'border-[#E7CCF7] hover:border-[#AF52DE]',
        cardBg: 'bg-[#FCF8FF] hover:bg-[#F5ECFC]',
      };
    default:
      return {
        bar: 'bg-[#00A9B5]',
        badgeBg: 'bg-[#E0F7F9]',
        badgeText: 'text-[#006F78]',
        cardBorder: 'border-[#B8E8EC] hover:border-[#00A9B5]',
        cardBg: 'bg-[#F5FCFD] hover:bg-[#E8F7F9]',
      };
  }
};
