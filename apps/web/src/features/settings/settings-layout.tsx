import { useEffect } from "react";
import { Outlet, useLocation } from "react-router";

import { PageContainer } from "@/components/common/page-container";
import { SettingsNav } from "@/features/settings/components/settings-nav";

/**
 * The frame of every Settings category page (Stitch "Settings — Category — Desktop / Mobile"): the
 * category list on the left (sticky below the header), the page on the right. Deviations: the list
 * shows from `lg`, not `md`, as the app sidebar already takes the room from `md`; on phones the
 * shell's back arrow to Settings stands in for the design's in-page "Settings" link.
 */
export function Component() {
  useScrollToSetting();
  return (
    <PageContainer className="max-w-5xl lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:items-start lg:gap-8">
      <SettingsNav className="hidden lg:sticky lg:top-24 lg:flex" />
      <div className="flex min-w-0 flex-col gap-6">
        <Outlet />
      </div>
    </PageContainer>
  );
}

/** How long a setting named in the address may take to appear (its preferences loading). */
const WAIT_MS = 5000;

/**
 * `/settings/<category>#<setting>` (from search): scroll to that setting once it's on the page,
 * clear of the sticky header, and move focus to it so the keyboard and screen readers start there.
 */
function useScrollToSetting() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    const id = decodeURIComponent(hash.slice(1));
    if (!id) return;
    const show = () => {
      const target = document.getElementById(id);
      if (!target) return false;
      target.style.scrollMarginTop = "6rem";
      target.scrollIntoView?.({ block: "start" });
      if (target.tabIndex < 0 && !target.hasAttribute("tabindex")) target.tabIndex = -1;
      target.focus({ preventScroll: true });
      return true;
    };
    if (show()) return;
    const observer = new MutationObserver(() => show() && observer.disconnect());
    observer.observe(document.body, { childList: true, subtree: true });
    const stop = setTimeout(() => observer.disconnect(), WAIT_MS);
    return () => {
      observer.disconnect();
      clearTimeout(stop);
    };
  }, [pathname, hash]);
}
