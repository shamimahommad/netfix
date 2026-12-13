export default function Footer() {
  const year = new Date().getFullYear();
  return (
    <footer className="w-full border-t border-slate-200/60 dark:border-slate-800/40 bg-transparent px-4 lg:px-6 py-2.5 mt-auto shrink-0 transition-colors">
      <div className="w-full flex flex-col sm:flex-row items-center justify-center sm:justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
          <span className="font-bold text-slate-900 dark:text-slate-200">Mugdho</span>
          <span>© {year} All rights reserved.</span>
        </div>
        <span className="hidden sm:inline text-slate-400 dark:text-slate-500">
          ISP Billing & Network Automation
        </span>
      </div>
    </footer>
  );
}
