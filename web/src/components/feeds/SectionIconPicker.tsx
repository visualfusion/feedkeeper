import { useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useModalDialog } from "../../utils/useModalDialog.ts";
import {
  PRIMARY_SECTION_ICONS,
  SECTION_ICON_CATEGORIES,
  SectionIcon,
  matchesSectionIcon,
} from "../SectionIcon.tsx";
import { CloseIcon, SearchIcon } from "./icons.tsx";

interface SectionIconPickerProps {
  value: string | null;
  onChange: (symbol: string | null) => void;
  disabled?: boolean;
}

export function SectionIconPicker({ value, onChange, disabled = false }: SectionIconPickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const titleId = useId();
  const dialogRef = useModalDialog({ isOpen: open, onClose: () => setOpen(false) });

  const filteredCategories = useMemo(() => {
    if (!query.trim()) return SECTION_ICON_CATEGORIES;
    return SECTION_ICON_CATEGORIES.map((category) => ({
      ...category,
      icons: category.icons.filter((icon) => matchesSectionIcon(icon, query)),
    })).filter((category) => category.icons.length > 0);
  }, [query]);

  function select(symbol: string | null) {
    onChange(symbol);
    setOpen(false);
    setQuery("");
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setQuery("");
          setOpen(true);
        }}
        aria-label={t("feeds.chooseIcon")}
        title={t("feeds.chooseIcon")}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--c-border)] bg-[var(--c-surface)] text-[var(--c-text)] transition-colors hover:bg-[var(--c-surface-hover)] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
      >
        <SectionIcon symbol={value} className="h-4 w-4" />
      </button>

      {open &&
        createPortal(
          <dialog
            ref={dialogRef}
            tabIndex={-1}
            aria-labelledby={titleId}
            {...({ closedby: "any" } as Record<string, string>)}
            className="fk-dialog fk-dialog-centered card w-[calc(100vw-2rem)] max-w-lg max-h-[82vh] flex flex-col overflow-hidden p-0 shadow-2xl animate-fade-in"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--c-border)] px-4 py-3.5 sm:px-5">
              <h3 id={titleId} className="text-base font-semibold text-[var(--c-text)]">
                {t("feeds.chooseIcon")}
              </h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t("common.close")}
                title={t("common.close")}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--c-border)] text-[var(--c-text-muted)] transition-colors hover:bg-[var(--c-surface-hover)] hover:text-[var(--c-text)] cursor-pointer"
              >
                <CloseIcon />
              </button>
            </div>

            <div className="border-b border-[var(--c-border)] px-4 py-3 sm:px-5">
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--c-text-muted)] opacity-60">
                  <SearchIcon />
                </span>
                <input
                  type="search"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("feeds.searchIcons")}
                  aria-label={t("feeds.searchIcons")}
                  className="input w-full pl-9"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
              <div className="flex flex-col gap-5">
                {!query.trim() && (
                  <section className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold tracking-[0.08em] uppercase text-[var(--c-text-muted)]">
                        {t("feeds.defaultIcon")}
                      </span>
                      {value && (
                        <button
                          type="button"
                          onClick={() => select(null)}
                          className="text-xs font-medium text-[var(--c-link)] hover:underline cursor-pointer"
                        >
                          {t("feeds.defaultIcon")}
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-10">
                      {PRIMARY_SECTION_ICONS.map((symbol) => {
                        const active = value === symbol;
                        return (
                          <button
                            key={`primary-${symbol}`}
                            type="button"
                            onClick={() => select(symbol)}
                            aria-label={symbol}
                            aria-pressed={active}
                            title={symbol}
                            className={`flex h-9 w-full items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                              active
                                ? "border-[var(--c-blue3)] bg-[var(--c-surface-hover)] text-[var(--c-text)]"
                                : "border-transparent bg-[var(--c-bg)] text-[var(--c-text-muted)] hover:border-[var(--c-border)] hover:bg-[var(--c-surface-hover)] hover:text-[var(--c-text)]"
                            }`}
                          >
                            <SectionIcon symbol={symbol} className="h-4 w-4" />
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {filteredCategories.length === 0 ? (
                  <p className="py-6 text-center text-sm text-[var(--c-text-muted)]">
                    {t("items.noResults")}
                  </p>
                ) : (
                  filteredCategories.map((category) => (
                    <section key={category.id} className="flex flex-col gap-2">
                      <h4 className="text-xs font-semibold tracking-[0.08em] uppercase text-[var(--c-text-muted)]">
                        {t(category.titleKey)}
                      </h4>
                      <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8">
                        {category.icons.map((symbol) => {
                          const active = value === symbol;
                          return (
                            <button
                              key={`${category.id}-${symbol}`}
                              type="button"
                              onClick={() => select(symbol)}
                              aria-label={symbol}
                              aria-pressed={active}
                              title={symbol}
                              className={`flex h-9 w-full items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                                active
                                  ? "border-[var(--c-blue3)] bg-[var(--c-surface-hover)] text-[var(--c-text)]"
                                  : "border-transparent bg-[var(--c-bg)] text-[var(--c-text-muted)] hover:border-[var(--c-border)] hover:bg-[var(--c-surface-hover)] hover:text-[var(--c-text)]"
                              }`}
                            >
                              <SectionIcon symbol={symbol} className="h-4 w-4" />
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  ))
                )}
              </div>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
