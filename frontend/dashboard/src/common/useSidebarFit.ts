import { useEffect } from 'react';

// Hid only a redundant scrollbar when every resource already fit above the bottom padding.
export function useSidebarFit(open: boolean) {
  useEffect(() => {
    const sidebar = document.getElementById('workspace-sidebar');
    const help = sidebar?.querySelector<HTMLElement>('.workspace-support');
    if (!sidebar || !help || !open) return;
    let frame = 0;
    const measure = () => {
      // Removed the scroll offset from the measurement so scrolling itself could not change the fit decision.
      const bottom =
        help.getBoundingClientRect().bottom -
        sidebar.getBoundingClientRect().top +
        sidebar.scrollTop;
      const desktop = matchMedia('(min-width: 761px)').matches;
      sidebar.dataset.contentFits = String(desktop && bottom <= sidebar.clientHeight + 1);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    // Rechecked browser zoom, viewport changes, and text wrapping without polling or hiding overflowing controls.
    const observer = new ResizeObserver(schedule);
    observer.observe(sidebar);
    observer.observe(help);
    const nav = sidebar.querySelector('nav');
    if (nav) observer.observe(nav);
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      delete sidebar.dataset.contentFits;
    };
  }, [open]);
}
