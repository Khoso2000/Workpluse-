import type { LanguageCode } from '../types/workpulse';

export const APP_TIMEZONE = 'Asia/Karachi';
export const APP_CURRENCY = 'PKR';

export function formatPkr(amount: number): string {
  return new Intl.NumberFormat('en-PK', {
    style: 'currency',
    currency: 'PKR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatKarachiTime(date: Date): string {
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: APP_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatKarachiDate(date: Date): string {
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: APP_TIMEZONE,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export interface TranslationDictionary {
  brandName: string;
  platformWorkspace: string;
  companyWorkspace: string;
  employeeWorkspace: string;
  whatsappLoginPreview: string;
  installApp: string;
  karachiTimezoneLabel: string;
  phaseBadge: string;
  languageNote: string;
}

const EN_STRINGS: TranslationDictionary = {
  brandName: 'WorkPulse',
  platformWorkspace: 'Platform Owner',
  companyWorkspace: 'Company Admin',
  employeeWorkspace: 'Employee Portal',
  whatsappLoginPreview: 'WhatsApp Auth',
  installApp: 'Install App',
  karachiTimezoneLabel: 'Asia/Karachi (PKT)',
  phaseBadge: 'Phase 1 Foundation',
  languageNote: 'English active · Urdu localization architecture ready',
};

const UR_STRINGS: TranslationDictionary = {
  brandName: 'WorkPulse',
  platformWorkspace: 'پلیٹ فارم ایڈمن',
  companyWorkspace: 'کمپنی ایڈمن',
  employeeWorkspace: 'ملازم پورٹل',
  whatsappLoginPreview: 'واٹس ایپ لاگ ان',
  installApp: 'ایپ انسٹال کریں',
  karachiTimezoneLabel: 'Asia/Karachi (PKT)',
  phaseBadge: 'فیز 1 فاؤنڈیشن',
  languageNote: 'اردو لوکلائزیشن آرکیٹیکچر فعال پریویو',
};

export function getStrings(lang: LanguageCode): TranslationDictionary {
  return lang === 'ur' ? UR_STRINGS : EN_STRINGS;
}
