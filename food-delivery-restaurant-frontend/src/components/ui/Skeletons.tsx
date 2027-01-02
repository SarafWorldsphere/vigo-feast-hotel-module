import { FeastLoader } from '@/components/ui/FeastLoader';

export function SkeletonCard() {
  return (
    <div className="card p-5">
      <div className="skeleton h-4 w-24 mb-3" />
      <div className="skeleton h-8 w-32 mb-2" />
      <div className="skeleton h-3 w-20" />
    </div>
  );
}

export function SkeletonRow() {
  return (
    <div className="card p-4 flex items-center gap-4">
      <div className="skeleton h-12 w-12 rounded-xl" />
      <div className="flex-1 space-y-2">
        <div className="skeleton h-4 w-32" />
        <div className="skeleton h-3 w-48" />
      </div>
      <div className="skeleton h-6 w-16 rounded-full" />
    </div>
  );
}

export function SkeletonChart() {
  return (
    <div className="card p-5">
      <div className="skeleton h-5 w-40 mb-4" />
      <div className="flex items-end gap-2 h-40">
        {Array.from({ length: 14 }).map((_, i) => (
          <div key={i} className="skeleton flex-1" style={{ height: `${30 + Math.random() * 70}%` }} />
        ))}
      </div>
    </div>
  );
}

export function PageSkeleton() {
  return (
    <FeastLoader
      fullScreen={false}
      transparent
      message="Loading kitchen data..."
      submessage="Fresh updates on the way"
    />
  );
}
