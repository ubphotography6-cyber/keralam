import React from 'react';
import { Check, CheckCheck } from 'lucide-react';
import type { Timestamp } from 'firebase/firestore';

export type MessageTickStatus = 'sent' | 'delivered' | 'read';

export function toMillis(value: Timestamp | Date | number | null | undefined): number {
  if (!value) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'object' && 'toMillis' in value && typeof value.toMillis === 'function') {
    return value.toMillis();
  }
  return 0;
}

interface MessageTicksProps {
  status: MessageTickStatus;
  variant?: 'bubble' | 'light';
}

export const MessageTicks: React.FC<MessageTicksProps> = ({
  status,
  variant = 'bubble',
}) => {
  if (status === 'read') {
    return (
      <CheckCheck
        className={`w-3.5 h-3.5 shrink-0 ${
          variant === 'light' ? 'text-[#0284C7]' : 'text-[#38BDF8]'
        }`}
        aria-label="Read"
      />
    );
  }

  const mutedColor = variant === 'light' ? 'text-[#7A8680]' : 'text-white/75';

  if (status === 'delivered') {
    return <CheckCheck className={`w-3.5 h-3.5 shrink-0 ${mutedColor}`} aria-label="Delivered" />;
  }

  return <Check className={`w-3.5 h-3.5 shrink-0 ${mutedColor}`} aria-label="Sent" />;
};
