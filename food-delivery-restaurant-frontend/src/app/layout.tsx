import type { Metadata } from 'next';
import './globals.css';
import { AppProvider } from '@/context/AppContext';

export const metadata: Metadata = {
  title: 'Vigo Feast Partner - Food Delivery Restaurant Platform',
  description: 'Manage incoming orders, restaurant profile, cuisines, settlements, and analytics.',
  manifest: '/manifest.json',
  icons: {
    icon: '/icons/icon-192x192.png?v=2',
    shortcut: '/icons/icon-192x192.png?v=2',
    apple: '/icons/icon-192x192.png?v=2',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="bg-gray-50 text-gray-900 dark:bg-gray-950 dark:text-gray-100 min-h-screen">
        <AppProvider>
          {children}
        </AppProvider>
      </body>
    </html>
  );
}
