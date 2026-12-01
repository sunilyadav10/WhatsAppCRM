/**
 * Contact country (migration 072).
 *
 * `contacts.country` holds an ISO 3166-1 alpha-2 code ("IN", "GB").
 * When a contact is saved without one, the database fills it from the
 * phone number's calling code (trigger `contacts_fill_country`), so
 * WhatsApp, API and import contacts all get a country without any
 * extra step. The team can change it by hand at any time.
 *
 * CALLING_CODES below is the single source for that mapping. The
 * migration's SQL table is generated from it, and a test keeps the two
 * in step, so the browser preview and the saved value always agree.
 */

/**
 * Calling-code prefix -> ISO country. Matched longest prefix first,
 * so "1876" (Jamaica) wins over "1" (United States) and "77"
 * (Kazakhstan) wins over "7" (Russia). Shared codes map to the
 * country most numbers belong to; anything else can be corrected by
 * hand.
 */
export const CALLING_CODES: ReadonlyArray<readonly [string, string]> = [
  // North American Numbering Plan: US by default, Canada and the
  // Caribbean by area code.
  ['1', 'US'],
  ...[
    '204', '226', '236', '249', '250', '257', '263', '289', '306', '343',
    '354', '365', '367', '368', '382', '403', '416', '418', '428', '431',
    '437', '438', '450', '460', '468', '474', '506', '514', '519', '548',
    '579', '581', '584', '587', '600', '604', '613', '639', '647', '672',
    '683', '705', '709', '742', '753', '778', '780', '782', '807', '819',
    '825', '867', '873', '879', '902', '905',
  ].map((area) => [`1${area}`, 'CA'] as const),
  ['1242', 'BS'], ['1246', 'BB'], ['1264', 'AI'], ['1268', 'AG'],
  ['1284', 'VG'], ['1340', 'VI'], ['1345', 'KY'], ['1441', 'BM'],
  ['1473', 'GD'], ['1649', 'TC'], ['1658', 'JM'], ['1664', 'MS'],
  ['1670', 'MP'], ['1671', 'GU'], ['1684', 'AS'], ['1721', 'SX'],
  ['1758', 'LC'], ['1767', 'DM'], ['1784', 'VC'], ['1787', 'PR'],
  ['1809', 'DO'], ['1829', 'DO'], ['1849', 'DO'], ['1868', 'TT'],
  ['1869', 'KN'], ['1876', 'JM'], ['1939', 'PR'],
  // Russia and Kazakhstan share +7.
  ['7', 'RU'], ['76', 'KZ'], ['77', 'KZ'],
  ['20', 'EG'], ['211', 'SS'], ['212', 'MA'], ['213', 'DZ'], ['216', 'TN'],
  ['218', 'LY'], ['220', 'GM'], ['221', 'SN'], ['222', 'MR'], ['223', 'ML'],
  ['224', 'GN'], ['225', 'CI'], ['226', 'BF'], ['227', 'NE'], ['228', 'TG'],
  ['229', 'BJ'], ['230', 'MU'], ['231', 'LR'], ['232', 'SL'], ['233', 'GH'],
  ['234', 'NG'], ['235', 'TD'], ['236', 'CF'], ['237', 'CM'], ['238', 'CV'],
  ['239', 'ST'], ['240', 'GQ'], ['241', 'GA'], ['242', 'CG'], ['243', 'CD'],
  ['244', 'AO'], ['245', 'GW'], ['246', 'IO'], ['248', 'SC'], ['249', 'SD'],
  ['250', 'RW'], ['251', 'ET'], ['252', 'SO'], ['253', 'DJ'], ['254', 'KE'],
  ['255', 'TZ'], ['256', 'UG'], ['257', 'BI'], ['258', 'MZ'], ['260', 'ZM'],
  ['261', 'MG'], ['262', 'RE'], ['263', 'ZW'], ['264', 'NA'], ['265', 'MW'],
  ['266', 'LS'], ['267', 'BW'], ['268', 'SZ'], ['269', 'KM'], ['27', 'ZA'],
  ['290', 'SH'], ['291', 'ER'], ['297', 'AW'], ['298', 'FO'], ['299', 'GL'],
  ['30', 'GR'], ['31', 'NL'], ['32', 'BE'], ['33', 'FR'], ['34', 'ES'],
  ['350', 'GI'], ['351', 'PT'], ['352', 'LU'], ['353', 'IE'], ['354', 'IS'],
  ['355', 'AL'], ['356', 'MT'], ['357', 'CY'], ['358', 'FI'], ['359', 'BG'],
  ['36', 'HU'], ['370', 'LT'], ['371', 'LV'], ['372', 'EE'], ['373', 'MD'],
  ['374', 'AM'], ['375', 'BY'], ['376', 'AD'], ['377', 'MC'], ['378', 'SM'],
  ['380', 'UA'], ['381', 'RS'], ['382', 'ME'], ['383', 'XK'], ['385', 'HR'],
  ['386', 'SI'], ['387', 'BA'], ['389', 'MK'], ['39', 'IT'], ['40', 'RO'],
  ['41', 'CH'], ['420', 'CZ'], ['421', 'SK'], ['423', 'LI'], ['43', 'AT'],
  ['44', 'GB'], ['45', 'DK'], ['46', 'SE'], ['47', 'NO'], ['48', 'PL'],
  ['49', 'DE'], ['500', 'FK'], ['501', 'BZ'], ['502', 'GT'], ['503', 'SV'],
  ['504', 'HN'], ['505', 'NI'], ['506', 'CR'], ['507', 'PA'], ['508', 'PM'],
  ['509', 'HT'], ['51', 'PE'], ['52', 'MX'], ['53', 'CU'], ['54', 'AR'],
  ['55', 'BR'], ['56', 'CL'], ['57', 'CO'], ['58', 'VE'], ['590', 'GP'],
  ['591', 'BO'], ['592', 'GY'], ['593', 'EC'], ['594', 'GF'], ['595', 'PY'],
  ['596', 'MQ'], ['597', 'SR'], ['598', 'UY'], ['599', 'CW'], ['60', 'MY'],
  ['61', 'AU'], ['62', 'ID'], ['63', 'PH'], ['64', 'NZ'], ['65', 'SG'],
  ['66', 'TH'], ['670', 'TL'], ['672', 'NF'], ['673', 'BN'], ['674', 'NR'],
  ['675', 'PG'], ['676', 'TO'], ['677', 'SB'], ['678', 'VU'], ['679', 'FJ'],
  ['680', 'PW'], ['681', 'WF'], ['682', 'CK'], ['683', 'NU'], ['685', 'WS'],
  ['686', 'KI'], ['687', 'NC'], ['688', 'TV'], ['689', 'PF'], ['690', 'TK'],
  ['691', 'FM'], ['692', 'MH'], ['81', 'JP'], ['82', 'KR'], ['84', 'VN'],
  ['850', 'KP'], ['852', 'HK'], ['853', 'MO'], ['855', 'KH'], ['856', 'LA'],
  ['86', 'CN'], ['880', 'BD'], ['886', 'TW'], ['90', 'TR'], ['91', 'IN'],
  ['92', 'PK'], ['93', 'AF'], ['94', 'LK'], ['95', 'MM'], ['960', 'MV'],
  ['961', 'LB'], ['962', 'JO'], ['963', 'SY'], ['964', 'IQ'], ['965', 'KW'],
  ['966', 'SA'], ['967', 'YE'], ['968', 'OM'], ['970', 'PS'], ['971', 'AE'],
  ['972', 'IL'], ['973', 'BH'], ['974', 'QA'], ['975', 'BT'], ['976', 'MN'],
  ['977', 'NP'], ['98', 'IR'], ['992', 'TJ'], ['993', 'TM'], ['994', 'AZ'],
  ['995', 'GE'], ['996', 'KG'], ['998', 'UZ'],
];

const BY_PREFIX = new Map<string, string>(CALLING_CODES);
const MAX_PREFIX = Math.max(...CALLING_CODES.map(([p]) => p.length));

/**
 * Country for a phone number, from its calling code. Accepts any
 * formatting ("+44 7700 900123", "447700900123"). Returns null for an
 * empty value, a number too short to be international, or a code not
 * in the table. Mirrors the SQL function `public.country_from_phone`.
 */
export function countryFromPhone(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length < 8) return null;
  for (let len = Math.min(MAX_PREFIX, digits.length); len > 0; len--) {
    const hit = BY_PREFIX.get(digits.slice(0, len));
    if (hit) return hit;
  }
  return null;
}

/** Every country code the picker offers. */
export const COUNTRY_CODES: readonly string[] = [
  ...new Set(CALLING_CODES.map(([, c]) => c)),
].sort();

const KNOWN = new Set(COUNTRY_CODES);

function displayNames(locale: string): Intl.DisplayNames | null {
  try {
    return new Intl.DisplayNames([locale, 'en'], { type: 'region' });
  } catch {
    return null;
  }
}

/** Localised country name, falling back to the code itself. */
export function countryName(code: string | null | undefined, locale = 'en'): string {
  if (!code) return '';
  const upper = code.toUpperCase();
  try {
    return displayNames(locale)?.of(upper) ?? upper;
  } catch {
    return upper;
  }
}

export interface CountryOption {
  code: string;
  name: string;
}

/** All countries, sorted by their name in `locale`. */
export function countryOptions(locale = 'en'): CountryOption[] {
  return COUNTRY_CODES.map((code) => ({ code, name: countryName(code, locale) })).sort((a, b) =>
    a.name.localeCompare(b.name, locale),
  );
}

const ALIASES: Record<string, string> = {
  uk: 'GB',
  'great britain': 'GB',
  england: 'GB',
  usa: 'US',
  'united states of america': 'US',
  uae: 'AE',
};

/**
 * Turn user or file input into a stored country code. Takes a
 * two-letter code ("in", "GB") or an English country name ("India",
 * "united kingdom"). Returns null when blank or not recognised.
 */
export function normalizeCountry(input: string | null | undefined): string | null {
  const text = (input ?? '').trim();
  if (!text) return null;
  const wanted = text.toLowerCase();
  if (ALIASES[wanted]) return ALIASES[wanted];
  if (/^[a-z]{2}$/i.test(text)) {
    const upper = text.toUpperCase();
    return KNOWN.has(upper) ? upper : null;
  }
  const match = countryOptions('en').find((o) => o.name.toLowerCase() === wanted);
  return match?.code ?? null;
}
