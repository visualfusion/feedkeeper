import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { api, type Feed, type Folder } from "../api/client.ts";
import { LibrarySidebar } from "../components/LibrarySidebar.tsx";
import { resolvePageExtensions } from "../extensions/host.ts";
import { useExtensions } from "../extensions/useExtensions.ts";
import { hasCommandModifier, isEditableTarget } from "../utils/keyboard.ts";

const STORAGE_KEY_SIDEBAR = "feedkeeper_library_sidebar";
const STORAGE_KEY_SCOPE = "feedkeeper_filter_scope";
const STORAGE_KEY_BOOKMARKED = "feedkeeper_filter_bookmarked";
const STORAGE_KEY_TODAY = "feedkeeper_filter_today";
const STORAGE_KEY_UNREAD = "feedkeeper_filter_unread";

export interface ItemsSidebarBinding {
  filterScope: string;
  bookmarkedOnly: boolean;
  unreadOnly: boolean;
  todayOnly: boolean;
  onSelectAll: () => void;
  onSelectToday: () => void;
  onSelectUnread: () => void;
  onSelectSaved: () => void;
  onSelectScope: (scope: string) => void;
}

interface LibrarySidebarContextValue {
  open: boolean;
  toggle: () => void;
  setOpen: (next: boolean) => void;
  setLibraryData: (feeds: Feed[], folders: Folder[]) => void;
  registerItems: (binding: ItemsSidebarBinding | null) => void;
}

const LibrarySidebarContext = createContext<LibrarySidebarContextValue | null>(null);

export function useLibrarySidebar() {
  return useContext(LibrarySidebarContext);
}

function persistSidebarDesktop(next: boolean) {
  if (!window.matchMedia("(min-width: 1024px)").matches) return;
  try {
    localStorage.setItem(STORAGE_KEY_SIDEBAR, next ? "open" : "closed");
  } catch {
    // Ignore storage errors
  }
}

export function LibrarySidebarProvider({ children }: { children: ReactNode }) {
  const { i18n } = useTranslation();
  const pages = resolvePageExtensions(useExtensions(), i18n.resolvedLanguage || "en");
  const location = useLocation();
  const navigate = useNavigate();

  const [open, setOpenState] = useState<boolean>(() => {
    try {
      if (window.matchMedia("(min-width: 1024px)").matches) {
        return localStorage.getItem(STORAGE_KEY_SIDEBAR) === "open";
      }
    } catch {
      // Ignore storage errors
    }
    return false;
  });

  const [feeds, setFeeds] = useState<Feed[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [itemsState, setItemsState] = useState<{
    filterScope: string;
    bookmarkedOnly: boolean;
    unreadOnly: boolean;
    todayOnly: boolean;
  }>({
    filterScope: "",
    bookmarkedOnly: false,
    unreadOnly: true,
    todayOnly: false,
  });
  const itemsHandlersRef = useRef<Pick<
    ItemsSidebarBinding,
    "onSelectAll" | "onSelectToday" | "onSelectUnread" | "onSelectSaved" | "onSelectScope"
  > | null>(null);
  const [headerHeight, setHeaderHeight] = useState(57);

  const isItemsPage = location.pathname === "/items";
  const isFeedsPage = location.pathname === "/feeds";
  const isExtensionPage = location.pathname.startsWith("/extensions/");
  const isSidebarRoute = isItemsPage || isFeedsPage || isExtensionPage;

  // When landing directly on an extension page, populate folders/feeds for the sidebar if not yet loaded.
  useEffect(() => {
    if (!isExtensionPage || feeds.length > 0 || folders.length > 0) return;
    let cancelled = false;
    Promise.all([api.listFeeds(), api.listFolders().catch(() => ({ folders: [] }))])
      .then(([loadedFeeds, loadedFolders]) => {
        if (cancelled) return;
        setFeeds(loadedFeeds);
        setFolders(loadedFolders.folders);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isExtensionPage, feeds.length, folders.length]);

  useEffect(() => {
    const header = document.querySelector<HTMLElement>("[data-app-header]");
    if (!header) return;
    const update = () => setHeaderHeight(header.getBoundingClientRect().height);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  const setOpen = useCallback((next: boolean) => {
    setOpenState(next);
    persistSidebarDesktop(next);
  }, []);

  const toggle = useCallback(() => {
    setOpenState((prev) => {
      const next = !prev;
      persistSidebarDesktop(next);
      return next;
    });
  }, []);

  const setLibraryData = useCallback((nextFeeds: Feed[], nextFolders: Folder[]) => {
    setFeeds(nextFeeds);
    setFolders(nextFolders);
  }, []);

  const registerItems = useCallback((binding: ItemsSidebarBinding | null) => {
    if (!binding) {
      itemsHandlersRef.current = null;
      return;
    }
    itemsHandlersRef.current = {
      onSelectAll: binding.onSelectAll,
      onSelectToday: binding.onSelectToday,
      onSelectUnread: binding.onSelectUnread,
      onSelectSaved: binding.onSelectSaved,
      onSelectScope: binding.onSelectScope,
    };
    setItemsState((prev) =>
      prev.filterScope === binding.filterScope &&
      prev.bookmarkedOnly === binding.bookmarkedOnly &&
      prev.unreadOnly === binding.unreadOnly &&
      prev.todayOnly === binding.todayOnly
        ? prev
        : {
            filterScope: binding.filterScope,
            bookmarkedOnly: binding.bookmarkedOnly,
            unreadOnly: binding.unreadOnly,
            todayOnly: binding.todayOnly,
          },
    );
  }, []);

  useEffect(() => {
    if (!isSidebarRoute) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open], [role="dialog"], [data-shortcuts-modal][open]')) return;
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement) || hasCommandModifier(event)) {
        return;
      }
      if (event.key === "b" || event.key === "B") {
        event.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isSidebarRoute, toggle]);

  const navigateToItems = useCallback(
    (opts: { scope?: string; saved?: boolean; today?: boolean; unread?: boolean; all?: boolean }) => {
      try {
        if (opts.scope) localStorage.setItem(STORAGE_KEY_SCOPE, opts.scope);
        else localStorage.removeItem(STORAGE_KEY_SCOPE);
        localStorage.setItem(STORAGE_KEY_BOOKMARKED, opts.saved ? "true" : "false");
        localStorage.setItem(STORAGE_KEY_TODAY, opts.today ? "true" : "false");
        if (opts.all || opts.today) localStorage.setItem(STORAGE_KEY_UNREAD, "false");
        else if (opts.unread) localStorage.setItem(STORAGE_KEY_UNREAD, "true");
      } catch {
        // Ignore storage errors
      }
      const params = new URLSearchParams();
      if (opts.all) params.set("all", "1");
      if (opts.today) params.set("today", "1");
      if (opts.unread) params.set("unread", "1");
      if (opts.saved) params.set("saved", "1");
      if (opts.scope?.startsWith("feed:")) params.set("feed", opts.scope.slice(5));
      else if (opts.scope?.startsWith("folder:")) params.set("folder", opts.scope.slice(7));
      const query = params.toString();
      navigate(query ? `/items?${query}` : "/items");
    },
    [navigate],
  );

  const handleSelectAll = useCallback(() => {
    if (isItemsPage && itemsHandlersRef.current) {
      itemsHandlersRef.current.onSelectAll();
    } else {
      navigateToItems({ all: true });
    }
  }, [isItemsPage, navigateToItems]);

  const handleSelectToday = useCallback(() => {
    if (isItemsPage && itemsHandlersRef.current) {
      itemsHandlersRef.current.onSelectToday();
    } else {
      navigateToItems({ today: true });
    }
  }, [isItemsPage, navigateToItems]);

  const handleSelectUnread = useCallback(() => {
    if (isItemsPage && itemsHandlersRef.current) {
      itemsHandlersRef.current.onSelectUnread();
    } else {
      navigateToItems({ unread: true });
    }
  }, [isItemsPage, navigateToItems]);

  const handleSelectSaved = useCallback(() => {
    if (isItemsPage && itemsHandlersRef.current) {
      itemsHandlersRef.current.onSelectSaved();
    } else {
      navigateToItems({ saved: true });
    }
  }, [isItemsPage, navigateToItems]);

  const handleSelectScope = useCallback(
    (scope: string) => {
      if (isItemsPage && itemsHandlersRef.current) {
        itemsHandlersRef.current.onSelectScope(scope);
      } else {
        navigateToItems({ scope });
      }
    },
    [isItemsPage, navigateToItems],
  );

  const value = useMemo<LibrarySidebarContextValue>(
    () => ({ open, toggle, setOpen, setLibraryData, registerItems }),
    [open, toggle, setOpen, setLibraryData, registerItems],
  );

  return (
    <LibrarySidebarContext.Provider value={value}>
      {children}
      {isSidebarRoute && (
        <LibrarySidebar
          open={open}
          onClose={() => setOpen(false)}
          feeds={feeds}
          folders={folders}
          pages={pages}
          filterScope={isItemsPage ? itemsState.filterScope : ""}
          bookmarkedOnly={isItemsPage ? itemsState.bookmarkedOnly : false}
          unreadOnly={isItemsPage ? itemsState.unreadOnly : false}
          todayOnly={isItemsPage ? itemsState.todayOnly : false}
          isSpecialPage={!isItemsPage}
          onSelectAll={handleSelectAll}
          onSelectToday={handleSelectToday}
          onSelectUnread={handleSelectUnread}
          onSelectSaved={handleSelectSaved}
          onSelectScope={handleSelectScope}
          onToggle={toggle}
          headerHeight={headerHeight}
        />
      )}
    </LibrarySidebarContext.Provider>
  );
}
