export default function Loading() {
  return (
    <div className="min-h-screen bg-white dark:bg-[#0b1117]">
      <div className="h-9 w-full bg-[#167A37]" />
      <div className="site-container py-6 space-y-6 animate-pulse">
        <div className="flex items-center justify-between gap-4 border-b border-[#e2e6e2] dark:border-[#24303e] pb-4">
          <div className="h-12 w-48 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="hidden md:block h-12 w-96 rounded bg-slate-200 dark:bg-slate-800" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-3">
            <div className="aspect-[16/10] w-full rounded-lg bg-slate-200 dark:bg-slate-800" />
            <div className="h-6 w-5/6 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-4 w-full rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-4 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
          </div>
          <div className="lg:col-span-4 space-y-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex gap-3">
                <div className="h-16 w-24 shrink-0 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-full rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-4 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
                </div>
              </div>
            ))}
          </div>
          <div className="lg:col-span-3 space-y-3">
            <div className="h-40 w-full rounded-lg bg-slate-200 dark:bg-slate-800" />
            <div className="h-5 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-5 w-5/6 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-5 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
          </div>
        </div>
      </div>
    </div>
  );
}
