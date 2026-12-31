import { NewsItem } from '../types';

/**
 * Strictly escapes XML special characters so SVG data URLs remain valid
 * even when publisher names contain '&', '<', '>', quotes, or apostrophes.
 */
export function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const MAX_LOGO_CACHE_SIZE = 250;
const LOGO_DATA_URL_CACHE = new Map<string, string>();

export function getNewsOutletLogoUrl(sourceName: string = 'LiveWire'): string {
  const src = (sourceName || 'LiveWire').trim() || 'LiveWire';
  const lower = src.toLowerCase();
  const cached = LOGO_DATA_URL_CACHE.get(lower);
  if (cached) return cached;
  const safeSrcUpper = escapeXml(src.toUpperCase().slice(0, 36));

  let brandColor = '#0F172A';
  let accentColor = '#2563EB';
  let subText = 'VERIFIED NEWS DISPATCH';
  let logoSvg = '';

  if (lower.includes('pinkvilla')) {
    brandColor = '#1F0010';
    accentColor = '#EC4899';
    subText = 'CINEMA, CELEBS & ENTERTAINMENT';
    logoSvg = `<g transform="translate(180, 145)">
      <rect x="0" y="0" width="440" height="80" rx="12" fill="#EC4899"/>
      <text x="220" y="56" font-family="Arial, sans-serif" font-weight="900" font-size="46" fill="#FFFFFF" text-anchor="middle" letter-spacing="3">PINKVILLA</text>
    </g>`;
  } else if (lower.includes('variety')) {
    brandColor = '#0F172A';
    accentColor = '#D97706';
    subText = 'THE BUSINESS OF ENTERTAINMENT';
    logoSvg = `<g transform="translate(200, 145)">
      <rect x="0" y="0" width="400" height="80" rx="8" fill="#D97706"/>
      <text x="200" y="56" font-family="Georgia, serif" font-weight="bold" font-size="48" fill="#000000" text-anchor="middle" letter-spacing="4">VARIETY</text>
    </g>`;
  } else if (lower.includes('deadline')) {
    brandColor = '#050505';
    accentColor = '#DC2626';
    subText = 'HOLLYWOOD BREAKING NEWS';
    logoSvg = `<g transform="translate(180, 145)">
      <rect x="0" y="0" width="440" height="80" rx="8" fill="#DC2626"/>
      <text x="220" y="56" font-family="Impact, Arial Black" font-weight="900" font-size="50" fill="#FFFFFF" text-anchor="middle" letter-spacing="4">DEADLINE</text>
    </g>`;
  } else if (lower.includes('bollywood hungama') || lower.includes('hungama')) {
    brandColor = '#1A000A';
    accentColor = '#E11D48';
    subText = 'PREMIER INDIAN CINEMA PORTAL';
    logoSvg = `<g transform="translate(120, 145)">
      <rect x="0" y="0" width="560" height="80" rx="10" fill="#E11D48"/>
      <text x="280" y="54" font-family="Arial, sans-serif" font-weight="900" font-size="36" fill="#FFFFFF" text-anchor="middle" letter-spacing="2">BOLLYWOOD HUNGAMA</text>
    </g>`;
  } else if (lower.includes('hollywood reporter')) {
    brandColor = '#0B132B';
    accentColor = '#0284C7';
    subText = 'GLOBAL ENTERTAINMENT JOURNALISM';
    logoSvg = `<g transform="translate(100, 145)">
      <rect x="0" y="0" width="600" height="80" rx="8" fill="#0284C7"/>
      <text x="300" y="54" font-family="Georgia, serif" font-weight="bold" font-size="34" fill="#FFFFFF" text-anchor="middle" letter-spacing="2">THE HOLLYWOOD REPORTER</text>
    </g>`;
  } else if (lower.includes('bbc')) {
    brandColor = '#121212';
    accentColor = '#BB1919';
    subText = 'WORLDWIDE BROADCAST';
    logoSvg = `<g transform="translate(260, 150)">
      <rect x="0" y="0" width="70" height="70" rx="8" fill="#BB1919"/>
      <text x="35" y="48" font-family="Arial, sans-serif" font-weight="900" font-size="44" fill="#FFFFFF" text-anchor="middle">B</text>
      <rect x="80" y="0" width="70" height="70" rx="8" fill="#BB1919"/>
      <text x="115" y="48" font-family="Arial, sans-serif" font-weight="900" font-size="44" fill="#FFFFFF" text-anchor="middle">B</text>
      <rect x="160" y="0" width="70" height="70" rx="8" fill="#BB1919"/>
      <text x="195" y="48" font-family="Arial, sans-serif" font-weight="900" font-size="44" fill="#FFFFFF" text-anchor="middle">C</text>
    </g>`;
  } else if (lower.includes('ndtv')) {
    brandColor = '#0B0F19';
    accentColor = '#E11B22';
    subText = 'EXPERIENCE. TRUTH. FIRST.';
    logoSvg = `<g transform="translate(250, 145)">
      <rect x="0" y="0" width="300" height="80" rx="12" fill="#E11B22"/>
      <text x="150" y="56" font-family="Arial, sans-serif" font-weight="900" font-size="52" fill="#FFFFFF" text-anchor="middle" letter-spacing="4">NDTV</text>
    </g>`;
  } else if (lower.includes('moneycontrol') || lower.includes('money control')) {
    brandColor = '#071E3D';
    accentColor = '#00A8FF';
    subText = "INDIA'S #1 FINANCE & MARKETS PORTAL";
    logoSvg = `<g transform="translate(180, 135)">
      <path d="M10 65 L90 20 L150 45 L240 10 L300 35 L380 5" fill="none" stroke="#F59E0B" stroke-width="8" stroke-linecap="round"/>
      <text x="220" y="110" font-family="Arial, sans-serif" font-weight="900" font-size="48" fill="#00A8FF" text-anchor="middle">money<tspan fill="#F59E0B">control</tspan></text>
    </g>`;
  } else if (lower.includes('economic times') || lower.includes('et ')) {
    brandColor = '#5B0D0E';
    accentColor = '#D97706';
    subText = 'LEADERSHIP THROUGH KNOWLEDGE';
    logoSvg = `<g transform="translate(150, 145)">
      <rect x="0" y="0" width="500" height="80" rx="8" fill="#3F0809" stroke="#D97706" stroke-width="3"/>
      <text x="250" y="52" font-family="Georgia, serif" font-weight="bold" font-size="34" fill="#FDE68A" text-anchor="middle" letter-spacing="2">THE ECONOMIC TIMES</text>
    </g>`;
  } else if (lower.includes('times of india') || lower.includes('toi')) {
    brandColor = '#0F172A';
    accentColor = '#DC2626';
    subText = 'LET TRUTH PREVAIL';
    logoSvg = `<g transform="translate(140, 145)">
      <rect x="0" y="0" width="520" height="80" rx="10" fill="#DC2626"/>
      <text x="260" y="54" font-family="Times New Roman, serif" font-weight="900" font-size="38" fill="#FFFFFF" text-anchor="middle" letter-spacing="2">THE TIMES OF INDIA</text>
    </g>`;
  } else if (lower.includes('techcrunch') || lower.includes('tech crunch')) {
    brandColor = '#050B08';
    accentColor = '#00A562';
    subText = 'STARTUPS & TECHNOLOGY NEWS';
    logoSvg = `<g transform="translate(190, 135)">
      <rect x="0" y="0" width="90" height="90" rx="12" fill="#00A562"/>
      <text x="45" y="62" font-family="Arial, sans-serif" font-weight="900" font-size="52" fill="#000000" text-anchor="middle">TC</text>
      <text x="270" y="60" font-family="Arial, sans-serif" font-weight="900" font-size="46" fill="#FFFFFF" text-anchor="middle">TechCrunch</text>
    </g>`;
  } else if (lower.includes('cricinfo') || lower.includes('espncricinfo')) {
    brandColor = '#0D131D';
    accentColor = '#D32F2F';
    subText = 'THE HOME OF CRICKET';
    logoSvg = `<g transform="translate(180, 145)">
      <rect x="0" y="0" width="160" height="75" rx="8" fill="#D32F2F"/>
      <text x="80" y="52" font-family="Impact, Arial Black" font-weight="900" font-size="44" fill="#FFFFFF" text-anchor="middle" font-style="italic">ESPN</text>
      <text x="310" y="52" font-family="Arial, sans-serif" font-weight="900" font-size="42" fill="#38BDF8" text-anchor="middle">cricinfo</text>
    </g>`;
  } else if (lower.includes('espn')) {
    brandColor = '#0D1117';
    accentColor = '#CC0000';
    subText = 'THE WORLDWIDE LEADER IN SPORTS';
    logoSvg = `<g transform="translate(260, 145)">
      <rect x="0" y="0" width="280" height="80" rx="10" fill="#CC0000"/>
      <text x="140" y="58" font-family="Impact, Arial Black" font-weight="900" font-size="56" fill="#FFFFFF" text-anchor="middle" font-style="italic">ESPN</text>
    </g>`;
  } else if (lower.includes('reuters')) {
    brandColor = '#131924';
    accentColor = '#FF8000';
    subText = 'GLOBAL UNBIASED JOURNALISM';
    logoSvg = `<g transform="translate(200, 145)">
      <circle cx="40" cy="40" r="14" fill="#FF8000"/>
      <circle cx="80" cy="20" r="10" fill="#FF8000"/>
      <circle cx="80" cy="60" r="10" fill="#FF8000"/>
      <text x="240" y="52" font-family="Arial, sans-serif" font-weight="900" font-size="48" fill="#FFFFFF" text-anchor="middle" letter-spacing="4">REUTERS</text>
    </g>`;
  } else if (lower.includes('hindu')) {
    brandColor = '#0F2042';
    accentColor = '#2563EB';
    subText = "INDIA'S NATIONAL NEWSPAPER SINCE 1878";
    logoSvg = `<g transform="translate(160, 145)">
      <rect x="0" y="0" width="480" height="80" rx="8" fill="#1E3A8A" stroke="#3B82F6" stroke-width="2"/>
      <text x="240" y="54" font-family="Georgia, serif" font-weight="bold" font-size="42" fill="#FFFFFF" text-anchor="middle" letter-spacing="3">THE HINDU</text>
    </g>`;
  } else if (lower.includes('livemint') || lower.includes('mint')) {
    brandColor = '#111827';
    accentColor = '#FF6000';
    subText = 'THINK AHEAD. THINK MINT.';
    logoSvg = `<g transform="translate(220, 145)">
      <rect x="0" y="0" width="360" height="80" rx="12" fill="#FF6000"/>
      <text x="180" y="56" font-family="Arial, sans-serif" font-weight="900" font-size="48" fill="#FFFFFF" text-anchor="middle">live<tspan fill="#000000">mint</tspan></text>
    </g>`;
  } else if (lower.includes('wall street') || lower.includes('wsj')) {
    brandColor = '#0F172A';
    accentColor = '#94A3B8';
    subText = 'BUSINESS & GLOBAL MARKETS';
    logoSvg = `<g transform="translate(100, 145)">
      <rect x="0" y="0" width="600" height="80" rx="8" fill="#1E293B" stroke="#475569" stroke-width="2"/>
      <text x="300" y="52" font-family="Times New Roman, serif" font-weight="bold" font-size="32" fill="#F8FAFC" text-anchor="middle" letter-spacing="1">THE WALL STREET JOURNAL.</text>
    </g>`;
  } else if (lower.includes('al jazeera')) {
    brandColor = '#3B120B';
    accentColor = '#D97706';
    subText = 'GLOBAL NEWS & DISPATCHES';
    logoSvg = `<g transform="translate(200, 145)">
      <rect x="0" y="0" width="400" height="80" rx="10" fill="#D97706"/>
      <text x="200" y="54" font-family="Arial, sans-serif" font-weight="900" font-size="40" fill="#000000" text-anchor="middle" letter-spacing="3">AL JAZEERA</text>
    </g>`;
  } else if (lower.includes('bloomberg')) {
    brandColor = '#000000';
    accentColor = '#FACC15';
    subText = 'FINANCIAL NEWS & MARKET DATA';
    logoSvg = `<g transform="translate(200, 145)">
      <text x="200" y="56" font-family="Arial, sans-serif" font-weight="900" font-size="52" fill="#FACC15" text-anchor="middle">Bloomberg</text>
    </g>`;
  } else if (lower.includes('cnbc')) {
    brandColor = '#0A192F';
    accentColor = '#005596';
    const cnbcTitle = lower.includes('tv18') ? 'CNBC-TV18' : 'CNBC';
    subText = 'FIRST IN BUSINESS WORLDWIDE';
    logoSvg = `<g transform="translate(220, 145)">
      <rect x="0" y="0" width="360" height="80" rx="10" fill="#005596"/>
      <text x="180" y="56" font-family="Arial, sans-serif" font-weight="900" font-size="46" fill="#FFFFFF" text-anchor="middle" letter-spacing="2">${escapeXml(cnbcTitle)}</text>
    </g>`;
  } else if (lower.includes('guardian')) {
    brandColor = '#052962';
    accentColor = '#FFE500';
    subText = 'INDEPENDENT JOURNALISM';
    logoSvg = `<g transform="translate(200, 145)">
      <text x="200" y="54" font-family="Georgia, serif" font-weight="bold" font-size="48" fill="#FFE500" text-anchor="middle">The Guardian</text>
    </g>`;
  } else if (lower.includes('verge')) {
    brandColor = '#0B0F19';
    accentColor = '#E11D48';
    subText = 'TECHNOLOGY, SCIENCE & CULTURE';
    logoSvg = `<g transform="translate(200, 145)">
      <rect x="0" y="0" width="400" height="80" rx="10" fill="#E11D48"/>
      <text x="200" y="54" font-family="Arial, sans-serif" font-weight="900" font-size="44" fill="#FFFFFF" text-anchor="middle" letter-spacing="4">THE VERGE</text>
    </g>`;
  } else if (lower.includes('wired')) {
    brandColor = '#000000';
    accentColor = '#FFFFFF';
    subText = 'IDEAS & INNOVATION';
    logoSvg = `<g transform="translate(240, 145)">
      <rect x="0" y="0" width="320" height="80" rx="4" fill="#FFFFFF"/>
      <text x="160" y="58" font-family="Impact, Arial Black" font-weight="900" font-size="56" fill="#000000" text-anchor="middle" letter-spacing="6">WIRED</text>
    </g>`;
  } else if (lower.includes('financial times') || lower === 'ft') {
    brandColor = '#2C1A1D';
    accentColor = '#FCD0A1';
    subText = 'WITHOUT FEAR AND WITHOUT FAVOUR';
    logoSvg = `<g transform="translate(150, 145)">
      <rect x="0" y="0" width="500" height="80" rx="8" fill="#FCD0A1"/>
      <text x="250" y="54" font-family="Georgia, serif" font-weight="bold" font-size="36" fill="#000000" text-anchor="middle" letter-spacing="2">FINANCIAL TIMES</text>
    </g>`;
  } else if (lower.includes('formula 1') || lower.includes('f1')) {
    brandColor = '#0F172A';
    accentColor = '#E10600';
    subText = 'OFFICIAL MOTORSPORT DISPATCH';
    logoSvg = `<g transform="translate(200, 145)">
      <rect x="0" y="0" width="400" height="80" rx="10" fill="#E10600"/>
      <text x="200" y="56" font-family="Impact, Arial Black" font-weight="900" font-size="52" fill="#FFFFFF" text-anchor="middle" font-style="italic" letter-spacing="3">FORMULA 1</text>
    </g>`;
  } else if (lower.includes('indian express')) {
    brandColor = '#1E1B18';
    accentColor = '#EF4444';
    subText = 'JOURNALISM OF COURAGE';
    logoSvg = `<g transform="translate(140, 145)">
      <rect x="0" y="0" width="520" height="80" rx="8" fill="#EF4444"/>
      <text x="260" y="54" font-family="Georgia, serif" font-weight="bold" font-size="38" fill="#FFFFFF" text-anchor="middle">The Indian Express</text>
    </g>`;
  } else if (lower.includes('business standard')) {
    brandColor = '#2A0812';
    accentColor = '#9F1239';
    subText = 'MARKETS, ECONOMY & POLICY';
    logoSvg = `<g transform="translate(140, 145)">
      <rect x="0" y="0" width="520" height="80" rx="8" fill="#9F1239"/>
      <text x="260" y="54" font-family="Georgia, serif" font-weight="bold" font-size="38" fill="#FFFFFF" text-anchor="middle">Business Standard</text>
    </g>`;
  } else {
    brandColor = '#0F172A';
    accentColor = '#2563EB';
    subText = 'VERIFIED NEWS WIRE';
    const safeDisplayTitle = escapeXml(src.toUpperCase().slice(0, 24));
    logoSvg = `<g transform="translate(150, 145)">
      <rect x="0" y="0" width="500" height="80" rx="12" fill="#1E293B" stroke="#3B82F6" stroke-width="2"/>
      <text x="250" y="54" font-family="Arial, sans-serif" font-weight="bold" font-size="36" fill="#38BDF8" text-anchor="middle" letter-spacing="2">${safeDisplayTitle}</text>
    </g>`;
  }

  const safeSubText = escapeXml(subText);

  const svgContent = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">
    <defs>
      <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${brandColor}"/>
        <stop offset="100%" stop-color="#020617"/>
      </linearGradient>
      <linearGradient id="accentGrad" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="${accentColor}"/>
        <stop offset="100%" stop-color="#38BDF8"/>
      </linearGradient>
      <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
        <path d="M 40 0 L 0 0 0 40" fill="none" stroke="white" stroke-opacity="0.03" stroke-width="1"/>
      </pattern>
    </defs>

    <rect width="800" height="450" fill="url(#bgGrad)"/>
    <rect width="800" height="450" fill="url(#grid)"/>

    <rect x="0" y="0" width="800" height="6" fill="url(#accentGrad)"/>
    <rect x="0" y="444" width="800" height="6" fill="url(#accentGrad)"/>

    ${logoSvg}

    <text x="400" y="275" font-family="Arial, sans-serif" font-weight="700" font-size="16" fill="#94A3B8" text-anchor="middle" letter-spacing="3">${safeSubText}</text>

    <g transform="translate(40, 395)">
      <circle cx="10" cy="10" r="5" fill="#EF4444"/>
      <circle cx="10" cy="10" r="10" fill="#EF4444" fill-opacity="0.3"/>
      <text x="30" y="15" font-family="Arial, sans-serif" font-weight="bold" font-size="14" fill="#E2E8F0" letter-spacing="1">LIVE DISPATCH &#x2022; ${safeSrcUpper}</text>
    </g>
  </svg>`;

  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgContent)}`;
  if (LOGO_DATA_URL_CACHE.size >= MAX_LOGO_CACHE_SIZE) {
    const oldestKey = LOGO_DATA_URL_CACHE.keys().next().value;
    if (oldestKey !== undefined) {
      LOGO_DATA_URL_CACHE.delete(oldestKey);
    }
  }
  LOGO_DATA_URL_CACHE.set(lower, dataUrl);
  return dataUrl;
}

/**
 * Always returns the cached branded SVG logo card of the news outlet for
 * zero-latency, offline-instant rendering on desktop and mobile PWA.
 */
export function getContextualImageUrl(item: Partial<NewsItem>): string {
  const source = item.source || item.author || 'LiveWire';
  return getNewsOutletLogoUrl(source);
}

export function getCuratedStockFallbackUrl(item: Partial<NewsItem>): string {
  const source = item.source || item.author || 'LiveWire';
  return getNewsOutletLogoUrl(source);
}
