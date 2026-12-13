import React, { useEffect } from 'react';
import { SessionSnapshot } from '../api/cookieJar';

interface BackgroundSessionWebViewProps {
  syncNonce: number;
  domain: string;
  onCaptured: (snap: SessionSnapshot) => void;
  onSyncStateChange?: (syncing: boolean) => void;
}

/**
 * Web browsers block cross-origin document.cookie/WebView bridges; on web
 * the HTTP bootstrap sync in SessionContext handles startup cookie refresh.
 */
export const BackgroundSessionWebView: React.FC<BackgroundSessionWebViewProps> = ({
  syncNonce,
  onSyncStateChange,
}) => {
  useEffect(() => {
    if (syncNonce > 0) {
      onSyncStateChange?.(false);
    }
  }, [syncNonce, onSyncStateChange]);

  return null;
};
