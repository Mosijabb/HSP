import { cn } from '@/lib/utils';

/**
 * App mark: the corner of the Hansen-space box, the solubility sphere with its equator and
 * centre, one solvent inside (good) and one outside (poor).
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn('size-7 shrink-0', className)}>
      <rect width="32" height="32" rx="7" fill="#121619" />
      <path d="M6 6.5V26H25.5" fill="none" stroke="#3a4247" strokeWidth="1.1" />
      <circle
        cx="17"
        cy="15.5"
        r="8.6"
        fill="#3cc596"
        fillOpacity="0.16"
        stroke="#3cc596"
        strokeWidth="1.3"
      />
      <ellipse
        cx="17"
        cy="15.5"
        rx="8.6"
        ry="3"
        fill="none"
        stroke="#3cc596"
        strokeOpacity="0.6"
        strokeWidth="0.8"
      />
      <path d="M17 13.9v3.2M15.4 15.5h3.2" stroke="#3cc596" strokeWidth="1" strokeLinecap="round" />
      <circle cx="13.4" cy="18.8" r="1.25" fill="#338ced" />
      <circle cx="26.2" cy="7.4" r="1.15" fill="none" stroke="#e24d8b" strokeWidth="0.8" />
    </svg>
  );
}
