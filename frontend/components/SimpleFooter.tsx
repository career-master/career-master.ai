'use client';

import Link from 'next/link';

export default function SimpleFooter() {
  return (
    <footer className="bg-gradient-to-r from-slate-800 to-slate-900 text-white pt-4 pb-5 border-t border-slate-700/60">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <span className="inline-flex bg-white rounded-xl overflow-hidden shadow-sm">
              <img src="/logo.jpeg" alt="CareerMaster.AI Logo" className="h-10 w-auto block" />
            </span>
            <div>
              <p className="text-sm font-bold tracking-wide">CAREERMASTER.AI</p>
              <p className="text-[11px] text-gray-400 tracking-[0.15em] uppercase">Learn • Grow • Succeed</p>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-300">
            <Link href="/privacy" className="hover:text-orange-400 transition-colors">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-orange-400 transition-colors">
              Terms
            </Link>
            <Link href="/cookies" className="hover:text-orange-400 transition-colors">
              Cookies
            </Link>
            <Link href="/contact" className="hover:text-orange-400 transition-colors">
              Contact
            </Link>
          </nav>

          <p className="text-gray-400 text-sm md:text-right">
            © {new Date().getFullYear()} CareerMaster.AI. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
