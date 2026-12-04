/**
 * Kings Taxi Official Website Configuration
 *
 * Configure the verified Passenger APK URL and official contact channels
 * via environment variables or update this configuration file before deployment.
 * Do not link to unverified or development APK builds.
 */

export interface OfficialContactConfig {
  email: string | null;
  phone: string | null;
  officeAddress: string | null;
  telegramHandle: string | null;
  telegramUrl: string | null;
  whatsappUrl: string | null;
  facebookUrl: string | null;
  instagramUrl: string | null;
}

export interface SiteConfig {
  siteName: string;
  siteUrl: string;
  serviceCity: string;
  companyCredit: string;
  passengerApkUrl: string | null;
  passengerApkFilename: string;
  iosAppStoreUrl: string | null;
  backendApiBaseUrl: string;
  contact: OfficialContactConfig;
}

const rawApkUrl = (process.env.NEXT_PUBLIC_PASSENGER_APK_URL || '').trim();
const rawIosUrl = (process.env.NEXT_PUBLIC_PASSENGER_IOS_URL || '').trim();
const rawPhone = (process.env.NEXT_PUBLIC_OFFICIAL_PHONE || '').trim();
const rawEmail = (process.env.NEXT_PUBLIC_OFFICIAL_EMAIL || 'support@kingstaxi.et').trim();
const rawTelegram = (process.env.NEXT_PUBLIC_TELEGRAM_BOT || 'KingstaxiBot').trim();
const rawWhatsapp = (process.env.NEXT_PUBLIC_WHATSAPP_URL || '').trim();

export const siteConfig: SiteConfig = {
  siteName: 'Kings Taxi',
  siteUrl: (process.env.NEXT_PUBLIC_SITE_URL || 'https://kingstaxi.et').replace(/\/+$/, ''),
  serviceCity: 'Gondar, Amhara Region, Ethiopia',
  companyCredit: 'Ardab Tech Solutions S.C.',
  passengerApkUrl: rawApkUrl || '/download/kings-taxi-passenger.apk',
  passengerApkFilename: 'kings-taxi-passenger.apk',
  iosAppStoreUrl: rawIosUrl || null,
  backendApiBaseUrl: (
    process.env.NEXT_PUBLIC_API_URL || 'https://kings-taxi.onrender.com/api/v1'
  ).replace(/\/+$/, ''),
  contact: {
    email: rawEmail || null,
    phone: rawPhone || null,
    officeAddress: (process.env.NEXT_PUBLIC_OFFICE_ADDRESS || '').trim() || null,
    telegramHandle: rawTelegram ? `@${rawTelegram.replace(/^@/, '')}` : null,
    telegramUrl: rawTelegram ? `https://t.me/${rawTelegram.replace(/^@/, '')}` : null,
    whatsappUrl: rawWhatsapp || null,
    facebookUrl: (process.env.NEXT_PUBLIC_FACEBOOK_URL || '').trim() || null,
    instagramUrl: (process.env.NEXT_PUBLIC_INSTAGRAM_URL || '').trim() || null,
  },
};
