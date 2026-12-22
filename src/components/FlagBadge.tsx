import { Badge } from '@/components/ui/badge';
import { FLAG_DEFINITIONS } from '@/lib/defaultData';
import { flagLabel } from '@/lib/flags';
import { cn } from '@/lib/utils';

/** Hazard / compliance flag as a readable chip; the full definition is in its tooltip. */
export function FlagBadge({
  flag,
  of,
  className,
}: {
  flag: string;
  /** Component that carries the flag (blend tables). */
  of?: string;
  className?: string;
}) {
  return (
    <Badge
      variant="outline"
      className={cn('px-1.5 py-0 text-[11px] font-normal', className)}
      title={FLAG_DEFINITIONS[flag] ?? 'User-defined flag'}
    >
      {flagLabel(flag)}
      {of ? <span className="text-muted-foreground"> · {of}</span> : null}
    </Badge>
  );
}
