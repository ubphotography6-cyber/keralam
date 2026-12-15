import React, { useEffect, useRef, useState } from 'react';
import { Reply } from 'lucide-react';

interface SwipeableMessageBubbleProps {
  id?: string;
  isMine: boolean;
  highlighted?: boolean;
  onReply: () => void;
  onLongPress: () => void;
  onContextMenu?: (e: React.MouseEvent<HTMLDivElement>) => void;
  onBubbleClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
  className?: string;
  children: React.ReactNode;
}

const SWIPE_THRESHOLD = 46;
const MAX_SWIPE_OFFSET = 64;

export const SwipeableMessageBubble: React.FC<SwipeableMessageBubbleProps> = ({
  id,
  isMine,
  highlighted = false,
  onReply,
  onLongPress,
  onContextMenu,
  onBubbleClick,
  className = '',
  children,
}) => {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const startRef = useRef<{ x: number; y: number } | null>(null);
  const modeRef = useRef<'idle' | 'swiping' | 'scrolling'>('idle');
  const triggeredRef = useRef(false);
  const longPressTimerRef = useRef<number | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearLongPress();
  }, []);

  const resetGesture = (shouldTriggerReply: boolean) => {
    clearLongPress();
    startRef.current = null;
    modeRef.current = 'idle';
    activePointerIdRef.current = null;
    setDragging(false);
    setOffsetX(0);
    const didTrigger = triggeredRef.current;
    triggeredRef.current = false;
    if (shouldTriggerReply && didTrigger) {
      onReply();
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('a, button')) return;

    clearLongPress();
    startRef.current = { x: e.clientX, y: e.clientY };
    modeRef.current = 'idle';
    triggeredRef.current = false;
    activePointerIdRef.current = e.pointerId;

    longPressTimerRef.current = window.setTimeout(() => {
      if (modeRef.current === 'idle') {
        longPressTimerRef.current = null;
        startRef.current = null;
        onLongPress();
      }
    }, 460);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!startRef.current || activePointerIdRef.current !== e.pointerId) return;

    const dx = e.clientX - startRef.current.x;
    const dy = e.clientY - startRef.current.y;

    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      clearLongPress();
    }

    if (modeRef.current === 'scrolling') return;

    if (modeRef.current === 'idle') {
      if (Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx)) {
        modeRef.current = 'scrolling';
        return;
      }
      // Support swipe right on any message (and swipe left on own right-aligned messages)
      const validDirection = dx > 12 || (isMine && dx < -12);
      if (validDirection && Math.abs(dx) > Math.abs(dy) * 1.15) {
        modeRef.current = 'swiping';
        setDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore if capture unavailable
        }
      } else {
        return;
      }
    }

    if (modeRef.current === 'swiping') {
      const clamped =
        dx >= 0
          ? Math.min(dx, MAX_SWIPE_OFFSET)
          : isMine
          ? Math.max(dx, -MAX_SWIPE_OFFSET)
          : 0;
      setOffsetX(clamped);

      const reached = Math.abs(clamped) >= SWIPE_THRESHOLD;
      if (reached && !triggeredRef.current) {
        triggeredRef.current = true;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(12);
        }
      } else if (!reached && triggeredRef.current) {
        triggeredRef.current = false;
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    resetGesture(true);
  };

  const handlePointerCancel = () => {
    resetGesture(false);
  };

  const progress = Math.min(1, Math.abs(offsetX) / SWIPE_THRESHOLD);
  const showLeftBadge = offsetX > 6;
  const showRightBadge = offsetX < -6;

  return (
    <div
      id={id}
      className={`relative flex items-center w-full touch-pan-y ${
        isMine ? 'justify-end' : 'justify-start'
      }`}
    >
      {showLeftBadge && (
        <div
          style={{
            opacity: progress,
            transform: `scale(${0.7 + progress * 0.35})`,
          }}
          className="absolute left-1 z-0 w-7 h-7 rounded-full bg-[#0B5D46]/15 text-[#0B5D46] flex items-center justify-center pointer-events-none"
        >
          <Reply className="w-3.5 h-3.5" />
        </div>
      )}

      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onContextMenu={onContextMenu}
        onClick={onBubbleClick}
        style={{
          transform: `translateX(${offsetX}px)`,
          transition: dragging ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className={`relative z-10 transition-shadow ${
          highlighted ? 'ring-2 ring-[#F6C86E] shadow-md' : ''
        } ${className}`}
      >
        {children}
      </div>

      {showRightBadge && (
        <div
          style={{
            opacity: progress,
            transform: `scale(${0.7 + progress * 0.35})`,
          }}
          className="absolute right-1 z-0 w-7 h-7 rounded-full bg-[#0B5D46]/15 text-[#0B5D46] flex items-center justify-center pointer-events-none"
        >
          <Reply className="w-3.5 h-3.5" />
        </div>
      )}
    </div>
  );
};
