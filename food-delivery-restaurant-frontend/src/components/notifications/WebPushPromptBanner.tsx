'use client';

import { useEffect, useState } from 'react';
import { BellRing, Loader2, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { isWebPushSupported, subscribeToWebPush } from '@/lib/webPush';

const DISMISS_STORAGE_KEY = 'nfd_web_push_banner_dismissed';

export function WebPushPromptBanner() {
  const { addToast } = useApp();
  const [visible, setVisible] = useState(false);
  const [isSubscribing, setIsSubscribing] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!isWebPushSupported()) return;
    if (Notification.permission !== 'default') return;
    try {
      if (localStorage.getItem(DISMISS_STORAGE_KEY) === 'true') return;
    } catch {
      // ignore storage errors
    }
    setVisible(true);
  }, []);

  if (!visible) return null;

  const handleDismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, 'true');
    } catch {
      // ignore
    }
  };

  const handleEnable = async () => {
    setIsSubscribing(true);
    try {
      const result = await subscribeToWebPush();
      if (result.subscribed) {
        setVisible(false);
        addToast({
          type: 'success',
          title: 'Background alerts enabled',
          message: 'You will receive new order & delivery notifications even when this tab is closed.',
        });
      } else if (result.permission === 'denied') {
        setVisible(false);
        addToast({
          type: 'warning',
          title: 'Notifications blocked',
          message: 'Allow notifications in your browser site settings to receive background alerts.',
        });
      }
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Could not enable push alerts',
        message: err instanceof Error ? err.message : 'Please try again from Settings.',
      });
    } finally {
      setIsSubscribing(false);
    }
  };

  return (
    <div className="card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-brand-50 via-orange-50/40 to-white dark:from-brand-950/30 dark:via-gray-900 dark:to-gray-900 border-brand-200/80 dark:border-brand-800/50">
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <div className="w-10 h-10 rounded-xl bg-brand-500 text-white flex items-center justify-center shrink-0">
          <BellRing className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
            Never miss a new order
          </h3>
          <p className="text-xs text-gray-600 dark:text-gray-400">
            Enable background push alerts to get notified instantly even if the browser tab is closed.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
        <button
          type="button"
          onClick={handleEnable}
          disabled={isSubscribing}
          className="btn-primary text-xs px-3.5 py-2 flex items-center gap-1.5"
        >
          {isSubscribing ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Enabling...
            </>
          ) : (
            'Enable Alerts'
          )}
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss notification prompt"
          className="p-2 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
