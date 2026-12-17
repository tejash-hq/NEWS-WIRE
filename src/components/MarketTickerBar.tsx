import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { MarketTickerItem } from '../types';
import { TICKER_DEFINITIONS } from '../lib/tickerIntelligence';
import { RefreshCw, TrendingUp } from 'lucide-react';

interface MarketTickerBarProps {
  activeTickerSymbol?: string | null;
  onToggleTickerSymbol?: (symbol: string) => void;
}

function formatTickerPrice(item: MarketTickerItem): string {
  if (item.price === null || item.price === undefined || Number.isNaN(item.price)) {
    return '—';
  }
  return item.price.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export const MarketTickerBar: React.FC<MarketTickerBarProps> = ({
  activeTickerSymbol = null,
  onToggleTickerSymbol,
}) => {
  const [tickers, setTickers] = useState<MarketTickerItem[]>([]);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  const fetchTickers = useCallback(async (showSpinner = false) => {
    if (showSpinner) setIsRefreshing(true);
    try {
      const url = showSpinner ? '/api/market-ticker?force=1' : '/api/market-ticker';
      const res = await fetch(url);
      const data = await res.json();
      if (data.success && Array.isArray(data.quotes)) {
        setTickers(data.quotes);
      }
    } catch {
      // silent retry on next interval
    } finally {
      if (showSpinner) setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchTickers(false);

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchTickers(false);
      }
    }, 60000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchTickers(false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [fetchTickers]);

  const displayTickers: MarketTickerItem[] = useMemo(() => {
    if (tickers.length > 0) return tickers;
    return TICKER_DEFINITIONS.map((def) => ({
      symbol: def.symbol,
      label: def.label,
      price: null,
      change: null,
      changePercent: null,
    }));
  }, [tickers]);

  return (
    <div className="h-[34px] bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[11px] flex items-center justify-between px-3 sm:px-4 select-none theme-surface">
      {/* Left Label */}
      <div className="flex items-center gap-1.5 pr-3 mr-2 border-r border-[var(--border-subtle)] shrink-0">
        <TrendingUp className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
        <span className="font-display font-extrabold tracking-wider text-[var(--text-primary)] uppercase text-[10px] hidden sm:inline">
          MARKETS
        </span>
      </div>

      {/* Horizontal Scrollable Interactive Ticker Tape */}
      <div className="flex-1 overflow-x-auto scrollbar-none flex items-center gap-2 sm:gap-2.5 min-w-0">
        {displayTickers.map((item) => {
          const pct = item.changePercent;
          const isUp = pct !== null && pct > 0;
          const isDown = pct !== null && pct < 0;
          const isActive = activeTickerSymbol === item.symbol;

          return (
            <button
              key={item.symbol}
              type="button"
              onClick={() => onToggleTickerSymbol?.(item.symbol)}
              aria-pressed={isActive}
              className={`flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md px-2 py-0.5 border transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary-border)] ring-1 ring-[var(--accent-primary)]'
                  : 'border-transparent hover:bg-[var(--bg-hover)]'
              }`}
              title={
                isActive
                  ? `Clear ${item.label} river filter`
                  : `Filter river dispatches for ${item.label} (${item.symbol})`
              }
            >
              <span
                className={`font-display font-extrabold tracking-tight text-[10px] uppercase ${
                  isActive ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                {item.label}
              </span>
              <span className="font-body font-semibold tabular-nums text-[var(--text-primary)] text-[11px]">
                {formatTickerPrice(item)}
              </span>
              {pct !== null && !Number.isNaN(pct) ? (
                <span
                  className={`font-body font-semibold tabular-nums text-[10px] px-1.5 py-0.5 rounded leading-none ${
                    isUp
                      ? 'text-[var(--accent-positive)] bg-[var(--accent-positive-soft)]'
                      : isDown
                      ? 'text-[var(--accent-urgent)] bg-[var(--accent-urgent-soft)]'
                      : 'text-[var(--text-muted)] bg-[var(--bg-subtle)]'
                  }`}
                >
                  {isUp ? '▲' : isDown ? '▼' : '·'} {Math.abs(pct).toFixed(2)}%
                </span>
              ) : (
                <span className="font-body text-[10px] text-[var(--text-muted)] font-medium">
                  —
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Refresh Button */}
      <button
        type="button"
        onClick={() => fetchTickers(true)}
        disabled={isRefreshing}
        className="ml-2 pl-2.5 border-l border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors shrink-0 cursor-pointer disabled:opacity-50"
        title="Refresh market ticker quotes"
        aria-label="Refresh market ticker"
      >
        <RefreshCw
          className={`w-3 h-3 ${isRefreshing ? 'animate-spin text-[var(--accent-primary)]' : ''}`}
        />
      </button>
    </div>
  );
};
