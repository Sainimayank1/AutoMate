import { type RefObject, useLayoutEffect, useRef } from "react";

const items = (container: HTMLElement | null) => [
  ...(container?.querySelectorAll<HTMLElement>("[data-slide]") ?? []),
];

/**
 * Edit mode's motion when the order changes (a drop, a move, a section shown or hidden): call the
 * returned `capture()` just before the change, and each `[data-slide]` child of `container` glides
 * from where it was to its new place (FLIP: transform only, so sizes snap), and a section that
 * appears fades in. Nothing moves with reduced motion.
 */
export function useSlideIntoPlace(container: RefObject<HTMLElement | null>, order: string) {
  const before = useRef<Map<string, DOMRect> | null>(null);

  useLayoutEffect(() => {
    const from = before.current;
    before.current = null;
    if (!from || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const element of items(container.current)) {
      const was = from.get(element.dataset.slide!);
      if (!was) {
        element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease-out" });
        continue;
      }
      const is = element.getBoundingClientRect();
      const dx = was.left - is.left;
      const dy = was.top - is.top;
      if (!dx && !dy) continue;
      element.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
        duration: 240,
        easing: "cubic-bezier(0.2, 0, 0, 1)",
      });
    }
  }, [order, container]);

  return () => {
    before.current = new Map(
      items(container.current).map((element) => [
        element.dataset.slide!,
        element.getBoundingClientRect(),
      ]),
    );
    // A change that turns out not to reorder anything mustn't leave a stale snapshot behind.
    requestAnimationFrame(() => (before.current = null));
  };
}
