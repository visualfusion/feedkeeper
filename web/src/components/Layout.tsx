import { useEffect, useState, useSyncExternalStore } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BrandLockup } from "./BrandLockup.tsx";
import { DesktopNav } from "./DesktopNav.tsx";
import { KeyboardShortcutsModal } from "./KeyboardShortcutsModal.tsx";
import { ProfileMenu } from "./ProfileMenu.tsx";
import { OfflineBanner } from "./Offline.tsx";
import { Toaster } from "./Toaster.tsx";
import { GlobalMiniPlayer } from "./GlobalMiniPlayer.tsx";
import { resetItemsScrollY } from "../utils/scrollState.ts";
import { onItemsChanged, refreshBadge } from "../utils/badge.ts";
import { syncNow } from "../utils/offlineSync.ts";
import { hasCommandModifier, isEditableTarget } from "../utils/keyboard.ts";
import { getHideHeaderLogo, subscribeHideHeaderLogo } from "../utils/readingSettings.ts";

import { resolvePageExtensions } from "../extensions/host.ts";
import { useExtensions } from "../extensions/useExtensions.ts";
import { LibrarySidebarProvider } from "../contexts/LibrarySidebarContext.tsx";
import { FeedKeeperStackIcon } from "./LibrarySidebar.tsx";

export function Layout() {
  const { t, i18n } = useTranslation();
  const pages = resolvePageExtensions(useExtensions(), i18n.resolvedLanguage || "en");
  const location = useLocation();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const hideHeaderLogo = useSyncExternalStore(subscribeHideHeaderLogo, getHideHeaderLogo);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target) || hasCommandModifier(event)) return;
      if (event.key === "?") {
        event.preventDefault();
        setShortcutsOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Send changes made offline and keep articles available offline: on start, when the app returns to the foreground and when the connection comes back.
  useEffect(() => {
    const sync = () => void syncNow();
    const onVisible = () => document.visibilityState === "visible" && sync();
    sync();
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // The app icon shows how many articles are unread.
  useEffect(() => {
    let timer: number | undefined;
    const refresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void refreshBadge(), 800);
    };
    const onVisible = () => document.visibilityState === "visible" && refresh();
    refresh();
    const interval = window.setInterval(refresh, 2 * 60 * 1000);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", onVisible);
    const stop = onItemsChanged(refresh);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", onVisible);
      stop();
    };
  }, []);

  // Scroll to top when switching to non-article pages
  useEffect(() => {
    if (location.pathname !== "/items") {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      requestAnimationFrame(() => {
        window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      });
    }
  }, [location.pathname]);

  const handleItemsClick = () => {
    if (location.pathname === "/items") {
      resetItemsScrollY();
      window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    }
  };

  const extensionIndex = pages.findIndex(({ id }) => location.pathname === `/extensions/${id}`);
  const activeTabIndex = extensionIndex >= 0 ? extensionIndex : pages.length +
    (location.pathname.startsWith("/feeds") ? 1 : location.pathname.startsWith("/settings") ? 2 : 0);

  return (
    <LibrarySidebarProvider>
    <div className="min-h-screen flex flex-col overflow-x-clip">
      <header
        data-app-header
        className="sticky top-0 z-30 backdrop-blur-md border-b"
        style={{
          borderColor: "var(--c-border)",
          backgroundColor: "color-mix(in srgb, var(--c-surface) 85%, transparent)",
          paddingTop: "env(safe-area-inset-top, 0px)",
        }}
      >
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-4">
          <div className="flex h-full items-center gap-8 min-w-0">
            {!hideHeaderLogo && (
              <NavLink
                to="/items"
                onClick={handleItemsClick}
                className="flex items-center gap-2.5 shrink-0 hover:opacity-85 transition-opacity"
              >
                <BrandLockup size={28} />
              </NavLink>
            )}

            <DesktopNav onItemsClick={handleItemsClick} pages={pages} />
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <ProfileMenu onOpenShortcuts={() => setShortcutsOpen(true)} />
          </div>
        </div>
      </header>

      <OfflineBanner />

      {/* Main content with bottom padding for mobile tab bar */}
      <main data-app-main className="flex-1 max-w-5xl w-full mx-auto px-4 pt-4 pb-24 md:py-6">
        <div key={location.pathname} className="animate-page-fade">
          <Outlet />
        </div>
      </main>

      <Toaster />
      <GlobalMiniPlayer />

      <KeyboardShortcutsModal isOpen={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {/* Apple-style Floating Liquid Glass Tab Bar for Mobile */}
      <nav
        className="mobile-bottom-nav md:hidden fixed left-3 right-3 max-w-sm mx-auto z-40 pointer-events-auto no-drag select-none"
        aria-label={t("nav.menu")}
      >
        <div
          className="mobile-glass-bar relative flex items-center justify-between p-1 rounded-full transition-all duration-300 no-drag select-none"
          onContextMenu={(e) => e.preventDefault()}
        >
          {/* Sliding active indicator */}
          <div
            aria-hidden="true"
            className="mobile-glass-lens absolute top-1 bottom-1 left-1 rounded-full transition-transform duration-300 ease-[cubic-bezier(0.32,1.15,0.56,1)] pointer-events-none no-drag"
            style={{
              width: `calc((100% - 0.5rem) / ${3 + pages.length})`,
              transform: `translateX(calc(${activeTabIndex} * 100%))`,
            }}
          />

          {pages.map(({ id, label, icon }) => (
            <NavLink key={id} to={`/extensions/${id}`} draggable={false}
              className="relative z-10 flex-1 min-w-0 no-drag select-none">
              {({ isActive }) => (
                <span className={`h-[50px] w-full rounded-full flex flex-col items-center justify-center gap-0.5 transition-colors duration-200 ${isActive
                  ? "text-[var(--c-mobile-nav-active-text)] font-semibold" : "text-[var(--c-text)]/70 hover:text-[var(--c-text)] font-medium"}`}>
                  <svg className={`w-[21px] h-[21px] transition-transform duration-200 pointer-events-none ${isActive ? "scale-105" : ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={isActive ? 2.3 : 1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    {icon.map((path) => <path key={path} d={path} />)}
                  </svg>
                  <span className="text-[10px] leading-tight tracking-tight truncate max-w-full px-1 text-center pointer-events-none select-none">{label}</span>
                </span>
              )}
            </NavLink>
          ))}

          {/* Tab: Articles */}
          <NavLink
            to="/items"
            onClick={handleItemsClick}
            draggable={false}
            onDragStart={(e) => e.preventDefault()}
            onContextMenu={(e) => e.preventDefault()}
            className="relative z-10 flex-1 min-w-0 no-drag select-none"
          >
            {({ isActive }) => (
              <div
                className={`h-[50px] w-full rounded-full flex flex-col items-center justify-center gap-0.5 transition-colors duration-200 cursor-pointer no-drag select-none ${
                  isActive
                    ? "text-[var(--c-mobile-nav-active-text)] font-semibold"
                    : "text-[var(--c-text)]/70 hover:text-[var(--c-text)] font-medium"
                }`}
              >
                <FeedKeeperStackIcon
                  className={`w-[21px] h-[21px] transition-transform duration-200 pointer-events-none ${isActive ? "scale-105" : ""}`}
                />
                <span className="text-[10px] leading-tight tracking-tight truncate max-w-full px-1 pointer-events-none select-none">{t("nav.items")}</span>
              </div>
            )}
          </NavLink>

          {/* Tab: Feeds */}
          <NavLink
            to="/feeds"
            draggable={false}
            onDragStart={(e) => e.preventDefault()}
            onContextMenu={(e) => e.preventDefault()}
            className="relative z-10 flex-1 min-w-0 no-drag select-none"
          >
            {({ isActive }) => (
              <div
                className={`h-[50px] w-full rounded-full flex flex-col items-center justify-center gap-0.5 transition-colors duration-200 cursor-pointer no-drag select-none ${
                  isActive
                    ? "text-[var(--c-mobile-nav-active-text)] font-semibold"
                    : "text-[var(--c-text)]/70 hover:text-[var(--c-text)] font-medium"
                }`}
              >
                <svg
                  className={`w-[21px] h-[21px] transition-transform duration-200 pointer-events-none ${isActive ? "scale-105" : ""}`}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={isActive ? 2.3 : 1.9}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M4 11a9 9 0 0 1 9 9" />
                  <path d="M4 4a16 16 0 0 1 16 16" />
                  <circle cx="5" cy="19" r="1" />
                </svg>
                <span className="text-[10px] leading-tight tracking-tight truncate max-w-full px-1 pointer-events-none select-none">{t("nav.feeds")}</span>
              </div>
            )}
          </NavLink>

          {/* Tab: Settings */}
          <NavLink
            to="/settings"
            draggable={false}
            onDragStart={(e) => e.preventDefault()}
            onContextMenu={(e) => e.preventDefault()}
            className="relative z-10 flex-1 min-w-0 no-drag select-none"
          >
            {({ isActive }) => (
              <div
                className={`h-[50px] w-full rounded-full flex flex-col items-center justify-center gap-0.5 transition-colors duration-200 cursor-pointer no-drag select-none ${
                  isActive
                    ? "text-[var(--c-mobile-nav-active-text)] font-semibold"
                    : "text-[var(--c-text)]/70 hover:text-[var(--c-text)] font-medium"
                }`}
              >
                <svg
                  className={`w-[21px] h-[21px] transition-transform duration-200 pointer-events-none ${isActive ? "scale-105" : ""}`}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={isActive ? 2.3 : 1.9}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                <span className="text-[10px] leading-tight tracking-tight truncate max-w-full px-1 pointer-events-none select-none">{t("nav.settings")}</span>
              </div>
            )}
          </NavLink>
        </div>
      </nav>
    </div>
    </LibrarySidebarProvider>
  );
}
