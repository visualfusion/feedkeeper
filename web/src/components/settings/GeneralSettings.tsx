import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { LanguageSwitcher } from "../LanguageSwitcher.tsx";
import { currentInstallMode, promptInstall, subscribeInstallPrompt } from "../../utils/installPrompt.ts";
import { getTheme, setTheme, subscribeTheme, type Theme } from "../../utils/theme.ts";
import { offlineEnabled, offlineItems, readSnapshot, setOfflineEnabled } from "../../utils/offlineStore.ts";
import { removeOfflineCopy, syncOfflineCopy } from "../../utils/offlineSync.ts";
import { disablePush, enablePush, pushStatus, type PushStatus } from "../../utils/push.ts";
import { api } from "../../api/client.ts";
import { toast } from "../../utils/toast.ts";
import {
  getConfirmMarkAllRead,
  getHideHeaderLogo,
  getHideUnreadCounts,
  getMarkReadOnScroll,
  setConfirmMarkAllRead,
  setHideHeaderLogo,
  setHideUnreadCounts,
  setMarkReadOnScroll,
  subscribeHideHeaderLogo,
  subscribeHideUnreadCounts,
} from "../../utils/readingSettings.ts";
import { AppStoreBadge, SettingsCard, SettingRow, Toggle } from "./ui.tsx";

function ThemeSwitch() {
  const { t } = useTranslation();
  const theme = useSyncExternalStore(subscribeTheme, getTheme);
  const options: { value: Theme; label: string }[] = [
    { value: "light", label: t("settings.themeLight") },
    { value: "dark", label: t("settings.themeDark") },
    { value: "system", label: t("settings.themeSystem") },
  ];

  return (
    <div className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--c-border)] p-0.5" role="group" aria-label={t("settings.theme")}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => setTheme(option.value)}
          aria-pressed={theme === option.value}
          className={`h-8 rounded-lg px-3 text-sm font-medium transition-colors cursor-pointer ${
            theme === option.value
              ? "border border-[var(--c-mobile-nav-active-border)] bg-[var(--c-mobile-nav-active)] text-[var(--c-text)] shadow-sm"
              : "text-[var(--c-text-muted)] hover:text-[var(--c-text)]"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function InstallRow() {
  const { t } = useTranslation();
  const mode = useSyncExternalStore(subscribeInstallPrompt, currentInstallMode);
  if (mode === "installed" || mode === "unsupported") return null;

  return (
    <SettingRow
      label={t("settings.installApp")}
      hint={mode === "ios" ? t("settings.installAppIos") : mode === "mac-safari" ? t("settings.installAppMacSafari") : t("settings.installAppHint")}
    >
      {mode === "prompt" && (
        <button type="button" onClick={() => void promptInstall()} className="btn-primary whitespace-nowrap">{t("settings.installAppButton")}</button>
      )}
    </SettingRow>
  );
}

function NativeAppRow() {
  const { t } = useTranslation();
  return (
    <SettingRow label={t("settings.nativeApp")} hint={t("settings.nativeAppHint")} inline>
      <AppStoreBadge alt={t("settings.nativeAppButton")} heightClass="h-10" />
    </SettingRow>
  );
}

function NotificationsRow() {
  const { t, i18n } = useTranslation();
  const installMode = useSyncExternalStore(subscribeInstallPrompt, currentInstallMode);
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void pushStatus().then(setStatus).catch(() => setStatus("unsupported"));
  }, []);

  if (status === null) return <SettingRow label={t("settings.notifications")} />;
  if (status === "unsupported") {
    // iPhones and iPads only deliver notifications to apps on the home screen.
    const hint = installMode === "ios" ? t("settings.notificationsIos") : t("settings.notificationsUnsupported");
    return <SettingRow label={t("settings.notifications")} hint={hint} />;
  }

  async function onChange(checked: boolean) {
    setBusy(true);
    try {
      if (checked) setStatus(await enablePush());
      else {
        await disablePush();
        setStatus("off");
      }
    } catch {
      toast.error(t("common.error"));
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    try {
      const { delivered } = await api.sendTestPush(i18n.resolvedLanguage ?? "en");
      if (delivered === 0) toast.error(t("settings.notificationsTestFailed"));
    } catch {
      toast.error(t("common.error"));
    }
  }

  return (
    <SettingRow
      label={t("settings.notifications")}
      hint={status === "blocked" ? t("settings.notificationsBlocked") : t("settings.notificationsHint")}
      htmlFor="notifications-toggle"
      inline
    >
      <div className="flex items-center gap-3">
        {status === "on" && <button type="button" onClick={() => void sendTest()} className="btn-secondary">{t("settings.notificationsTest")}</button>}
        <Toggle id="notifications-toggle" label={t("settings.notifications")} checked={status === "on"} onChange={(checked) => !busy && status !== "blocked" && void onChange(checked)} />
      </div>
    </SettingRow>
  );
}

function OfflineRow() {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState(offlineEnabled);
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    void readSnapshot().then((snapshot) => setCount(snapshot ? offlineItems(snapshot).length : null));
  }, [enabled]);

  async function onChange(checked: boolean) {
    setEnabled(checked);
    setOfflineEnabled(checked);
    if (!checked) {
      await removeOfflineCopy();
      setCount(null);
      return;
    }
    const stored = await syncOfflineCopy({ force: true });
    if (stored !== null) setCount(stored);
  }

  return (
    <SettingRow
      label={t("settings.offlineSaved")}
      hint={`${t("settings.offlineSavedHint")}${enabled && count !== null ? ` ${t("settings.offlineSavedCount", { count })}` : ""}`}
      htmlFor="offline-saved-toggle"
      inline
    >
      <Toggle id="offline-saved-toggle" label={t("settings.offlineSaved")} checked={enabled} onChange={(checked) => void onChange(checked)} />
    </SettingRow>
  );
}

export function GeneralSettings() {
  const { t } = useTranslation();
  const [autoReaderMode, setAutoReaderMode] = useState(() => localStorage.getItem("feedkeeper_auto_reader_mode") !== "false");
  const [markReadOnScroll, setMarkReadOnScrollState] = useState(getMarkReadOnScroll);
  const [confirmMarkAllRead, setConfirmMarkAllReadState] = useState(getConfirmMarkAllRead);
  const hideHeaderLogo = useSyncExternalStore(subscribeHideHeaderLogo, getHideHeaderLogo);
  const hideUnreadCounts = useSyncExternalStore(subscribeHideUnreadCounts, getHideUnreadCounts);

  return (
    <div className="flex flex-col gap-4">
      <SettingsCard title={t("settings.appearanceTitle")}>
        <SettingRow label={t("settings.theme")} hint={t("settings.themeHint")}>
          <ThemeSwitch />
        </SettingRow>
        <SettingRow label={t("settings.language")} hint={t("settings.languageHint")}>
          <LanguageSwitcher />
        </SettingRow>
        <SettingRow label={t("settings.hideHeaderLogo")} hint={t("settings.hideHeaderLogoHint")} htmlFor="hide-header-logo-toggle" inline>
          <Toggle
            id="hide-header-logo-toggle"
            label={t("settings.hideHeaderLogo")}
            checked={hideHeaderLogo}
            onChange={(checked) => setHideHeaderLogo(checked)}
          />
        </SettingRow>
        <SettingRow label={t("settings.hideUnreadCounts")} hint={t("settings.hideUnreadCountsHint")} htmlFor="hide-unread-counts-toggle" inline>
          <Toggle
            id="hide-unread-counts-toggle"
            label={t("settings.hideUnreadCounts")}
            checked={hideUnreadCounts}
            onChange={(checked) => setHideUnreadCounts(checked)}
          />
        </SettingRow>
      </SettingsCard>

      <SettingsCard title={t("settings.readingTitle")}>
        <SettingRow label={t("settings.autoReaderMode")} hint={t("settings.autoReaderModeHint")} htmlFor="auto-reader-toggle" inline>
          <Toggle
            id="auto-reader-toggle"
            label={t("settings.autoReaderMode")}
            checked={autoReaderMode}
            onChange={(checked) => {
              setAutoReaderMode(checked);
              localStorage.setItem("feedkeeper_auto_reader_mode", checked ? "true" : "false");
            }}
          />
        </SettingRow>
        <SettingRow label={t("settings.markReadOnScroll")} hint={t("settings.markReadOnScrollHint")} htmlFor="mark-read-on-scroll-toggle" inline>
          <Toggle
            id="mark-read-on-scroll-toggle"
            label={t("settings.markReadOnScroll")}
            checked={markReadOnScroll}
            onChange={(checked) => {
              setMarkReadOnScrollState(checked);
              setMarkReadOnScroll(checked);
            }}
          />
        </SettingRow>
        <SettingRow label={t("settings.confirmMarkAllRead")} hint={t("settings.confirmMarkAllReadHint")} htmlFor="confirm-mark-all-read-toggle" inline>
          <Toggle
            id="confirm-mark-all-read-toggle"
            label={t("settings.confirmMarkAllRead")}
            checked={confirmMarkAllRead}
            onChange={(checked) => {
              setConfirmMarkAllReadState(checked);
              setConfirmMarkAllRead(checked);
            }}
          />
        </SettingRow>
      </SettingsCard>

      <SettingsCard title={t("settings.offlineNotificationsTitle")}>
        <OfflineRow />
        <NotificationsRow />
      </SettingsCard>

      <SettingsCard title={t("settings.appsTitle")}>
        <InstallRow />
        <NativeAppRow />
      </SettingsCard>
    </div>
  );
}
