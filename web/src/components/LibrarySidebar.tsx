import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Calendar, ChevronLeft, ChevronRight, CircleDashed, Star } from "lucide-react";
import type { Feed, Folder } from "../api/client.ts";
import type { PageExtension } from "../extensions/host.ts";
import { Favicon } from "./Favicon.tsx";
import { SectionIcon } from "./SectionIcon.tsx";
import { feedErrorMessage } from "../utils/feedError.ts";
import { getHideUnreadCounts, subscribeHideUnreadCounts } from "../utils/readingSettings.ts";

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

export function FeedKeeperStackIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="2 -81 92 92" fill="currentColor" aria-hidden="true">
      <path d="M21.979 -68.546L22.059 -69.462L22.297 -70.351L22.686 -71.186L23.214 -71.94L23.865 -72.59L24.619 -73.118L25.453 -73.507L26.342 -73.745L27.259 -73.826L68.865 -73.826L69.782 -73.745L70.671 -73.507L71.505 -73.118L72.259 -72.59L72.91 -71.94L73.438 -71.186L73.827 -70.351L74.065 -69.462L74.145 -68.546ZM14.428 -58.918L14.509 -59.835L14.747 -60.724L15.136 -61.558L15.664 -62.312L16.314 -62.963L17.068 -63.491L17.903 -63.88L18.792 -64.118L19.708 -64.198L76.416 -64.198L77.332 -64.118L78.221 -63.88L79.056 -63.491L79.81 -62.963L80.46 -62.312L80.988 -61.558L81.377 -60.724L81.615 -59.835L81.696 -58.918ZM19.142 -54.571L76.982 -54.571L78.334 -54.48L79.631 -54.215L80.86 -53.788L82.01 -53.211L83.07 -52.496L84.026 -51.654L84.868 -50.697L85.584 -49.637L86.161 -48.487L86.588 -47.258L86.853 -45.961L86.944 -44.61L86.944 -5.714L86.853 -4.362L86.588 -3.065L86.161 -1.836L85.584 -0.686L84.868 0.374L84.026 1.33L83.07 2.172L82.01 2.888L80.86 3.465L79.631 3.892L78.334 4.157L76.982 4.248L19.142 4.248L17.79 4.157L16.493 3.892L15.264 3.465L14.114 2.888L13.054 2.172L12.098 1.33L11.256 0.374L10.54 -0.686L9.963 -1.836L9.536 -3.065L9.271 -4.362L9.18 -5.714L9.18 -44.61L9.271 -45.961L9.536 -47.258L9.963 -48.487L10.54 -49.637L11.256 -50.697L12.098 -51.654L13.054 -52.496L14.114 -53.211L15.264 -53.788L16.493 -54.215L17.79 -54.48L19.142 -54.571ZM19.142 -49.291L18.506 -49.248L17.897 -49.124L17.319 -48.923L16.779 -48.652L16.281 -48.316L15.831 -47.92L15.436 -47.47L15.099 -46.972L14.828 -46.432L14.627 -45.854L14.503 -45.245L14.46 -44.61L14.46 -5.714L14.503 -5.078L14.627 -4.469L14.828 -3.891L15.099 -3.351L15.436 -2.853L15.831 -2.403L16.281 -2.007L16.779 -1.671L17.319 -1.4L17.897 -1.199L18.506 -1.075L19.142 -1.032L76.982 -1.032L77.618 -1.075L78.227 -1.199L78.805 -1.4L79.345 -1.671L79.843 -2.007L80.293 -2.403L80.688 -2.853L81.025 -3.351L81.296 -3.891L81.497 -4.469L81.621 -5.078L81.664 -5.714L81.664 -44.61L81.621 -45.245L81.497 -45.854L81.296 -46.432L81.025 -46.972L80.688 -47.47L80.293 -47.92L79.843 -48.316L79.345 -48.652L78.805 -48.923L78.227 -49.124L77.618 -49.248L76.982 -49.291ZM27.012 -33.856L39.825 -33.856L40.384 -33.818L40.92 -33.709L41.428 -33.532L41.904 -33.294L42.342 -32.998L42.737 -32.65L43.085 -32.254L43.381 -31.816L43.62 -31.341L43.796 -30.832L43.906 -30.296L43.944 -29.738L43.944 -16.925L43.906 -16.366L43.796 -15.83L43.62 -15.322L43.381 -14.846L43.085 -14.408L42.737 -14.013L42.342 -13.665L41.904 -13.369L41.428 -13.13L40.92 -12.954L40.384 -12.844L39.825 -12.806L27.012 -12.806L26.454 -12.844L25.918 -12.954L25.409 -13.13L24.934 -13.369L24.496 -13.665L24.1 -14.013L23.752 -14.408L23.456 -14.846L23.218 -15.322L23.041 -15.83L22.932 -16.366L22.894 -16.925L22.894 -29.738L22.932 -30.296L23.041 -30.832L23.218 -31.341L23.456 -31.816L23.752 -32.254L24.1 -32.65L24.496 -32.998L24.934 -33.294L25.409 -33.532L25.918 -33.709L26.454 -33.818L27.012 -33.856ZM50.808 -33.944L73.23 -33.944L73.552 -33.922L73.862 -33.859L74.155 -33.757L74.429 -33.62L74.682 -33.449L74.91 -33.248L75.111 -33.02L75.282 -32.767L75.419 -32.493L75.521 -32.2L75.584 -31.89L75.606 -31.568L75.606 -31.568L75.584 -31.246L75.521 -30.936L75.419 -30.643L75.282 -30.369L75.111 -30.116L74.91 -29.888L74.682 -29.687L74.429 -29.516L74.155 -29.379L73.862 -29.277L73.552 -29.214L73.23 -29.192L50.808 -29.192L50.485 -29.214L50.176 -29.277L49.883 -29.379L49.608 -29.516L49.356 -29.687L49.128 -29.888L48.927 -30.116L48.756 -30.369L48.618 -30.643L48.516 -30.936L48.453 -31.246L48.432 -31.568L48.432 -31.568L48.453 -31.89L48.516 -32.2L48.618 -32.493L48.756 -32.767L48.927 -33.02L49.128 -33.248L49.356 -33.449L49.608 -33.62L49.883 -33.757L50.176 -33.859L50.485 -33.922L50.808 -33.944ZM50.808 -25.707L73.23 -25.707L73.552 -25.686L73.862 -25.622L74.155 -25.52L74.429 -25.383L74.682 -25.212L74.91 -25.011L75.111 -24.783L75.282 -24.53L75.419 -24.256L75.521 -23.963L75.584 -23.654L75.606 -23.331L75.606 -23.331L75.584 -23.009L75.521 -22.7L75.419 -22.406L75.282 -22.132L75.111 -21.879L74.91 -21.651L74.682 -21.45L74.429 -21.28L74.155 -21.142L73.862 -21.04L73.552 -20.977L73.23 -20.955L50.808 -20.955L50.485 -20.977L50.176 -21.04L49.883 -21.142L49.608 -21.28L49.356 -21.45L49.128 -21.651L48.927 -21.879L48.756 -22.132L48.618 -22.406L48.516 -22.7L48.453 -23.009L48.432 -23.331L48.432 -23.331L48.453 -23.654L48.516 -23.963L48.618 -24.256L48.756 -24.53L48.927 -24.783L49.128 -25.011L49.356 -25.212L49.608 -25.383L49.883 -25.52L50.176 -25.622L50.485 -25.686L50.808 -25.707ZM50.808 -17.47L64.536 -17.47L64.858 -17.449L65.167 -17.386L65.46 -17.284L65.735 -17.146L65.988 -16.975L66.216 -16.774L66.417 -16.546L66.587 -16.294L66.725 -16.019L66.827 -15.726L66.89 -15.417L66.912 -15.094L66.912 -15.094L66.89 -14.772L66.827 -14.463L66.725 -14.17L66.587 -13.895L66.417 -13.642L66.216 -13.414L65.988 -13.213L65.735 -13.043L65.46 -12.905L65.167 -12.803L64.858 -12.74L64.536 -12.718L50.808 -12.718L50.485 -12.74L50.176 -12.803L49.883 -12.905L49.608 -13.043L49.356 -13.213L49.128 -13.414L48.927 -13.642L48.756 -13.895L48.618 -14.17L48.516 -14.463L48.453 -14.772L48.432 -15.094L48.432 -15.094L48.453 -15.417L48.516 -15.726L48.618 -16.019L48.756 -16.294L48.927 -16.546L49.128 -16.774L49.356 -16.975L49.608 -17.146L49.883 -17.284L50.176 -17.386L50.485 -17.449L50.808 -17.47Z" />
    </svg>
  );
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
  onToggle: () => void;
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
  onToggle,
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

  const hideUnreadCounts = useSyncExternalStore(subscribeHideUnreadCounts, getHideUnreadCounts);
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
        {!hideUnreadCounts && unread > 0 && (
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
          <FeedKeeperStackIcon className="h-4 w-4 shrink-0" />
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
          {!hideUnreadCounts && totalUnread > 0 && (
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
                      {!hideUnreadCounts && unread > 0 && (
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
      <>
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
        </aside>
        <button
          type="button"
          onClick={onToggle}
          aria-label={t("items.toggleSidebar")}
          aria-expanded={open}
          aria-controls="library-sidebar"
          title={t("items.toggleSidebar")}
          data-sidebar-handle={open ? "open" : "closed"}
          className="library-sidebar-handle fixed left-0 top-1/2 z-[26] flex h-14 w-6 items-center justify-center rounded-r-xl border border-l-0 border-[var(--c-border)] bg-[var(--c-surface)] text-[var(--c-text-muted)] shadow-sm hover:bg-[var(--c-surface-hover)] hover:text-[var(--c-text)]"
        >
          {open ? (
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </>,
      document.body,
    );
  }

  if (!open) {
    return createPortal(
      <button
        type="button"
        onClick={onToggle}
        aria-label={t("items.toggleSidebar")}
        aria-expanded={false}
        aria-controls="library-sidebar"
        title={t("items.toggleSidebar")}
        data-sidebar-handle="closed"
        className="fixed left-0 top-1/2 z-30 flex h-14 w-6 -translate-y-1/2 items-center justify-center rounded-r-xl border border-l-0 border-[var(--c-border)] bg-[var(--c-surface)] text-[var(--c-text-muted)] shadow-sm transition-colors hover:bg-[var(--c-surface-hover)] hover:text-[var(--c-text)]"
      >
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>,
      document.body,
    );
  }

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
        <button
          type="button"
          onClick={onClose}
          aria-label={t("items.toggleSidebar")}
          aria-expanded={true}
          aria-controls="library-sidebar"
          title={t("items.toggleSidebar")}
          data-sidebar-handle="open"
          className="absolute left-full top-1/2 flex h-14 w-6 -translate-y-1/2 items-center justify-center rounded-r-xl border border-l-0 border-[var(--c-border)] bg-[var(--c-surface)] text-[var(--c-text-muted)] shadow-md transition-colors hover:bg-[var(--c-surface-hover)] hover:text-[var(--c-text)]"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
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
