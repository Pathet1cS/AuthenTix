import React from 'react';
import { cn } from '@/lib/utils';

export type BadgeVariant = 'success' | 'info' | 'web3' | 'warning' | 'danger' | 'neutral';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  showDot?: boolean;
  className?: string;
  children: React.ReactNode;
}

const variantStyles: Record<BadgeVariant, { badge: string; dot: string }> = {
  success: {
    badge: 'bg-[#4ade80]/15 text-[#4ade80] border-[#4ade80]/40',
    dot: 'bg-[#4ade80]',
  },
  info: {
    badge: 'bg-[#43cae8]/15 text-[#43cae8] border-[#43cae8]/40',
    dot: 'bg-[#43cae8]',
  },
  web3: {
    badge: 'bg-[#d8f658] text-[#07060c] border-[#d8f658] font-semibold',
    dot: 'bg-[#07060c]',
  },
  warning: {
    badge: 'bg-[#fbbf24]/15 text-[#fbbf24] border-[#fbbf24]/45',
    dot: 'bg-[#fbbf24]',
  },
  danger: {
    badge: 'bg-[#f87171]/15 text-[#f87171] border-[#f87171]/45',
    dot: 'bg-[#f87171]',
  },
  neutral: {
    badge: 'bg-[#07060c] text-[#d4d2e3] border-white/20',
    dot: 'bg-[#9d9bb5]',
  },
};

export const Badge: React.FC<BadgeProps> = ({
  variant = 'neutral',
  showDot = false,
  className,
  children,
  ...props
}) => {
  const styles = variantStyles[variant];

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[2px] font-mono text-[11px] font-semibold uppercase tracking-[0.06em] border transition-colors',
        styles.badge,
        className
      )}
      {...props}
    >
      {showDot && (
        <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', styles.dot)} aria-hidden="true" />
      )}
      {children}
    </span>
  );
};
