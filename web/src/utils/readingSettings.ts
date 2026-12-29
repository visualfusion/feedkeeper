const MARK_READ_ON_SCROLL_KEY = "feedkeeper_mark_read_on_scroll";
const CONFIRM_MARK_ALL_READ_KEY = "feedkeeper_confirm_mark_all_read";
const HIDE_HEADER_LOGO_KEY = "feedkeeper_hide_header_logo";
const HIDE_UNREAD_COUNTS_KEY = "feedkeeper_hide_unread_counts";

const hideHeaderLogoListeners = new Set<() => void>();
const hideUnreadCountsListeners = new Set<() => void>();

let hideHeaderLogoState: boolean = (() => {
  try {
    return localStorage.getItem(HIDE_HEADER_LOGO_KEY) === "true";
  } catch {
    return false;
  }
})();

export function subscribeHideHeaderLogo(listener: () => void) {
  hideHeaderLogoListeners.add(listener);
  return () => hideHeaderLogoListeners.delete(listener);
}

export function getHideHeaderLogo(): boolean {
  return hideHeaderLogoState;
}

export function setHideHeaderLogo(hidden: boolean): void {
  hideHeaderLogoState = hidden;
  try {
    if (hidden) localStorage.setItem(HIDE_HEADER_LOGO_KEY, "true");
    else localStorage.removeItem(HIDE_HEADER_LOGO_KEY);
  } catch {
    // Ignore localStorage errors
  }
  hideHeaderLogoListeners.forEach((listener) => listener());
}

let hideUnreadCountsState: boolean = (() => {
  try {
    return localStorage.getItem(HIDE_UNREAD_COUNTS_KEY) === "true";
  } catch {
    return false;
  }
})();

export function subscribeHideUnreadCounts(listener: () => void) {
  hideUnreadCountsListeners.add(listener);
  return () => hideUnreadCountsListeners.delete(listener);
}

export function getHideUnreadCounts(): boolean {
  return hideUnreadCountsState;
}

export function setHideUnreadCounts(hidden: boolean): void {
  hideUnreadCountsState = hidden;
  try {
    if (hidden) localStorage.setItem(HIDE_UNREAD_COUNTS_KEY, "true");
    else localStorage.removeItem(HIDE_UNREAD_COUNTS_KEY);
  } catch {
    // Ignore localStorage errors
  }
  hideUnreadCountsListeners.forEach((listener) => listener());
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === HIDE_HEADER_LOGO_KEY) {
      const next = event.newValue === "true";
      if (next === hideHeaderLogoState) return;
      hideHeaderLogoState = next;
      hideHeaderLogoListeners.forEach((listener) => listener());
    } else if (event.key === HIDE_UNREAD_COUNTS_KEY) {
      const next = event.newValue === "true";
      if (next === hideUnreadCountsState) return;
      hideUnreadCountsState = next;
      hideUnreadCountsListeners.forEach((listener) => listener());
    }
  });
}

export function getMarkReadOnScroll(): boolean {
  try {
    return localStorage.getItem(MARK_READ_ON_SCROLL_KEY) === "true";
  } catch {
    return false;
  }
}

export function setMarkReadOnScroll(enabled: boolean): void {
  try {
    localStorage.setItem(MARK_READ_ON_SCROLL_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore localStorage errors
  }
}

export function getConfirmMarkAllRead(): boolean {
  try {
    return localStorage.getItem(CONFIRM_MARK_ALL_READ_KEY) !== "false";
  } catch {
    return true;
  }
}

export function setConfirmMarkAllRead(enabled: boolean): void {
  try {
    localStorage.setItem(CONFIRM_MARK_ALL_READ_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore localStorage errors
  }
}
