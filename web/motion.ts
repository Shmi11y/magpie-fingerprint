import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

type ThumbState = {
  x: number;
  y: number;
  w: number;
  h: number;
  animated: boolean;
};

export function useSlidingThumb<T extends HTMLElement>(
  selector: string,
  deps: readonly unknown[],
) {
  const ref = useRef<T>(null);
  const ready = useRef(false);
  const [thumb, setThumb] = useState<ThumbState | null>(null);

  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (allowAnim: boolean) => {
      const active = el.querySelector<HTMLElement>(selector);
      if (!active) {
        setThumb(null);
        return;
      }
      const x = active.offsetLeft;
      const y = active.offsetTop;
      const w = active.offsetWidth;
      const h = active.offsetHeight;
      if (!w || !h) return;
      setThumb((prev) => {
        if (prev && prev.x === x && prev.y === y && prev.w === w && prev.h === h) return prev;
        return { x, y, w, h, animated: allowAnim && ready.current };
      });
      if (!ready.current && typeof requestAnimationFrame !== 'undefined') {
        requestAnimationFrame(() => {
          ready.current = true;
        });
      }
    };
    measure(true);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure(false));
    ro.observe(el);
    return () => ro.disconnect();
  }, deps);

  const style = thumb
    ? {
        width: `${thumb.w}px`,
        height: `${thumb.h}px`,
        transform: `translate3d(${thumb.x}px, ${thumb.y}px, 0)`,
        transition: thumb.animated ? undefined : 'none',
      }
    : undefined;

  return { ref, hasThumb: Boolean(thumb), style };
}
