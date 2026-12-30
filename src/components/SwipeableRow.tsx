import React, { useRef, useCallback } from 'react';
import { Bookmark, BookmarkCheck, EyeOff } from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';

interface SwipeableRowProps {
  itemId: string;
  sourceKey: string;
  isBookmarked: boolean;
  roundedClass?: string;
  onSwipeBookmark: (id: string) => void;
  onSwipeMute?: (sourceKey: string) => void;
  children: React.ReactNode;
}

const SWIPE_THRESHOLD = 72;
const MAX_DRAG = 108;
const LOCK_DISTANCE = 12;

export const SwipeableRow: React.FC<SwipeableRowProps> = React.memo(
  ({
    itemId,
    sourceKey,
    isBookmarked,
    roundedClass = 'rounded-xl',
    onSwipeBookmark,
    onSwipeMute,
    children,
  }) => {
    const contentRef = useRef<HTMLDivElement | null>(null);
    const rightBgRef = useRef<HTMLDivElement | null>(null);
    const leftBgRef = useRef<HTMLDivElement | null>(null);
    const rightIconRef = useRef<HTMLDivElement | null>(null);
    const leftIconRef = useRef<HTMLDivElement | null>(null);

    const stateRef = useRef<{
      active: boolean;
      pointerId: number;
      startX: number;
      startY: number;
      dx: number;
      locked: 'none' | 'h' | 'v';
      crossed: 'none' | 'right' | 'left';
      suppressClick: boolean;
    }>({
      active: false,
      pointerId: -1,
      startX: 0,
      startY: 0,
      dx: 0,
      locked: 'none',
      crossed: 'none',
      suppressClick: false,
    });

    const resetVisuals = useCallback((animated: boolean) => {
      const content = contentRef.current;
      const rightBg = rightBgRef.current;
      const leftBg = leftBgRef.current;
      if (content) {
        content.style.transition = animated
          ? 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)'
          : 'none';
        content.style.transform = 'translate3d(0px, 0px, 0px)';
      }
      if (rightBg) {
        rightBg.style.opacity = '0';
      }
      if (leftBg) {
        leftBg.style.opacity = '0';
      }
    }, []);

    const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType !== 'touch' || typeof window === 'undefined' || window.innerWidth >= 768) {
        return;
      }
      const st = stateRef.current;
      st.active = true;
      st.pointerId = e.pointerId;
      st.startX = e.clientX;
      st.startY = e.clientY;
      st.dx = 0;
      st.locked = 'none';
      st.crossed = 'none';
      st.suppressClick = false;
      if (contentRef.current) {
        contentRef.current.style.transition = 'none';
      }
    }, []);

    const handlePointerMove = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        const st = stateRef.current;
        if (!st.active || e.pointerId !== st.pointerId || st.locked === 'v') return;

        const rawDx = e.clientX - st.startX;
        const rawDy = e.clientY - st.startY;

        if (st.locked === 'none') {
          if (Math.abs(rawDx) < LOCK_DISTANCE && Math.abs(rawDy) < LOCK_DISTANCE) return;
          if (Math.abs(rawDx) > Math.abs(rawDy) * 1.4) {
            if (rawDx < 0 && !onSwipeMute) {
              st.locked = 'v';
              return;
            }
            st.locked = 'h';
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore if capture unavailable
            }
          } else {
            st.locked = 'v';
            return;
          }
        }

        // Apply slight rubber-band resistance beyond threshold
        let clampedDx = rawDx;
        if (!onSwipeMute && clampedDx < 0) clampedDx = 0;
        const abs = Math.abs(clampedDx);
        const resisted =
          abs <= SWIPE_THRESHOLD
            ? clampedDx
            : Math.sign(clampedDx) *
              (SWIPE_THRESHOLD + (Math.min(abs, MAX_DRAG * 1.5) - SWIPE_THRESHOLD) * 0.35);
        st.dx = Math.max(-MAX_DRAG, Math.min(MAX_DRAG, resisted));

        const content = contentRef.current;
        if (content) {
          content.style.transform = `translate3d(${st.dx}px, 0px, 0px)`;
        }

        const progress = Math.min(1, Math.abs(st.dx) / SWIPE_THRESHOLD);
        if (st.dx > 0) {
          if (rightBgRef.current) rightBgRef.current.style.opacity = String(0.35 + progress * 0.65);
          if (leftBgRef.current) leftBgRef.current.style.opacity = '0';
          if (rightIconRef.current) {
            rightIconRef.current.style.transform = `scale(${0.85 + progress * 0.25})`;
          }
          if (st.dx >= SWIPE_THRESHOLD && st.crossed !== 'right') {
            st.crossed = 'right';
            triggerHaptic('light');
          } else if (st.dx < SWIPE_THRESHOLD && st.crossed === 'right') {
            st.crossed = 'none';
          }
        } else if (st.dx < 0) {
          if (leftBgRef.current) leftBgRef.current.style.opacity = String(0.35 + progress * 0.65);
          if (rightBgRef.current) rightBgRef.current.style.opacity = '0';
          if (leftIconRef.current) {
            leftIconRef.current.style.transform = `scale(${0.85 + progress * 0.25})`;
          }
          if (st.dx <= -SWIPE_THRESHOLD && st.crossed !== 'left') {
            st.crossed = 'left';
            triggerHaptic('medium');
          } else if (st.dx > -SWIPE_THRESHOLD && st.crossed === 'left') {
            st.crossed = 'none';
          }
        }
      },
      [onSwipeMute]
    );

    const finishSwipe = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        const st = stateRef.current;
        if (!st.active || e.pointerId !== st.pointerId) return;

        const wasHorizontal = st.locked === 'h';
        const finalDx = st.dx;
        st.active = false;
        st.locked = 'none';
        st.crossed = 'none';
        st.dx = 0;

        if (wasHorizontal) {
          st.suppressClick = true;
          window.setTimeout(() => {
            stateRef.current.suppressClick = false;
          }, 260);
          resetVisuals(true);

          if (finalDx >= SWIPE_THRESHOLD) {
            onSwipeBookmark(itemId);
          } else if (finalDx <= -SWIPE_THRESHOLD && onSwipeMute) {
            onSwipeMute(sourceKey);
          }
        }
      },
      [itemId, sourceKey, onSwipeBookmark, onSwipeMute, resetVisuals]
    );

    const handleClickCapture = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
      if (stateRef.current.suppressClick) {
        e.preventDefault();
        e.stopPropagation();
        stateRef.current.suppressClick = false;
      }
    }, []);

    return (
      <div
        className={`relative overflow-hidden ${roundedClass}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishSwipe}
        onPointerCancel={finishSwipe}
        onClickCapture={handleClickCapture}
        style={{ touchAction: 'pan-y' }}
      >
        {/* Right Swipe Action: Bookmark */}
        <div
          ref={rightBgRef}
          className="md:hidden absolute inset-0 flex items-center justify-start px-4 bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] pointer-events-none"
          style={{ opacity: 0, transition: 'opacity 140ms ease-out' }}
          aria-hidden="true"
        >
          <div ref={rightIconRef} className="flex items-center gap-1.5 font-display text-[10px] font-extrabold uppercase tracking-wider">
            {isBookmarked ? (
              <BookmarkCheck className="w-4 h-4" />
            ) : (
              <Bookmark className="w-4 h-4" />
            )}
            <span>{isBookmarked ? 'SAVED' : 'SAVE'}</span>
          </div>
        </div>

        {/* Left Swipe Action: Mute Publisher */}
        {onSwipeMute && (
          <div
            ref={leftBgRef}
            className="md:hidden absolute inset-0 flex items-center justify-end px-4 bg-[var(--accent-warning)] text-black pointer-events-none"
            style={{ opacity: 0, transition: 'opacity 140ms ease-out' }}
            aria-hidden="true"
          >
            <div ref={leftIconRef} className="flex items-center gap-1.5 font-display text-[10px] font-extrabold uppercase tracking-wider">
              <span>MUTE</span>
              <EyeOff className="w-4 h-4" />
            </div>
          </div>
        )}

        {/* Foreground Row */}
        <div
          ref={contentRef}
          className="relative"
          style={{ transform: 'translate3d(0px, 0px, 0px)', backfaceVisibility: 'hidden' }}
        >
          {children}
        </div>
      </div>
    );
  }
);

SwipeableRow.displayName = 'SwipeableRow';
