export default function ReservationsLoading() {
  return (
    <div className="space-y-4">
      <div>
        <div className="h-3 w-36 animate-pulse rounded bg-blue-100" />
        <div className="mt-2 h-8 w-64 animate-pulse rounded bg-slate-200" />
      </div>
      <div className="rounded-2xl border bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="h-10 max-w-md flex-1 animate-pulse rounded-xl bg-slate-200" />
          <div className="flex gap-2">
            <div className="h-9 w-28 animate-pulse rounded-xl bg-slate-200" />
            <div className="h-9 w-36 animate-pulse rounded-xl bg-slate-200" />
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="h-16 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
        <div className="mt-4 space-y-2">
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="h-12 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
      </div>
    </div>
  );
}
