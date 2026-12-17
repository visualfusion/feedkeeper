import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

const APP_STORE_URL = "https://apps.apple.com/app/feedkeeper/id6819176523";

/** Localized Apple App Store badge linking to FeedKeeper's App Store listing. */
export function AppStoreBadge({ alt, heightClass = "h-10" }: { alt: string; heightClass?: string }) {
  const { i18n } = useTranslation();
  const badgeLang = i18n.resolvedLanguage === "de" ? "de" : i18n.resolvedLanguage === "ja" ? "ja" : "en";
  return (
    <a
      href={APP_STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex shrink-0 items-center rounded-md transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-[var(--c-blue3)]"
    >
      <img
        src={`/apple/download-${badgeLang}-black.svg`}
        alt={alt}
        width={badgeLang === "ja" ? 109 : 120}
        height={40}
        className={`block ${heightClass} w-auto`}
        loading="lazy"
        decoding="async"
      />
    </a>
  );
}

/** A titled group of settings; rows inside are separated by hairlines. */
export function SettingsCard({ title, description, children, footer }: { title?: string; description?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="card px-5">
      {(title || description) && (
        <header className="border-b border-[var(--c-border)] py-3">
          {title && <h3 className="text-sm font-semibold">{title}</h3>}
          {description && <p className="mt-0.5 text-xs text-[var(--c-text-muted)]">{description}</p>}
        </header>
      )}
      <div className="divide-y divide-[var(--c-border)]">{children}</div>
      {footer && <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--c-border)] py-3">{footer}</footer>}
    </section>
  );
}

/** Label and hint on the left, the control on the right (stacked on phones). */
export function SettingRow({ label, hint, htmlFor, children, stacked = false, inline = false }: { label: ReactNode; hint?: ReactNode; htmlFor?: string; children?: ReactNode; stacked?: boolean; inline?: boolean }) {
  // `inline` keeps small controls such as toggles beside the label on phones too.
  const layout = stacked ? "flex-col" : inline ? "flex-row items-center justify-between gap-4 sm:gap-6" : "flex-col sm:flex-row sm:items-center sm:justify-between sm:gap-6";
  return (
    <div className={`flex gap-3 py-3.5 ${layout}`}>
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="text-sm font-medium">{label}</label>
        {hint && <p className="mt-0.5 text-sm text-[var(--c-text-muted)]">{hint}</p>}
      </div>
      {children && <div className={stacked ? "" : "shrink-0"}>{children}</div>}
    </div>
  );
}

/** Plain content block inside a card, with the card's padding. */
export function SettingBlock({ children }: { children: ReactNode }) {
  return <div className="py-4">{children}</div>;
}

export function Toggle({ id, checked, onChange, label }: { id: string; checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <label className="relative inline-flex cursor-pointer items-center">
      <input
        id={id}
        type="checkbox"
        role="switch"
        aria-checked={checked}
        className="sr-only"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={label}
      />
      <span className="fk-toggle" aria-hidden="true" />
    </label>
  );
}

export type StatusMessage = { type: "success" | "error"; text: string } | null;

export function Status({ message }: { message: StatusMessage }) {
  if (!message) return null;
  return (
    <p role="status" className={`text-sm ${message.type === "error" ? "text-danger" : "text-[var(--c-green3)]"}`}>
      {message.text}
    </p>
  );
}

/** Section heading shown as the header bar of the active settings container. */
export function SectionHeader({ title, description, icon }: { title: string; description?: string; icon?: ReactNode }) {
  return (
    <header className="flex items-center gap-3.5 border-b border-[var(--c-border)] bg-[var(--c-surface)] px-5 py-4 sm:px-6">
      {icon && (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--c-border)] bg-[var(--c-bg)] text-[var(--c-text)]">
          {icon}
        </span>
      )}
      <div className="min-w-0">
        <h2 className="text-base font-semibold leading-snug">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-[var(--c-text-muted)]">{description}</p>}
      </div>
    </header>
  );
}
