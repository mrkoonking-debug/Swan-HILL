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
