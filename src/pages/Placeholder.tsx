import { EmptyState } from '@/components/ChartCard';

export function Placeholder({ title }: { title: string }) {
  return <EmptyState title={`${title} — coming in a later build step`} />;
}
