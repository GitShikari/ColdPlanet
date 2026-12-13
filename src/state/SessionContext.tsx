import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isDomainConfigured, SessionSnapshot } from '../api/cookieJar';
import { AppConfig, bffClient, getInitialConfig } from '../api/client';

const CONFIG_STORAGE_KEY = '@streamapp/config_v2';

interface SessionContextValue {
  config: AppConfig;
  domainConfigured: boolean;
  session: SessionSnapshot | null;
  ready: boolean;
  bgSyncing: boolean;
  bgSyncNonce: number;
  setBgSyncing: (syncing: boolean) => void;
  updateConfig: (patch: Partial<AppConfig>) => Promise<void>;
  refreshSession: () => Promise<void>;
  setSessionSnapshot: (snap: SessionSnapshot) => void;
  bootstrapSession: () => Promise<void>;
  triggerBackgroundSync: () => Promise<void>;
  seedSession: (payload: {
    rawCookieString?: string;
    setCookieLines?: string[];
    userToken?: string;
    proxyState?: string;
  }) => Promise<void>;
  clearSession: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export const SessionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [config, setConfig] = useState<AppConfig>(getInitialConfig());
  const [session, setSession] = useState<SessionSnapshot | null>(null);
  const [ready, setReady] = useState(false);
  const [bgSyncing, setBgSyncing] = useState(false);
  const [bgSyncNonce, setBgSyncNonce] = useState(0);

  const runBackgroundRefresh = useCallback(async () => {
    setBgSyncNonce((n) => n + 1);
    setBgSyncing(true);
    try {
      const snap = await bffClient.bootstrapSession();
      setSession(snap);
    } catch {
      // Background WebView still attempts browser capture if HTTP bootstrap is blocked
    } finally {
      setBgSyncing(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      const activeCfg = getInitialConfig();
      try {
        const stored = await AsyncStorage.getItem(CONFIG_STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (typeof parsed.domain === 'string' && isDomainConfigured(parsed.domain)) {
            activeCfg.domain = parsed.domain;
          }
        }
      } catch {
        // ignore
      }
      setConfig(activeCfg);
      const snap = await bffClient.updateConfig(activeCfg);
      setSession(snap);
      setReady(true);

      if (isDomainConfigured(activeCfg.domain)) {
        runBackgroundRefresh();
      }
    })();
  }, [runBackgroundRefresh]);

  const refreshSession = useCallback(async () => {
    const snap = await bffClient.getSession();
    setSession(snap);
  }, []);

  const updateConfig = useCallback(
    async (patch: Partial<AppConfig>) => {
      const next: AppConfig = { ...config, ...patch };
      setConfig(next);
      try {
        await AsyncStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      const snap = await bffClient.updateConfig(next);
      setSession(snap);
      if (isDomainConfigured(next.domain)) {
        runBackgroundRefresh();
      }
    },
    [config, runBackgroundRefresh]
  );

  const bootstrapSession = useCallback(async () => {
    const snap = await bffClient.bootstrapSession();
    setSession(snap);
  }, []);

  const triggerBackgroundSync = useCallback(async () => {
    if (!isDomainConfigured(config.domain)) return;
    await runBackgroundRefresh();
  }, [config.domain, runBackgroundRefresh]);

  const seedSession = useCallback(
    async (payload: {
      rawCookieString?: string;
      setCookieLines?: string[];
      userToken?: string;
      proxyState?: string;
    }) => {
      const snap = await bffClient.seedSession(payload);
      setSession(snap);
    },
    []
  );

  const clearSession = useCallback(async () => {
    const snap = await bffClient.clearSession();
    setSession(snap);
  }, []);

  return (
    <SessionContext.Provider
      value={{
        config,
        domainConfigured: isDomainConfigured(config.domain),
        session,
        ready,
        bgSyncing,
        bgSyncNonce,
        setBgSyncing,
        updateConfig,
        refreshSession,
        setSessionSnapshot: setSession,
        bootstrapSession,
        triggerBackgroundSync,
        seedSession,
        clearSession,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
};

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
