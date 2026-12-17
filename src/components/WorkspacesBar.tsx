import React, { useState, useRef, useEffect } from 'react';
import { DeskWorkspace, RiverFilterState, ViewDensity } from '../types';
import { doesWorkspaceMatchState } from '../lib/workspaces';
import { BookmarkPlus, X, Check, LayoutGrid } from 'lucide-react';

interface WorkspacesBarProps {
  workspaces: DeskWorkspace[];
  filters: RiverFilterState;
  density: ViewDensity;
  onApplyWorkspace: (workspace: DeskWorkspace) => void;
  onSaveWorkspace: (name: string) => void;
  onDeleteWorkspace: (id: string) => void;
}

export const WorkspacesBar: React.FC<WorkspacesBarProps> = ({
  workspaces,
  filters,
  density,
  onApplyWorkspace,
  onSaveWorkspace,
  onDeleteWorkspace,
}) => {
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [draftName, setDraftName] = useState<string>('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isCreating) {
      inputRef.current?.focus();
    }
  }, [isCreating]);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draftName.trim();
    if (!clean) return;
    onSaveWorkspace(clean);
    setDraftName('');
    setIsCreating(false);
  };

  return (
    <div className="w-full flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-2 border-b border-[var(--border-subtle)]">
      <div className="flex items-center gap-1 pr-1.5 shrink-0">
        <LayoutGrid className="w-3 h-3 text-[var(--accent-primary)]" />
        <span className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)] whitespace-nowrap">
          DESKS
        </span>
      </div>

      {workspaces.map((ws, idx) => {
        const isActive = doesWorkspaceMatchState(ws, filters, density);
        const shortcutDigit = idx < 6 ? idx + 1 : null;

        return (
          <div key={ws.id} className="inline-flex items-center shrink-0">
            <button
              type="button"
              onClick={() => onApplyWorkspace(ws)}
              className={`font-display inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider whitespace-nowrap transition-colors border cursor-pointer ${
                !ws.isPreset ? 'rounded-l-md border-r-0' : 'rounded-md'
              } ${
                isActive
                  ? 'wire-accent-btn border-transparent'
                  : 'bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
              }`}
              title={
                shortcutDigit
                  ? `Switch to ${ws.name} (Shortcut: ${shortcutDigit})`
                  : `Switch to ${ws.name}`
              }
            >
              {shortcutDigit && (
                <span
                  className={`hidden xl:inline font-body text-[9px] font-bold tabular-nums px-1 rounded ${
                    isActive
                      ? 'bg-black/20 text-current'
                      : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                  }`}
                >
                  {shortcutDigit}
                </span>
              )}
              <span>{ws.name}</span>
            </button>

            {!ws.isPreset && (
              <button
                type="button"
                onClick={() => onDeleteWorkspace(ws.id)}
                className={`px-1.5 py-1 rounded-r-md border text-[10px] transition-colors cursor-pointer ${
                  isActive
                    ? 'wire-accent-btn border-transparent opacity-90 hover:opacity-100'
                    : 'bg-[var(--bg-elevated)] hover:bg-[var(--accent-urgent-soft)] text-[var(--text-muted)] hover:text-[var(--accent-urgent)] border-[var(--border-subtle)]'
                }`}
                title={`Delete custom desk "${ws.name}"`}
                aria-label={`Delete workspace ${ws.name}`}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        );
      })}

      {/* Inline Save Desk Micro-Input */}
      {isCreating ? (
        <form
          onSubmit={handleCreateSubmit}
          className="inline-flex items-center gap-1 bg-[var(--bg-elevated)] border border-[var(--accent-primary-border)] rounded-md px-1.5 py-0.5 shrink-0"
        >
          <input
            ref={inputRef}
            type="text"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setIsCreating(false);
                setDraftName('');
              }
            }}
            maxLength={24}
            placeholder="Desk name..."
            className="w-28 bg-transparent font-body text-[11px] font-semibold text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!draftName.trim()}
            className="p-0.5 rounded wire-accent-btn disabled:opacity-40 cursor-pointer"
            title="Save workspace"
            aria-label="Confirm save workspace"
          >
            <Check className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => {
              setIsCreating(false);
              setDraftName('');
            }}
            className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            title="Cancel"
            aria-label="Cancel save workspace"
          >
            <X className="w-3 h-3" />
          </button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setIsCreating(true)}
          className="font-display inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--accent-primary)] border border-dashed border-[var(--accent-primary-border)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="Save current filter & view density as a 1-click desk workspace"
        >
          <BookmarkPlus className="w-3 h-3" />
          <span>+ SAVE DESK</span>
        </button>
      )}
    </div>
  );
};
