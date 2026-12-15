import React from 'react';

interface LiveWireLogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg';
  isLive?: boolean;
}

export const LiveWireLogo: React.FC<LiveWireLogoProps> = ({
  className = '',
  size = 'md',
  isLive = true,
}) => {
  const sizeClasses = {
    sm: 'px-2.5 py-1 text-xs gap-2',
    md: 'px-3 py-1.5 text-sm gap-2',
    lg: 'px-4 py-2 text-base gap-2.5',
  };

  return (
    <div
      className={`inline-flex items-center select-none rounded-lg bg-[var(--bg-elevated)] border theme-surface ${
        isLive
          ? 'border-[var(--accent-urgent-border)]'
          : 'border-[var(--border-subtle)]'
      } ${sizeClasses[size]} ${className}`}
      title="LIVE WIRE — Real-Time Executive News Broadcast Terminal"
    >
      <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
        {isLive && (
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--accent-urgent)] opacity-75" />
        )}
        <span
          className={`relative inline-flex rounded-full h-2 w-2 ${
            isLive ? 'bg-[var(--accent-urgent)]' : 'bg-[var(--text-muted)]'
          }`}
        />
      </span>

      <span className="font-display font-black uppercase tracking-tight text-[var(--text-primary)] whitespace-nowrap leading-none">
        LIVE <span className="text-[var(--accent-urgent)]">WIRE</span>
      </span>
    </div>
  );
};
