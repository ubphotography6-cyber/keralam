import React from 'react';

interface CircleLoaderProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  tone?: 'brand' | 'light';
  label?: string;
  fullScreen?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CircleLoaderProps['size']>, string> = {
  xs: 'w-3.5 h-3.5 border-2',
  sm: 'w-4 h-4 border-2',
  md: 'w-7 h-7 border-[2.5px]',
  lg: 'w-10 h-10 border-[3px]',
};

const TONE_CLASSES: Record<NonNullable<CircleLoaderProps['tone']>, string> = {
  brand: 'border-[#0B5D46]/20 border-t-[#0B5D46]',
  light: 'border-white/30 border-t-white',
};

export const CircleLoader: React.FC<CircleLoaderProps> = ({
  size = 'md',
  tone = 'brand',
  label,
  fullScreen = false,
  className = '',
}) => {
  const spinner = (
    <span
      role="status"
      aria-label={label || 'Loading'}
      className={`inline-block rounded-full animate-spin shrink-0 ${SIZE_CLASSES[size]} ${TONE_CLASSES[tone]}`}
    />
  );

  if (fullScreen) {
    return (
      <div className={`min-h-[100dvh] w-full flex flex-col items-center justify-center gap-3 bg-[#F7F8F6] px-4 ${className}`}>
        {spinner}
        {label && <span className="text-xs font-medium text-[#5C6963]">{label}</span>}
      </div>
    );
  }

  if (label) {
    return (
      <span className={`inline-flex items-center justify-center gap-2 ${className}`}>
        {spinner}
        <span>{label}</span>
      </span>
    );
  }

  return <span className={`inline-flex items-center justify-center ${className}`}>{spinner}</span>;
};
