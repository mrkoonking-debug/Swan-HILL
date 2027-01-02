export const clearAppCacheAndReload = async (): Promise<void> => {
  try {
    if ('caches' in window) {
      const cacheNames = await caches.keys();
      await Promise.all(cacheNames.map((name) => caches.delete(name)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.unregister().catch(() => {})));
    }
    // On iOS/iPadOS WebKit, clear any old deadlocked Firestore IndexedDB databases on manual Recache
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const isAppleTouch =
      /iPad|iPhone|iPod/i.test(ua) ||
      (typeof navigator !== 'undefined' &&
        navigator.platform === 'MacIntel' &&
        navigator.maxTouchPoints > 1);
    if (isAppleTouch && typeof indexedDB !== 'undefined' && 'databases' in indexedDB) {
      try {
        const dbs = await (
          indexedDB as IDBFactory & {
            databases: () => Promise<Array<{ name?: string }>>;
          }
        ).databases();
        await Promise.all(
          dbs
            .filter((d) => d.name && /^firestore\//i.test(d.name))
            .map(
              (d) =>
                new Promise<void>((resolve) => {
                  const req = indexedDB.deleteDatabase(d.name!);
                  req.onsuccess = () => resolve();
                  req.onerror = () => resolve();
                  req.onblocked = () => resolve();
                  window.setTimeout(resolve, 600);
                })
            )
        );
      } catch {
        // Ignore IndexedDB cleanup errors
      }
    }
    const savedSession = sessionStorage.getItem('swanhill_staff_session');
    const savedRecacheTab = sessionStorage.getItem('swanhill_pos_recache_tab');
    sessionStorage.clear();
    if (savedSession) {
      sessionStorage.setItem('swanhill_staff_session', savedSession);
    }
    if (savedRecacheTab) {
      sessionStorage.setItem('swanhill_pos_recache_tab', savedRecacheTab);
    }
  } catch (err) {
    console.error('Error clearing cache:', err);
  }

  const url = new URL(window.location.href);
  url.searchParams.set('reload', Date.now().toString());
  window.location.href = url.toString();
};
