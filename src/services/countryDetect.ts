export interface CountryOption {
  code: string;
  name: string;
  flag: string;
  timezones: string[];
}

export const SUPPORTED_COUNTRIES: CountryOption[] = [
  { code: 'RU', name: 'Россия', flag: '🇷🇺', timezones: ['Europe/Moscow', 'Europe/Samara', 'Asia/Yekaterinburg', 'Asia/Omsk', 'Asia/Novosibirsk', 'Asia/Krasnoyarsk', 'Asia/Irkutsk', 'Asia/Yakutsk', 'Asia/Vladivostok'] },
  { code: 'BY', name: 'Беларусь', flag: '🇧🇾', timezones: ['Europe/Minsk'] },
  { code: 'KZ', name: 'Казахстан', flag: '🇰🇿', timezones: ['Asia/Almaty', 'Asia/Aqtau', 'Asia/Aqtobe', 'Asia/Atyrau', 'Asia/Oral', 'Asia/Qostanay', 'Asia/Qyzylorda'] },
  { code: 'AM', name: 'Армения', flag: '🇦🇲', timezones: ['Asia/Yerevan'] },
  { code: 'GE', name: 'Грузия', flag: '🇬🇪', timezones: ['Asia/Tbilisi'] },
  { code: 'TR', name: 'Турция', flag: '🇹🇷', timezones: ['Europe/Istanbul'] },
  { code: 'AE', name: 'ОАЭ', flag: '🇦🇪', timezones: ['Asia/Dubai'] },
  { code: 'DE', name: 'Германия', flag: '🇩🇪', timezones: ['Europe/Berlin'] },
  { code: 'US', name: 'США', flag: '🇺🇸', timezones: ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu'] },
  { code: 'UZ', name: 'Узбекистан', flag: '🇺🇿', timezones: ['Asia/Tashkent', 'Asia/Samarkand'] },
  { code: 'RS', name: 'Сербия', flag: '🇷🇸', timezones: ['Europe/Belgrade'] },
  { code: 'TH', name: 'Таиланд', flag: '🇹🇭', timezones: ['Asia/Bangkok'] },
  { code: 'FR', name: 'Франция', flag: '🇫🇷', timezones: ['Europe/Paris'] },
  { code: 'IT', name: 'Италия', flag: '🇮🇹', timezones: ['Europe/Rome'] },
  { code: 'ES', name: 'Испания', flag: '🇪🇸', timezones: ['Europe/Madrid'] },
  { code: 'GB', name: 'Великобритания', flag: '🇬🇧', timezones: ['Europe/London'] },
  { code: 'CN', name: 'Китай', flag: '🇨🇳', timezones: ['Asia/Shanghai'] },
];

/**
 * Zero-dependency country detection based on system timezone name.
 * Kept separate from date-holidays so the initial app bundle stays lightweight.
 */
export function detectCountryFromTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    for (const c of SUPPORTED_COUNTRIES) {
      if (c.timezones.some((t) => tz.includes(t) || t.includes(tz))) {
        return c.code;
      }
    }
    if (tz.includes('Moscow') || tz.includes('Volgograd') || tz.includes('Kirov') || tz.includes('Astrakhan')) return 'RU';
    if (tz.includes('Minsk')) return 'BY';
    if (tz.includes('Almaty')) return 'KZ';
    if (tz.includes('Yerevan')) return 'AM';
    if (tz.includes('Tbilisi')) return 'GE';
    if (tz.includes('Istanbul')) return 'TR';
    if (tz.includes('Dubai')) return 'AE';
    if (tz.includes('Berlin')) return 'DE';
    if (tz.includes('New_York') || tz.includes('Los_Angeles') || tz.includes('Chicago')) return 'US';
    if (tz.includes('Tashkent')) return 'UZ';
    if (tz.includes('Belgrade')) return 'RS';
    if (tz.includes('Bangkok')) return 'TH';
    if (tz.includes('Paris')) return 'FR';
    if (tz.includes('Rome')) return 'IT';
    if (tz.includes('Madrid')) return 'ES';
    if (tz.includes('London')) return 'GB';
  } catch {}
  return 'RU';
}
