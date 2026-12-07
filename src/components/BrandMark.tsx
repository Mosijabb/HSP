import { useId } from 'react';
import { cn } from '@/lib/utils';

/** App mark: a Hansen sphere with its great circles, the target centre and two solvents. */
export function BrandMark({ className }: { className?: string }) {
  const g = `bm${useId().replace(/[^\w-]/g, '')}`;
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn('size-8 shrink-0', className)}>
      <defs>
        <radialGradient id={g} cx="38%" cy="32%" r="75%">
          <stop offset="0" stopColor="#67e8f9" stopOpacity="0.55" />
          <stop offset="1" stopColor="#0e7490" stopOpacity="0.15" />
        </radialGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="#10233a" />
      <circle cx="16" cy="16" r="9.5" fill={`url(#${g})`} stroke="#22d3ee" strokeWidth="1.5" />
      <ellipse
        cx="16"
        cy="16"
        rx="9.5"
        ry="3.6"
        fill="none"
        stroke="#22d3ee"
        strokeOpacity="0.55"
      />
      <ellipse
        cx="16"
        cy="16"
        rx="3.6"
        ry="9.5"
        fill="none"
        stroke="#22d3ee"
        strokeOpacity="0.55"
      />
      <circle cx="16" cy="16" r="1.9" fill="#f2a600" />
      <circle cx="22.6" cy="10.2" r="1.4" fill="#e24d8b" />
      <circle cx="11.2" cy="20.6" r="1.4" fill="#338ced" />
    </svg>
  );
}
