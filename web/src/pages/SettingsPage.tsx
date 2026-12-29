import { Fragment, useSyncExternalStore, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../auth/AuthContext.tsx";
import { AccountSettings } from "../components/settings/AccountSettings.tsx";
import { GeneralSettings } from "../components/settings/GeneralSettings.tsx";
import { FilterSettings } from "../components/settings/FilterSettings.tsx";
import { McpSettings } from "../components/settings/McpSettings.tsx";
import { DevicesSettings } from "../components/settings/DevicesSettings.tsx";
import { DatabaseSettings, UsersSettings } from "../components/settings/AdminSettings.tsx";
import { SectionHeader } from "../components/settings/ui.tsx";
import { ExtensionMount } from "../components/settings/ExtensionMount.tsx";
import { FooterLinks } from "../components/FooterLinks.tsx";
import { groupSettingsSections, resolveSettingsExtensions } from "../extensions/host.ts";
import { useExtensions } from "../extensions/useExtensions.ts";

const icon = (path: ReactNode, filled = false) => (
  <svg
    className="h-[18px] w-[18px] shrink-0"
    viewBox="0 0 24 24"
    fill={filled ? "currentColor" : "none"}
    stroke={filled ? "none" : "currentColor"}
    strokeWidth={filled ? undefined : "1.75"}
    strokeLinecap={filled ? undefined : "round"}
    strokeLinejoin={filled ? undefined : "round"}
    aria-hidden="true"
  >
    {path}
  </svg>
);

interface Section {
  id: string;
  label: string;
  description: string;
  icon: ReactNode;
  admin?: boolean;
  /** Set for sections added by a hosting product: the heading they are listed under. */
  group?: string;
  render: () => ReactNode;
}

// Shown when a section from the host brings no icon of its own.
const DEFAULT_EXTENSION_ICON = ["M4 6h16M4 12h16M4 18h10"];

// The side navigation needs room next to the content; below this width the sections are a list of pages.
const WIDE_QUERY = "(min-width: 768px)";

function useIsWide(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(WIDE_QUERY);
      query.addEventListener("change", notify);
      return () => query.removeEventListener("change", notify);
    },
    () => window.matchMedia(WIDE_QUERY).matches,
    () => true,
  );
}

export function SettingsPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const isWide = useIsWide();
  const extensions = useExtensions();

  const builtIn: Section[] = [
    { id: "account", label: t("settings.sectionAccount"), description: t("settings.sectionAccountHint"), icon: icon(<><circle cx="12" cy="8" r="5" /><path d="M20 21a8 8 0 0 0-16 0" /></>), render: () => <AccountSettings /> },
    { id: "general", label: t("settings.sectionGeneral"), description: t("settings.sectionGeneralHint"), icon: icon(<><path d="M12 7v14" /><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" /></>), render: () => <GeneralSettings /> },
    { id: "filters", label: t("settings.sectionFilters"), description: t("settings.sectionFiltersHint"), icon: icon(<><path d="M3 6h18" /><path d="M7 12h10" /><path d="M10 18h4" /></>), render: () => <FilterSettings /> },
    { id: "devices", label: t("settings.sectionDevices"), description: t("settings.sectionDevicesHint"), icon: icon(<><path d="M18 8V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h8" /><path d="M10 19v-3.96 3.15" /><path d="M7 19h5" /><rect width="6" height="10" x="16" y="12" rx="2" /></>), render: () => <DevicesSettings /> },
    { id: "mcp", label: t("settings.sectionMcp"), description: t("settings.sectionMcpHint"), icon: icon(<><path d="m19 5 3-3" /><path d="m2 22 3-3" /><path d="M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z" /><path d="M7.5 13.5 10 11" /><path d="M10.5 16.5 13 14" /><path d="m12 6 6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0Z" /></>), render: () => <McpSettings /> },
    { id: "users", label: t("settings.sectionUsers"), description: t("settings.sectionUsersHint"), icon: icon(<><path d="M18 21a8 8 0 0 0-16 0" /><circle cx="10" cy="8" r="5" /><path d="M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3" /></>), admin: true, render: () => <UsersSettings /> },
    { id: "database", label: t("settings.sectionDatabase"), description: t("settings.sectionDatabaseHint"), icon: icon(<><ellipse cx="12" cy="5" rx="9" ry="3" /><path d="M3 5V19A9 3 0 0 0 21 19V5" /><path d="M3 12A9 3 0 0 0 21 12" /></>), admin: true, render: () => <DatabaseSettings /> },
  ];
  const isAdmin = user?.role === "admin";
  const { hidden, sections: hostSections } = resolveSettingsExtensions(extensions, builtIn.map((section) => section.id), isAdmin);
  const extension: Section[] = hostSections.map((section) => ({
    id: section.id,
    label: section.label,
    description: section.description,
    group: section.group,
    icon: icon(<>{(section.icon ?? DEFAULT_EXTENSION_ICON).map((path) => <path key={path} d={path} />)}</>, Boolean(section.iconFill)),
    render: () => <ExtensionMount name={`settings-${section.id}`} mount={section.mount} />,
  }));
  const available = [...builtIn.filter((section) => !hidden.has(section.id) && (!section.admin || isAdmin)), ...extension];
  const requested = available.find((section) => section.id === searchParams.get("tab"));
  const active = requested ?? available[0];
  if (!active) return null;

  const select = (id: string) => {
    setSearchParams(id === available[0].id ? {} : { tab: id }, { replace: true });
    window.scrollTo({ top: 0 });
  };

  // On narrow screens a section is its own page: opening it adds a history entry, so the back button returns to the list.
  const open = (id: string) => {
    navigate({ search: `?tab=${encodeURIComponent(id)}` }, { state: { fromList: true } });
    window.scrollTo({ top: 0 });
  };
  const backToList = () => {
    if ((location.state as { fromList?: boolean } | null)?.fromList) navigate(-1);
    else navigate({ search: "" }, { replace: true });
    window.scrollTo({ top: 0 });
  };

  const navButton = (section: Section) => {
    const isActive = section.id === active.id;
    return (
      <button
        key={section.id}
        type="button"
        onClick={() => select(section.id)}
        aria-current={isActive ? "page" : undefined}
        className={`inline-flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--c-blue3)] ${isActive ? "bg-[var(--c-mobile-nav-active)] text-[var(--c-text)]" : "text-[var(--c-text-muted)] hover:bg-[var(--c-surface-hover)] hover:text-[var(--c-text)]"}`}
      >
        {section.icon}
        <span className="truncate">{section.label}</span>
      </button>
    );
  };

  const listRow = (section: Section) => (
    <li key={section.id}>
      <button
        type="button"
        onClick={() => open(section.id)}
        className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left cursor-pointer transition-colors hover:bg-[var(--c-surface-hover)] focus-visible:outline-2 focus-visible:outline-[var(--c-blue3)]"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--c-border)] bg-[var(--c-surface)] text-[var(--c-text)]">
          {section.icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-[var(--c-text)]">{section.label}</span>
          <span className="mt-0.5 block text-xs leading-snug text-[var(--c-text-muted)]">{section.description}</span>
        </span>
        <svg className="h-4 w-4 shrink-0 text-[var(--c-text-muted)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m9 6 6 6-6 6" />
        </svg>
      </button>
    </li>
  );

  const adminSections = available.filter((section) => section.admin && !section.group);
  const extensionGroups = groupSettingsSections(extension.filter((section) => Boolean(section.group)));
  const groupHeading = "mt-4 mb-1 px-2.5 text-xs font-semibold tracking-[0.08em] uppercase text-[var(--c-text-muted)]";

  const listGroups: Array<{ key: string; heading?: string; sections: Section[] }> = [
    { key: "main", sections: available.filter((section) => !section.admin && !section.group) },
    ...(adminSections.length > 0 ? [{ key: "admin", heading: t("settings.adminGroup"), sections: adminSections }] : []),
    ...extensionGroups.map(({ group, sections: members }) => ({ key: group, heading: group, sections: members })),
  ];

  if (!isWide) {
    if (!requested) {
      return (
        <div className="flex flex-col gap-6">
          <h1 className="text-2xl font-semibold">{t("settings.title")}</h1>
          <nav className="flex flex-col gap-6" aria-label={t("settings.title")}>
            {listGroups.map((group) => (
              <section key={group.key} aria-label={group.heading ?? t("settings.title")}>
                {group.heading && (
                  <h2 className="mb-2 px-1 text-xs font-semibold tracking-[0.08em] uppercase text-[var(--c-text-muted)]">{group.heading}</h2>
                )}
                <ul className="card divide-y divide-[var(--c-border)] overflow-hidden p-0">{group.sections.map(listRow)}</ul>
              </section>
            ))}
          </nav>
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-4">
        <button type="button" onClick={backToList} className="-ml-1 inline-flex w-fit items-center gap-1 rounded-lg px-1 py-1 text-sm font-medium text-[var(--c-text-muted)] cursor-pointer hover:text-[var(--c-text)] focus-visible:outline-2 focus-visible:outline-[var(--c-blue3)]">
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 6-6 6 6 6" />
          </svg>
          {t("settings.title")}
        </button>
        <div key={requested.id} className="min-w-0 animate-page-fade">
          <section className="card overflow-hidden">
            <SectionHeader title={requested.label} description={requested.description} icon={requested.icon} />
            <div className="bg-[var(--c-bg)]/60 p-4 sm:p-5">
              {requested.render()}
            </div>
          </section>
          <FooterLinks placement="page" />
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[15rem_minmax(0,1fr)] gap-x-6 gap-y-0">
      <nav className="card sticky top-20 flex flex-col gap-0.5 self-start p-3" aria-label={t("settings.title")}>
        <h1 className="mb-2 border-b border-[var(--c-border)] px-2.5 pb-2.5 text-sm font-semibold text-[var(--c-text)]">
          {t("settings.title")}
        </h1>
        {available.filter((section) => !section.admin && !section.group).map(navButton)}
        {adminSections.length > 0 && (
          <>
            <p className={groupHeading}>{t("settings.adminGroup")}</p>
            {adminSections.map(navButton)}
          </>
        )}
        {extensionGroups.map(({ group, sections: members }) => (
          <Fragment key={group}>
            <p className={groupHeading}>{group}</p>
            {members.map(navButton)}
          </Fragment>
        ))}
      </nav>

      <div key={active.id} className="min-w-0 flex flex-col animate-page-fade">
        <section className="card flex flex-1 flex-col overflow-hidden">
          <SectionHeader title={active.label} description={active.description} icon={active.icon} />
          <div className="flex-1 bg-[var(--c-bg)]/60 p-4 sm:p-5">
            {active.render()}
          </div>
        </section>
      </div>
      <div className="col-start-2">
        <FooterLinks placement="page" />
      </div>
    </div>
  );
}
