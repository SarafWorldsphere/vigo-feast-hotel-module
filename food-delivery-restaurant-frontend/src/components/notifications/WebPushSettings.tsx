'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, CheckCircle2, Loader2, ShieldAlert } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import {
  getBrowserPushStatus,
  getWebPushSupport,
  subscribeToWebPush,
  unsubscribeFromWebPush,
} from '@/lib/webPush';
import {
  apiGetPushPreferences,
  apiUpdatePushPreferences,
  WebPushPreferences,
} from '@/services/api';

const DEFAULT_PREFS: WebPushPreferences = {
  order_updates: true,
  delivery_updates: true,
  promotional_offers: true,
  operational_alerts: true,
};

const PREFERENCE_ITEMS: {
  key: keyof WebPushPreferences;
  label: string;
  description: string;
}[] = [
  {
    key: 'order_updates',
    label: 'Order Updates',
    description: 'New incoming orders and customer cancellations.',
  },
  {
    key: 'delivery_updates',
    label: 'Delivery Updates',
    description: 'Rider assignment, pickup, and delivery completion alerts.',
  },
  {
    key: 'operational_alerts',
    label: 'Operational Alerts',
    description: 'Important partner account, store status, or payout alerts.',
  },
  {
    key: 'promotional_offers',
    label: 'Promotions & Campaigns',
    description: 'Platform campaign highlights and promotional reminders.',
  },
];

export function WebPushSettings() {
  const { addToast } = useApp();
  const [loading, setLoading] = useState(true);
  const [togglingSub, setTogglingSub] = useState(false);
  const [savingPref, setSavingPref] = useState<keyof WebPushPreferences | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [thisDeviceActive, setThisDeviceActive] = useState(false);
  const [activeDeviceCount, setActiveDeviceCount] = useState(0);
  const [preferences, setPreferences] = useState<WebPushPreferences>(DEFAULT_PREFS);
  const support = getWebPushSupport();

  const refreshState = useCallback(async () => {
    setLoading(true);
    try {
      const [status, prefs] = await Promise.all([
        getBrowserPushStatus(),
        apiGetPushPreferences().catch(() => DEFAULT_PREFS),
      ]);
      setPermission(status.permission);
      const endpointActive = status.serverStatus?.endpoint_active;
      setThisDeviceActive(
        Boolean(status.browserSubscribed && (endpointActive === null || endpointActive === undefined || endpointActive))
      );
      setActiveDeviceCount(status.serverStatus?.active_count ?? 0);
      setPreferences(prefs);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshState();
  }, [refreshState]);

  const handleToggleSubscription = async () => {
    setTogglingSub(true);
    try {
      if (thisDeviceActive) {
        await unsubscribeFromWebPush();
        addToast({
          type: 'info',
          title: 'Background alerts paused on this device',
          message: 'You will still see live updates when the dashboard is open.',
        });
      } else {
        const res = await subscribeToWebPush();
        if (res.subscribed) {
          addToast({
            type: 'success',
            title: 'Background push enabled',
            message: 'This device is now registered for VIGO Feast Partner alerts.',
          });
        } else if (res.permission === 'denied') {
          addToast({
            type: 'warning',
            title: 'Browser notifications blocked',
            message: 'Enable Notifications in browser site settings and try again.',
          });
        }
      }
      await refreshState();
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Push configuration failed',
        message: err instanceof Error ? err.message : 'Unable to update push subscription.',
      });
    } finally {
      setTogglingSub(false);
    }
  };

  const handleTogglePreference = async (key: keyof WebPushPreferences) => {
    const nextValue = !preferences[key];
    setPreferences((prev) => ({ ...prev, [key]: nextValue }));
    setSavingPref(key);
    try {
      const updated = await apiUpdatePushPreferences({ [key]: nextValue });
      setPreferences(updated);
    } catch (err) {
      setPreferences((prev) => ({ ...prev, [key]: !nextValue }));
      addToast({
        type: 'error',
        title: 'Failed to save preference',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setSavingPref(null);
    }
  };

  return (
    <div className="card p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-brand-50 dark:bg-brand-500/10 text-brand-600 dark:text-brand-400 flex items-center justify-center shrink-0">
            {thisDeviceActive ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
          </div>
          <div>
            <h3 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
              Background Push Notifications
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              {!support.supported
                ? support.reason
                : permission === 'denied'
                ? 'Blocked in browser settings. Reset site notification permission to enable.'
                : thisDeviceActive
                ? `Enabled on this browser (${activeDeviceCount} active device${activeDeviceCount === 1 ? '' : 's'}).`
                : 'Disabled on this browser. Live in-app updates still work while this tab is open.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleToggleSubscription}
          disabled={loading || togglingSub || !support.supported || permission === 'denied'}
          className={`text-xs font-semibold px-3.5 py-2 rounded-xl transition-colors flex items-center gap-1.5 shrink-0 self-start sm:self-center disabled:opacity-50 disabled:cursor-not-allowed ${
            thisDeviceActive
              ? 'bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-800 dark:hover:bg-gray-700 dark:text-gray-200'
              : 'btn-primary'
          }`}
        >
          {togglingSub || loading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {loading ? 'Checking...' : 'Updating...'}
            </>
          ) : thisDeviceActive ? (
            'Disable on This Device'
          ) : (
            'Enable Push Alerts'
          )}
        </button>
      </div>

      {!support.supported && (
        <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/10 rounded-xl p-3">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{support.reason}</span>
        </div>
      )}

      {permission === 'granted' && thisDeviceActive && (
        <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 rounded-xl px-3 py-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Ready for background delivery via Web Push &amp; VAPID.</span>
        </div>
      )}

      <div className="border-t border-gray-100 dark:border-gray-800 pt-3 space-y-2.5">
        <p className="text-xs font-medium text-gray-700 dark:text-gray-300">Notification Categories</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {PREFERENCE_ITEMS.map((item) => {
            const checked = preferences[item.key];
            const busy = savingPref === item.key;
            return (
              <label
                key={item.key}
                className="flex items-start justify-between gap-3 p-3 rounded-xl border border-gray-100 dark:border-gray-800 hover:bg-gray-50/70 dark:hover:bg-gray-800/40 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-gray-800 dark:text-gray-200">{item.label}</div>
                  <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">{item.description}</div>
                </div>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={loading || busy}
                  onChange={() => void handleTogglePreference(item.key)}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-500 shrink-0"
                />
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
}
