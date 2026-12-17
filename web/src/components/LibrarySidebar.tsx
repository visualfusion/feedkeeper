import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Calendar, CircleDashed, Newspaper, Star } from "lucide-react";
import type { Feed, Folder } from "../api/client.ts";
import type { PageExtension } from "../extensions/host.ts";
import { Favicon } from "./Favicon.tsx";
import { SectionIcon } from "./SectionIcon.tsx";
import { feedErrorMessage } from "../utils/feedError.ts";

const EXPANDED_FOLDERS_KEY = "feedkeeper_expanded_folders";
const DESKTOP_SIDEBAR_QUERY = "(min-width: 1024px)";

export function useIsDesktopSidebar() {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(DESKTOP_SIDEBAR_QUERY);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia(DESKTOP_SIDEBAR_QUERY).matches,
  );
}

function loadExpandedFolders(): number[] {
  try {
    const raw = localStorage.getItem(EXPANDED_FOLDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is number => typeof id === "number") : [];
  } catch {
    return [];
  }
}

function saveExpandedFolders(ids: number[]) {
  try {
    localStorage.setItem(EXPANDED_FOLDERS_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage errors
  }
}

export interface LibrarySidebarProps {
  open: boolean;
  onClose: () => void;
  feeds: Feed[];
  folders: Folder[];
  pages?: PageExtension[];
  filterScope: string;
  bookmarkedOnly: boolean;
  unreadOnly?: boolean;
  todayOnly?: boolean;
  isSpecialPage?: boolean;
  onSelectAll: () => void;
  onSelectToday: () => void;
  onSelectUnread: () => void;
  onSelectSaved: () => void;
  onSelectScope: (scope: string) => void;
  headerHeight: number;
}

export function LibrarySidebar({
  open,
  onClose,
  feeds,
  folders,
  pages = [],
  filterScope,
  bookmarkedOnly,
  unreadOnly = false,
  todayOnly = false,
  isSpecialPage = false,
  onSelectAll,
  onSelectToday,
  onSelectUnread,
  onSelectSaved,
  onSelectScope,
  headerHeight,
}: LibrarySidebarProps) {
  const { t } = useTranslation();
  const isDesktop = useIsDesktopSidebar();
  const [expandedIds, setExpandedIds] = useState<number[]>(loadExpandedFolders);

  const expandedSet = useMemo(() => new Set(expandedIds), [expandedIds]);

  // Auto-expand the parent folder when a child feed is currently active.
  useEffect(() => {
    if (!filterScope.startsWith("feed:")) return;
    const feedId = Number(filterScope.slice(5));
    const activeFeed = feeds.find((f) => f.id === feedId);
    const parentFolderId = activeFeed?.folder_id;
    if (parentFolderId == null || expandedSet.has(parentFolderId)) return;
    setExpandedIds((prev) => {
      if (prev.includes(parentFolderId)) return prev;
      const next = [...prev, parentFolderId];
      saveExpandedFolders(next);
      return next;
    });
  }, [filterScope, feeds, expandedSet]);

  // Close mobile/tablet drawer on Escape.
  useEffect(() => {
    if (!open || isDesktop) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, isDesktop, onClose]);

  const totalUnread = feeds.reduce((sum, feed) => sum + (feed.unread_count || 0), 0);
  const ungroupedFeeds = feeds.filter((feed) => feed.folder_id == null);

  function toggleFolder(folderId: number) {
    setExpandedIds((prev) => {
      const next = prev.includes(folderId) ? prev.filter((id) => id !== folderId) : [...prev, folderId];
      saveExpandedFolders(next);
      return next;
    });
  }

  function handleSelect(action: () => void) {
    action();
    if (!isDesktop) onClose();
  }

  function renderFeedRow(feed: Feed, indented = false) {
    const scope = `feed:${feed.id}`;
    const active = !isSpecialPage && filterScope === scope && !bookmarkedOnly;
    const label = feed.label ?? feed.title ?? feed.url;
    const unread = feed.unread_count || 0;

    return (
      <button
        key={feed.id}
        type="button"
        onClick={() => handleSelect(() => onSelectScope(scope))}
        aria-current={active ? "page" : undefined}
        className={`group flex w-full items-center gap-2.5 rounded-lg py-1.5 pr-2.5 text-left text-sm transition-colors ${
          indented ? "pl-7" : "pl-2.5"
        } ${
          active
            ? "bg-[var(--c-surface-hover)] font-medium text-[var(--c-text)]"
            : "text-[var(--c-text-muted)] hover:bg-[var(--c-surface-hover)] hover:text-[var(--c-text)]"
        }`}
      >
        <Favicon
          feedId={feed.id}
          iconHash={feed.icon_hash}
          iconUrl={feed.icon_url}
          siteUrl={feed.site_url}
          feedUrl={feed.url}
          fallbackName={label}
          className="h-4 w-4 shrink-0 rounded-xs object-contain"
        />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {feed.consecutive_errors > 0 && (() => {
          const errorLabel = feed.last_error ? feedErrorMessage(t, feed.last_error, feed.url) : t("items.feedUnavailableTitle");
          return (
            <span
              title={errorLabel}
              aria-label={errorLabel}
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
            />
          );
        })()}
        {unread > 0 && (
          <span className="shrink-0 text-xs tabular-nums text-[var(--c-text-muted)]">
            {unread}
          </span>
        )}
      </button>
    );
  }

  const allActive = !isSpecialPage && filterScope === "" && !bookmarkedOnly && !todayOnly && !unreadOnly;
  const todayActive = !isSpecialPage && filterScope === "" && !bookmarkedOnly && todayOnly;
  const unreadActive = !isSpecialPage && filterScope === "" && !bookmarkedOnly && !todayOnly && unreadOnly;
  const savedActive = !isSpecialPage && filterScope === "" && bookmarkedOnly;

  const navContent = (
    <nav aria-label={t("items.library")} className="flex flex-col gap-5">
      <div className="flex flex-col gap-0.5">
        {pages.map(({ id, label, icon }) => (
          <NavLink
            key={id}
            to={`/extensions/${id}`}
            onClick={!isDesktop ? onClose : undefined}
            className={({ isActive }) =>
              `flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors ${
                isActive
                  ? "bg-[var(--c-surface-hover)] font-medium text-[var(--c-text)]"
                  : "text-[var(--c-text-muted)] hover:bg-[var(--c-surface-hover)] hover:text-[var(--c-text)]"
              }`
            }
          >
            <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {icon.map((path) => (
                <path key={path} d={path} />
              ))}
            </svg>
            <span className="min-w-0 flex-1 truncate">{label}</span>
          </NavLink>
        ))}

        <button
          type="button"
          onClick={() => handleSelect(onSelectAll)}
          aria-current={allActive ? "page" : undefined}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors ${
            allActive
              ? "bg-[var(--c-surface-hover)] font-medium text-[var(--c-text)]"
              : "text-[var(--c-text-muted)] hover:bg-[var(--c-surface-hover)] hover:text-[var(--c-text)]"
          }`}
        >
          <Newspaper className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{t("items.allArticles")}</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelect(onSelectToday)}
          aria-current={todayActive ? "page" : undefined}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors ${
            todayActive
              ? "bg-[var(--c-surface-hover)] font-medium text-[var(--c-text)]"
              : "text-[var(--c-text-muted)] hover:bg-[var(--c-surface-hover)] hover:text-[var(--c-text)]"
          }`}
        >
          <Calendar className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{t("items.today")}</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelect(onSelectUnread)}
          aria-current={unreadActive ? "page" : undefined}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors ${
            unreadActive
              ? "bg-[var(--c-surface-hover)] font-medium text-[var(--c-text)]"
              : "text-[var(--c-text-muted)] hover:bg-[var(--c-surface-hover)] hover:text-[var(--c-text)]"
          }`}
        >
          <CircleDashed className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{t("items.unread")}</span>
          {totalUnread > 0 && (
            <span className="shrink-0 text-xs tabular-nums text-[var(--c-text-muted)]">
              {totalUnread}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleSelect(onSelectSaved)}
          aria-current={savedActive ? "page" : undefined}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors ${
            savedActive
              ? "bg-[var(--c-surface-hover)] font-medium text-[var(--c-text)]"
              : "text-[var(--c-text-muted)] hover:bg-[var(--c-surface-hover)] hover:text-[var(--c-text)]"
          }`}
        >
          <Star className="h-4 w-4 shrink-0" fill={savedActive ? "currentColor" : "none"} aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{t("items.saved")}</span>
        </button>
      </div>

      {(folders.length > 0 || ungroupedFeeds.length > 0) && (
        <div className="flex flex-col gap-1">
          <div className="px-2.5 text-[11px] font-semibold tracking-[0.08em] uppercase text-[var(--c-text-muted)]">
            {t("items.sections")}
          </div>

          <div className="flex flex-col gap-0.5">
            {folders.map((folder) => {
              const scope = `folder:${folder.id}`;
              const active = !isSpecialPage && filterScope === scope && !bookmarkedOnly;
              const isExpanded = expandedSet.has(folder.id);
              const folderFeeds = feeds.filter((feed) => feed.folder_id === folder.id);
              const unread = folder.unread_count || 0;

              return (
                <div key={folder.id} className="flex flex-col">
                  <div
                    className={`flex items-center rounded-lg transition-colors ${
                      active
                        ? "bg-[var(--c-surface-hover)] text-[var(--c-text)]"
                        : "text-[var(--c-text-muted)] hover:bg-[var(--c-surface-hover)] hover:text-[var(--c-text)]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleFolder(folder.id)}
                      aria-expanded={isExpanded}
                      aria-label={isExpanded ? t("items.collapseFolder") : t("items.expandFolder")}
                      className="flex h-8 w-6 shrink-0 items-center justify-center rounded-l-lg text-[var(--c-text-muted)] hover:text-[var(--c-text)]"
                    >
                      <svg
                        className={`h-3 w-3 transition-transform duration-150 motion-reduce:transition-none ${isExpanded ? "rotate-90" : ""}`}
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.25"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <polyline points="9 18 15 12 9 6" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelect(() => onSelectScope(scope))}
                      aria-current={active ? "page" : undefined}
                      className={`flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-2.5 text-left text-sm ${
                        active ? "font-medium text-[var(--c-text)]" : ""
                      }`}
                    >
                      <SectionIcon symbol={folder.icon_symbol} className="h-4 w-4 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{folder.name}</span>
                      {unread > 0 && (
                        <span className="shrink-0 text-xs tabular-nums text-[var(--c-text-muted)]">
                          {unread}
                        </span>
                      )}
                    </button>
                  </div>

                  {isExpanded && folderFeeds.length > 0 && (
                    <div className="mt-0.5 flex flex-col gap-0.5">
                      {folderFeeds.map((feed) => renderFeedRow(feed, true))}
                    </div>
                  )}
                </div>
              );
            })}

            {ungroupedFeeds.length > 0 && (
              <div className={`flex flex-col gap-0.5 ${folders.length > 0 ? "mt-2 border-t border-[var(--c-border)] pt-2" : ""}`}>
                {ungroupedFeeds.map((feed) => renderFeedRow(feed, false))}
              </div>
            )}
          </div>
        </div>
      )}
    </nav>
  );

  const footerLink = (closeAfterClick: boolean) => (
    <div className="shrink-0 border-t border-[var(--c-border)] px-3 py-2.5">
      <NavLink
        to="/feeds"
        onClick={closeAfterClick ? onClose : undefined}
        className={({ isActive }) =>
          `flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors ${
            isActive
              ? "bg-[var(--c-surface-hover)] font-medium text-[var(--c-text)]"
              : "text-[var(--c-text-muted)] hover:bg-[var(--c-surface-hover)] hover:text-[var(--c-text)]"
          }`
        }
      >
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 11a9 9 0 0 1 9 9" />
          <path d="M4 4a16 16 0 0 1 16 16" />
          <circle cx="5" cy="19" r="1" />
        </svg>
        <span className="truncate">{t("nav.feeds")}</span>
      </NavLink>
    </div>
  );

  if (isDesktop) {
    return createPortal(
      <aside
        id="library-sidebar"
        data-library-sidebar={open ? "open" : "closed"}
        aria-hidden={!open}
        inert={!open}
        className="library-sidebar-panel fixed left-0 bottom-0 z-[25] flex w-[264px] flex-col border-r border-[var(--c-border)] bg-[var(--c-surface)]"
        style={{ top: headerHeight }}
      >
        <div className="flex-1 overflow-y-auto px-3 py-4">
          {navContent}
        </div>
        {footerLink(false)}
      </aside>,
      document.body,
    );
  }

  if (!open) return null;

  return createPortal(
    <div
      id="library-sidebar"
      data-library-sidebar="open"
      role="dialog"
      aria-modal="true"
      aria-label={t("items.library")}
      className="fixed inset-0 z-50 flex"
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <aside className="library-sidebar-panel relative z-10 flex h-full w-[min(85vw,300px)] flex-col border-r border-[var(--c-border)] bg-[var(--c-surface)] shadow-2xl">
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--c-border)] px-4">
          <span className="text-sm font-semibold text-[var(--c-text)]">{t("items.library")}</span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            title={t("common.close")}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--c-border)] text-[var(--c-text-muted)] transition-colors hover:bg-[var(--c-surface-hover)] hover:text-[var(--c-text)]"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          {navContent}
        </div>
        {footerLink(true)}
      </aside>
    </div>,
    document.body,
  );
}
