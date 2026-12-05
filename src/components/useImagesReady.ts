import { useEffect, useState } from 'react';
import type { RefObject } from 'react';

interface ImagesReady {
  ready: boolean;
  loaded: number;
  total: number;
}

const POLL_MS = 100;

/**
 * Waits for `total` <img> elements to appear under `ref` and finish loading, so a caller (the
 * Print screen) can hold off on an action that needs them all on screen at once. Polls rather
 * than observing the DOM once: LayerBox/PanelView render no <img> at all until each image's blob
 * URL has resolved (see expectedImageCount, which is how `total` should be computed), so the
 * count of <img> elements actually in the DOM climbs over time rather than being fixed from the
 * start. Re-runs when `deps` changes.
 */
export function useImagesReady(
  ref: RefObject<HTMLElement | null>,
  total: number,
  deps: unknown[]
): ImagesReady {
  const [state, setState] = useState<ImagesReady>({ ready: total === 0, loaded: 0, total });

  useEffect(() => {
    if (total === 0) {
      setState({ ready: true, loaded: 0, total: 0 });
      return;
    }
    setState({ ready: false, loaded: 0, total });
    let cancelled = false;

    const check = () => {
      if (cancelled || !ref.current) return;
      const images = [...ref.current.querySelectorAll('img')];
      const loaded = images.filter((img) => img.complete).length;
      setState({ ready: loaded >= total, loaded, total });
      if (loaded < total) setTimeout(check, POLL_MS);
    };
    check();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total, ...deps]);

  return state;
}
