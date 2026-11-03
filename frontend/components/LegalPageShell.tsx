'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import Menubar from '@/components/Menubar';
import SimpleFooter from '@/components/SimpleFooter';

export default function LegalPageShell({
  title,
  updated,
  children,
}: {
  title: string;
  updated?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-gray-900">
      <Menubar />
      <main className="flex-1">
        <section className="bg-gradient-to-r from-slate-800 to-slate-900 text-white py-12">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
            <p className="text-sm text-orange-300 mb-2">
              <Link href="/" className="hover:underline">
                Home
              </Link>{' '}
              / Legal
            </p>
            <h1 className="text-3xl md:text-4xl font-bold">{title}</h1>
            {updated ? <p className="mt-2 text-sm text-gray-300">Last updated: {updated}</p> : null}
          </div>
        </section>
        <section className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10 prose prose-slate dark:prose-invert">
          {children}
        </section>
      </main>
      <SimpleFooter />
    </div>
  );
}
