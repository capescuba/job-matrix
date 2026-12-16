import { useCallback, useEffect, useState } from 'react';

interface DocumentPictureInPicture {
  requestWindow(options?: {
    width?: number;
    height?: number;
    /** Open at this size instead of wherever the last pop-out was. */
    preferInitialWindowPlacement?: boolean;
  }): Promise<Window>;
  window: Window | null;
}

declare global {
  interface Window {
    documentPictureInPicture?: DocumentPictureInPicture;
  }
}

const SCALE_KEY = 'coach.textScale';
const OPENED_KEY = 'coach.popoutOpened';

/**
 * Text size that follows the window: everything in the pop-out is sized in rem, so setting the root
 * font scales the whole layout. About 13px in a small corner window, 18px at the default size.
 */
export const rootFontSize = (scale: number) =>
  `calc(clamp(13px, min(1.2vw + 8.5px, 1.6vh + 7px), 28px) * ${scale})`;

export const clampScale = (n: number) =>
  Math.min(1.75, Math.max(0.7, Math.round((Number.isFinite(n) ? n : 1) * 100) / 100));

/**
 * An always-on-top window (Chrome's Document Picture-in-Picture) to float the coach card over
 * Zoom or Teams. The page's styles and theme are copied in; React renders into it via a portal.
 */
export function usePictureInPicture(onKey?: (e: KeyboardEvent) => void) {
  const [win, setWin] = useState<Window | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scale, setScale] = useState(() =>
    clampScale(Number(localStorage.getItem(SCALE_KEY) ?? 1)),
  );
  const supported = typeof window !== 'undefined' && 'documentPictureInPicture' in window;

  const open = useCallback(async () => {
    const api = window.documentPictureInPicture;
    if (!api) return;
    setError(null);
    let w: Window;
    try {
      // Open large the first time; after that Chrome reopens it where and how big it was left.
      const first = !localStorage.getItem(OPENED_KEY);
      w = await api.requestWindow({
        width: Math.min(760, Math.round(screen.availWidth * 0.5)),
        height: Math.min(760, Math.round(screen.availHeight * 0.75)),
        preferInitialWindowPlacement: first,
      });
      localStorage.setItem(OPENED_KEY, '1');
    } catch (e) {
      setError(`Could not pop out the card: ${(e as Error).message}`);
      return;
    }
    for (const node of document.querySelectorAll('link[rel="stylesheet"], style'))
      w.document.head.appendChild(node.cloneNode(true));
    const theme = document.documentElement.dataset.theme;
    if (theme) w.document.documentElement.dataset.theme = theme;
    w.document.title = 'Interview coach';
    w.document.body.className = 'h-dvh overflow-hidden bg-bg text-ink antialiased';
    w.addEventListener('pagehide', () => setWin(null));
    setWin(w);
  }, []);

  useEffect(() => {
    if (!win || !onKey) return;
    win.addEventListener('keydown', onKey);
    return () => win.removeEventListener('keydown', onKey);
  }, [win, onKey]);

  useEffect(() => {
    if (win) win.document.documentElement.style.fontSize = rootFontSize(scale);
  }, [win, scale]);

  const zoom = (by: number) => {
    const next = clampScale(scale + by);
    setScale(next);
    localStorage.setItem(SCALE_KEY, String(next));
  };

  // Closing the tab (or leaving the page) takes the floating window with it.
  useEffect(() => () => win?.close(), [win]);

  return { win, open, close: () => win?.close(), zoom, supported, error };
}
