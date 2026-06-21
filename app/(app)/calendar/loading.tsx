export default function CalendarLoading() {
  return (
    <div className="space-y-4">
      <div>
        <div className="h-3 w-32 animate-pulse rounded bg-blue-100" />
        <div className="mt-2 h-8 w-56 animate-pulse rounded bg-slate-200" />
      </div>
      <div className="rounded-2xl border bg-white p-4 shadow-sm">
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="h-10 w-24 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
      </div>
      <div className="overflow-hidden rounded-2xl border bg-white">
        <div className="grid grid-cols-[12rem_repeat(7,minmax(4rem,1fr))] border-b">
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="h-12 animate-pulse border-r bg-slate-100" />
          ))}
        </div>
        {Array.from({ length: 10 }).map((_, row) => (
          <div key={row} className="grid grid-cols-[12rem_repeat(7,minmax(4rem,1fr))] border-b">
            {Array.from({ length: 8 }).map((_, col) => (
              <div key={col} className="h-16 animate-pulse border-r bg-white p-2">
                {col === 0 ? <div className="h-4 w-20 rounded bg-slate-200" /> : null}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
