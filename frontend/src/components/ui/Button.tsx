'use client';

import React, { forwardRef } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ButtonVariant = 'primary' | 'violet' | 'outline' | 'secondary' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children?: React.ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  icon?: React.ReactNode;
  fullWidth?: boolean;
  className?: string;
}

const variantStyles: Record<ButtonVariant, string> = {
  primary:
    'bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] border border-[#d8f658] font-semibold',
  violet:
    'bg-[#4e319f] hover:bg-[#5c3cb8] text-[#f7f6fa] border border-white/25 font-semibold',
  outline:
    'bg-[#100e1b] hover:bg-[#171426] border border-white/25 hover:border-[#d8f658] text-[#f7f6fa] hover:text-[#d8f658]',
  secondary:
    'bg-[#171426] hover:bg-[#211d36] border border-white/15 text-[#f7f6fa]',
  danger:
    'bg-[#f87171]/15 hover:bg-[#f87171]/25 text-[#f87171] border border-[#f87171]/50 font-semibold',
  ghost:
    'bg-transparent hover:bg-white/10 text-[#d4d2e3] hover:text-[#f7f6fa] border border-transparent',
};

const sizeStyles: Record<ButtonSize, string> = {
  sm: 'min-h-[36px] px-3.5 text-[11px] gap-1.5',
  md: 'min-h-[44px] px-4.5 text-xs gap-2',
  lg: 'min-h-[48px] px-6 text-xs gap-2.5',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      children,
      variant = 'primary',
      size = 'md',
      isLoading = false,
      icon,
      fullWidth = false,
      className,
      disabled,
      type = 'button',
      ...props
    },
    ref
  ) => {
    const isDisabled = disabled || isLoading;

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        className={cn(
          'inline-flex items-center justify-center rounded-[2px] font-mono uppercase tracking-[0.06em] transition-colors duration-150 select-none disabled:opacity-45 disabled:cursor-not-allowed',
          variantStyles[variant],
          sizeStyles[size],
          fullWidth && 'w-full',
          className
        )}
        {...props}
      >
        {isLoading ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
        ) : icon ? (
          <span className="shrink-0" aria-hidden="true">
            {icon}
          </span>
        ) : null}
        {children && <span>{children}</span>}
      </button>
    );
  }
);

Button.displayName = 'Button';
