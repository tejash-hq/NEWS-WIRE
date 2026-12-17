import { NewsItem } from '../types';

export interface TickerDefinition {
  symbol: string;
  label: string;
  matchRegex: RegExp;
  googleSearchQuery: string;
}

export const TICKER_DEFINITIONS: TickerDefinition[] = [
  {
    symbol: '^NSEI',
    label: 'NIFTY 50',
    matchRegex:
      /(?:^|[^a-z0-9])(nifty(?:\s*50)?|nse|dalal street|benchmark indices|indian equities|fii|dii)(?:$|[^a-z0-9])/i,
    googleSearchQuery: 'Nifty 50 NSE Indian stock market',
  },
  {
    symbol: '^NSEBANK',
    label: 'BANK NIFTY',
    matchRegex:
      /(?:^|[^a-z0-9])(bank nifty|nifty bank|hdfc bank|icici bank|sbi|axis bank|kotak|rbi|banking stocks|lenders)(?:$|[^a-z0-9])/i,
    googleSearchQuery: 'Bank Nifty RBI banking stocks India',
  },
  {
    symbol: '^BSESN',
    label: 'SENSEX',
    matchRegex:
      /(?:^|[^a-z0-9])(bse sensex|sensex|bse|dalal street)(?:$|[^a-z0-9])/i,
    googleSearchQuery: 'BSE Sensex Dalal Street India stocks',
  },
  {
    symbol: '^INDIAVIX',
    label: 'INDIA VIX',
    matchRegex:
      /(?:^|[^a-z0-9])(india vix|vix|volatility|f&o|futures|options|derivatives|expiry)(?:$|[^a-z0-9])/i,
    googleSearchQuery: 'India VIX F&O derivatives volatility NSE',
  },
  {
    symbol: 'INR=X',
    label: 'USD/INR',
    matchRegex:
      /(?:^|[^a-z0-9])(rupee|inr|usd\/inr|forex|dollar|fx|currency|rbi intervention)(?:$|[^a-z0-9])/i,
    googleSearchQuery: 'Indian rupee USD INR forex RBI',
  },
  {
    symbol: '^GSPC',
    label: 'S&P 500',
    matchRegex:
      /(?:^|[^a-z0-9])(s&p\s*500|s&p|wall street|dow|us stocks|fed|federal reserve|treasury)(?:$|[^a-z0-9])/i,
    googleSearchQuery: 'S&P 500 Wall Street US stocks Federal Reserve',
  },
  {
    symbol: '^IXIC',
    label: 'NASDAQ',
    matchRegex:
      /(?:^|[^a-z0-9])(nasdaq|wall street|tech stocks|nvidia|apple|microsoft|alphabet|meta|amazon|semiconductor)(?:$|[^a-z0-9])/i,
    googleSearchQuery: 'Nasdaq US tech stocks semiconductor Wall Street',
  },
  {
    symbol: 'BZ=F',
    label: 'BRENT',
    matchRegex:
      /(?:^|[^a-z0-9])(brent|crude|oil|opec|petroleum|refining|ongc|energy prices)(?:$|[^a-z0-9])/i,
    googleSearchQuery: 'Brent crude oil OPEC prices',
  },
  {
    symbol: 'GC=F',
    label: 'GOLD',
    matchRegex:
      /(?:^|[^a-z0-9])(gold|bullion|precious metals|silver|mcx|safe haven|sovereign gold)(?:$|[^a-z0-9])/i,
    googleSearchQuery: 'Gold prices MCX bullion precious metals',
  },
];

const TICKER_MAP = new Map<string, TickerDefinition>(
  TICKER_DEFINITIONS.map((def) => [def.symbol, def])
);

export function getTickerMeta(symbol?: string | null): TickerDefinition | null {
  if (!symbol) return null;
  return TICKER_MAP.get(symbol) || null;
}

export function matchesTickerSymbol(item: NewsItem, symbol?: string | null): boolean {
  if (!symbol) return true;
  const def = TICKER_MAP.get(symbol);
  if (!def) return true;
  const clusterTitles = (item.clusteredSources || []).map((c) => c.title).join(' ');
  const haystack = `${item.title} ${item.summary} ${item.subCategory || ''} ${(item.tags || []).join(' ')} ${clusterTitles}`;
  return def.matchRegex.test(haystack);
}
