import { useEffect } from 'react';
import { toast } from 'sonner';
import { useRegisterSW } from 'virtual:pwa-register/react';

/** Shows a toast when a new version is ready (never reloads by surprise) and when offline use is ready. */
export function PwaPrompt() {
  const {
    needRefresh: [needRefresh],
    offlineReady: [offlineReady],
    updateServiceWorker,
  } = useRegisterSW();
  useEffect(() => {
    if (needRefresh) {
      toast('A new version is available.', {
        duration: Infinity,
        action: { label: 'Reload', onClick: () => void updateServiceWorker(true) },
      });
    }
  }, [needRefresh, updateServiceWorker]);
  useEffect(() => {
    if (offlineReady) toast.success('Ready to work offline.');
  }, [offlineReady]);
  return null;
}
