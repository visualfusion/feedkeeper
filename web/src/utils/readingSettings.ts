const MARK_READ_ON_SCROLL_KEY = "feedkeeper_mark_read_on_scroll";
const CONFIRM_MARK_ALL_READ_KEY = "feedkeeper_confirm_mark_all_read";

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
