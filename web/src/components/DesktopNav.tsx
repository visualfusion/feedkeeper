import { useLayoutEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";

import type { PageExtension } from "../extensions/host.ts";

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `relative z-10 flex h-full items-center pt-[5px] text-[14px] transition-colors focus-visible:outline-2 focus-visible:outline-[var(--c-blue3)] ${
    isActive ? "font-semibold text-[var(--c-text)]" : "font-medium text-[var(--c-text-muted)] hover:text-[var(--c-text)]"
  }`;

/** Editorial underline navigation in the header with a sliding active rule matching the active label width. */
export function DesktopNav({ onItemsClick, pages }: { onItemsClick: () => void; pages: PageExtension[] }) {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const containerRef = useRef<HTMLElement>(null);
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);

  const pageIds = pages.map(({ id, label }) => id + label).join("|");

  // Links differ in width (label length per language), so the underline matches the active label exactly.
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => {
      const active = container.querySelector<HTMLElement>('a[aria-current="page"]');
      setIndicator(active ? { left: active.offsetLeft, width: active.offsetWidth } : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    container.querySelectorAll("a").forEach((link) => observer.observe(link));
    return () => observer.disconnect();
  }, [location.pathname, i18n.resolvedLanguage, pageIds]);

  return (
    <nav ref={containerRef} className="relative hidden h-full items-stretch gap-6 md:flex">
      {indicator && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 h-[2px] rounded-full bg-[var(--c-text)] transition-[transform,width] duration-300 ease-[cubic-bezier(0.25,1,0.5,1)] motion-reduce:transition-none"
          style={{ width: indicator.width, transform: `translateX(${indicator.left}px)` }}
        />
      )}
      {pages.map(({ id, label }) => (
        <NavLink key={id} to={`/extensions/${id}`} className={linkClass}>
          {label}
        </NavLink>
      ))}
      <NavLink to="/items" onClick={onItemsClick} className={linkClass}>
        {t("nav.items")}
      </NavLink>
      <NavLink to="/feeds" className={linkClass}>
        {t("nav.feeds")}
      </NavLink>
    </nav>
  );
}
