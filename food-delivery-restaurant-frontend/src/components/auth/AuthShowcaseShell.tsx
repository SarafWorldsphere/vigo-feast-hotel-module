'use client';

import { ReactNode } from 'react';
import { useApp } from '@/context/AppContext';

interface AuthShowcaseShellProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
  wideForm?: boolean;
}

export function VigoLeafLogo({ className = 'w-12 h-12' }: { className?: string }) {
  return (
    <img
      src="/images/vigo-leaf-logo.jpeg"
      alt="VIGO Feast Logo"
      className={`${className} rounded-xl object-cover border border-amber-400/50 shadow-sm shrink-0`}
    />
  );
}

export function AuthShowcaseShell({
  title,
  subtitle,
  children,
  footer,
  wideForm = false,
}: AuthShowcaseShellProps) {
  const { darkMode, toggleDarkMode } = useApp();

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#fbf6ec] dark:bg-gray-950 px-3 py-5 sm:px-6 sm:py-8 relative overflow-x-hidden">
      {/* Subtle warm ambient accents */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-28 -right-24 w-96 h-96 rounded-full bg-brand-500/5 blur-3xl" />
        <div className="absolute -bottom-32 -left-24 w-96 h-96 rounded-full bg-brand-500/5 blur-3xl" />
      </div>

      {/* Theme toggle */}
      <button
        type="button"
        onClick={toggleDarkMode}
        className="fixed top-3 right-3 sm:top-4 sm:right-4 z-20 p-2 rounded-xl bg-white/80 dark:bg-gray-900/80 border border-amber-200/70 dark:border-gray-800 shadow-sm hover:bg-white dark:hover:bg-gray-800 transition-colors text-sm"
        aria-label="Toggle theme"
      >
        {darkMode ? '☀️' : '🌙'}
      </button>

      {/* Main Split Showcase Card */}
      <div
        className={`relative z-10 w-full ${
          wideForm ? 'max-w-[1060px]' : 'max-w-[960px]'
        } rounded-3xl overflow-hidden bg-white dark:bg-gray-900 border border-orange-200/70 dark:border-gray-800 shadow-[0_20px_50px_-15px_rgba(249,115,22,0.14)] animate-slide-up grid grid-cols-1 lg:grid-cols-12`}
      >
        {/* Left (Desktop) / Top (Mobile) Festive Illustration Banner */}
        <div
          className={`${
            wideForm ? 'lg:col-span-5' : 'lg:col-span-6'
          } bg-[#066235] relative flex items-center justify-center overflow-hidden`}
        >
          <img
            src="/images/vigo-auth-banner.jpeg"
            alt="Vindhu on the Go - Every Meal, Always a Feast"
            className="w-full h-56 sm:h-72 lg:h-full object-cover object-center"
          />
          <div className="hidden lg:block absolute inset-y-0 right-0 w-px bg-amber-200/30" />
        </div>

        {/* Right (Desktop) / Bottom (Mobile) Form Panel */}
        <div
          className={`${
            wideForm ? 'lg:col-span-7' : 'lg:col-span-6'
          } relative p-5 sm:p-8 flex flex-col justify-between bg-white dark:bg-gray-900`}
        >
          {/* Decorative corner flourishes matching the festive theme */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-3 left-3 w-5 h-5 border-t border-l border-amber-300/70 dark:border-amber-500/30 rounded-tl-md"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-3 right-3 w-5 h-5 border-t border-r border-amber-300/70 dark:border-amber-500/30 rounded-tr-md"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3 left-3 w-5 h-5 border-b border-l border-amber-300/70 dark:border-amber-500/30 rounded-bl-md"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3 right-3 w-5 h-5 border-b border-r border-amber-300/70 dark:border-amber-500/30 rounded-br-md"
          />

          <div className="w-full">
            {/* Brand Header with V-Leaf Logo */}
            <div className="flex items-center gap-3.5 mb-5">
              <VigoLeafLogo className="w-12 h-12 sm:w-14 sm:h-14" />
              <div className="min-w-0">
                <h1 className="text-xl sm:text-2xl font-bold text-[#2b1810] dark:text-white tracking-tight leading-tight">
                  {title}
                </h1>
                <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                  {subtitle}
                </p>
              </div>
            </div>

            {children}
          </div>

          {footer && (
            <div className="mt-5 pt-4 border-t border-amber-100 dark:border-gray-800">
              {footer}
            </div>
          )}
        </div>
      </div>

      {/* Powered by footer */}
      <p className="relative z-10 text-center text-xs text-gray-500 dark:text-gray-500 mt-5 tracking-wide">
        Powered by Saraf Worldsphere AI services
      </p>
    </div>
  );
}
