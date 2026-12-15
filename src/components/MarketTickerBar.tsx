import React, { useState, useEffect, useCallback } from 'react';
import { MarketTickerItem } from '../types';
import { RefreshCw, TrendingUp } from 'lucide-react';

function formatTickerPrice(item: MarketTickerItem): string {
  if (item.price === null || item.price === undefined || Number.isNaN(item.price)) {
    return '—';
  }
  return item.price.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export const MarketTickerBar: React.FC = () => {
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

  return (
    <div className="h-[34px] bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[11px] flex items-center justify-between px-3 sm:px-4 select-none theme-surface">
      {/* Left Label */}
      <div className="flex items-center gap-1.5 pr-3 mr-2 border-r border-[var(--border-subtle)] shrink-0">
        <TrendingUp className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
        <span className="font-display font-extrabold tracking-wider text-[var(--text-primary)] uppercase text-[10px] hidden sm:inline">
          MARKETS
        </span>
      </div>

      {/* Horizontal Scrollable Ticker Tape */}
      <div className="flex-1 overflow-x-auto scrollbar-none flex items-center gap-4 sm:gap-5 min-w-0">
        {tickers.length === 0 ? (
          <div className="flex items-center gap-4 font-body text-[var(--text-muted)] font-medium text-[11px] whitespace-nowrap">
            <span>
              Syncing live quotes (NIFTY 50, BANK NIFTY, SENSEX, INDIA VIX, USD/INR, S&amp;P 500, NASDAQ, BRENT, GOLD)...
            </span>
          </div>
        ) : (
          tickers.map((item) => {
            const pct = item.changePercent;
            const isUp = pct !== null && pct > 0;
            const isDown = pct !== null && pct < 0;

            return (
              <div
                key={item.symbol}
                className="flex items-center gap-1.5 whitespace-nowrap shrink-0"
                title={`${item.label} (${item.symbol})`}
              >
                <span className="font-display font-extrabold text-[var(--text-secondary)] tracking-tight text-[10px] uppercase">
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
              </div>
            );
          })
        )}
      </div>

      {/* Refresh Button */}
      <button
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
