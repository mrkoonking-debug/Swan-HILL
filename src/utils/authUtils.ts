import type { ResortSettings, StaffMember, StaffRole } from '../types/pms';

export interface AuthorizedAccountPair {
  id: string;
  email: string;
  phone: string;
  name: string;
  role: StaffRole;
  notes?: string;
}

export interface CanonicalAuthUser {
  uid: string;
  email: string;
  displayName: string;
  phone?: string;
  role?: StaffRole;
}

// Single source of truth for the 3 linked Firebase Auth email <-> phone accounts.
// Passwords are stored exclusively in Firestore (settings/resort_config.staffList), never in code.
export const AUTHORIZED_ACCOUNTS: AuthorizedAccountPair[] = [
  {
    id: 'staff-mrkoonking',
    email: 'mrkoonking@gmail.com',
    phone: '0923985962',
    name: 'พงศกร สุวรรณ์คล',
    role: 'owner',
    notes: 'บัญชีหลัก (Google / Email / เบอร์โทร)',
  },
  {
    id: 'staff-eidonuma',
    email: 'eidonuma@gmail.com',
    phone: '0818632948',
    name: 'อรอุมา สุวรรณ์คล',
    role: 'owner',
    notes: 'บัญชีที่ผูกกับ Google / Email / เบอร์โทร',
  },
  {
    id: 'staff-sayanmira',
    email: 'sayanmira@gmail.com',
    phone: '0813330474',
    name: 'สายัน สุวรรณ์คล',
    role: 'owner',
    notes: 'บัญชีที่ผูกกับ Email / เบอร์โทร',
  },
];

export const AUTHORIZED_EMAILS: string[] = AUTHORIZED_ACCOUNTS.map(a => a.email);

export const normalizeEmail = (email?: string | null): string =>
  (email || '').trim().toLowerCase();

export const normalizePhone = (phone?: string | null): string =>
  (phone || '').replace(/[^0-9]/g, '');

export const getEffectiveAllowedEmails = (settings?: Partial<ResortSettings> | null): string[] => {
  const configured = Array.isArray(settings?.allowedEmails)
    ? settings.allowedEmails.map(normalizeEmail).filter(Boolean)
    : [];
  // Strict fallback: never allow arbitrary emails when allowedEmails is empty
  return configured.length > 0 ? configured : AUTHORIZED_EMAILS;
};

export const isEmailStrictlyAuthorized = (
  email?: string | null,
  settings?: Partial<ResortSettings> | null
): boolean => {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) return false;

  const allowedEmails = getEffectiveAllowedEmails(settings);
  if (!allowedEmails.includes(cleanEmail)) return false;

  const staffList = Array.isArray(settings?.staffList) ? settings.staffList : [];
  const matchedStaff = staffList.find(s => normalizeEmail(s.email) === cleanEmail);
  if (matchedStaff && matchedStaff.isActive === false) return false;

  return true;
};

export const findAccountPairByEmail = (email?: string | null): AuthorizedAccountPair | undefined => {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) return undefined;
  return AUTHORIZED_ACCOUNTS.find(a => a.email === cleanEmail);
};

export const findAccountPairByPhone = (phone?: string | null): AuthorizedAccountPair | undefined => {
  const cleanPhone = normalizePhone(phone);
  if (!cleanPhone) return undefined;
  return AUTHORIZED_ACCOUNTS.find(a => a.phone === cleanPhone);
};

export const resolveStaffIdentity = (staff: Partial<StaffMember>): CanonicalAuthUser => {
  const cleanEmail = normalizeEmail(staff.email);
  const cleanPhone = normalizePhone(staff.phone);
  const pair = findAccountPairByEmail(cleanEmail) || findAccountPairByPhone(cleanPhone);

  const canonicalEmail = cleanEmail || pair?.email || `${cleanPhone}@swanhill.local`;
  const canonicalPhone = cleanPhone || pair?.phone || undefined;
  const canonicalName = staff.name?.trim() || pair?.name || canonicalEmail.split('@')[0];
  const canonicalId = pair?.id || staff.id || `staff-${canonicalPhone || canonicalEmail}`;
  const canonicalRole: StaffRole = staff.role || pair?.role || 'reception';

  return {
    uid: canonicalId,
    email: canonicalEmail,
    displayName: canonicalName,
    phone: canonicalPhone,
    role: canonicalRole,
  };
};

export const resolveFirebaseEmailIdentity = (
  firebaseUser: { uid: string; email?: string | null; displayName?: string | null },
  staffList?: StaffMember[]
): CanonicalAuthUser => {
  const cleanEmail = normalizeEmail(firebaseUser.email);
  const pair = findAccountPairByEmail(cleanEmail);
  const list = Array.isArray(staffList) ? staffList : [];
  const matchedStaff = list.find(s => {
    const sEmail = normalizeEmail(s.email);
    const sPhone = normalizePhone(s.phone);
    return (cleanEmail && sEmail === cleanEmail) || (pair && sPhone === pair.phone);
  });

  if (matchedStaff) {
    return resolveStaffIdentity({
      ...matchedStaff,
      email: matchedStaff.email || cleanEmail,
      name: matchedStaff.name || firebaseUser.displayName || pair?.name,
    });
  }

  return {
    uid: pair?.id || firebaseUser.uid,
    email: cleanEmail,
    displayName: pair?.name || firebaseUser.displayName || cleanEmail.split('@')[0] || 'ผู้ดูแลระบบ',
    phone: pair?.phone,
    role: pair?.role || 'owner',
  };
};

export const readCachedResortSettings = (): Partial<ResortSettings> | null => {
  try {
    const cached = localStorage.getItem('swanhill_settings_v1');
    if (cached) {
      return JSON.parse(cached) as Partial<ResortSettings>;
    }
  } catch {
    // ignore storage errors
  }
  return null;
};
