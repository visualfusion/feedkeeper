import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { api, type OAuthGrant, type Token } from "../../api/client.ts";
import { CustomSelect } from "../CustomSelect.tsx";
import { formatRelativeTime } from "../../utils/relativeTime.ts";
import { SettingsCard, SettingBlock } from "./ui.tsx";

function CopyButton({ value }: { value: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
      className="btn-secondary shrink-0"
    >
      {copied ? t("settings.copied") : t("settings.copyToken")}
    </button>
  );
}

export function McpSettings() {
  const { t, i18n } = useTranslation();
  const [tokens, setTokens] = useState<Token[]>([]);
  const [grants, setGrants] = useState<OAuthGrant[]>([]);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<Token["scope"]>("read");
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);
  const mcpUrl = `${window.location.origin}/mcp`;
  const dateFormatter = new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: "medium" });
  const scopeOptions = [
    {
      value: "read",
      label: t("settings.tokenReadOnly"),
      icon: <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--c-text-muted)]/60" aria-hidden="true" />,
    },
    {
      value: "write",
      label: t("settings.tokenReadWrite"),
      icon: <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--c-danger)]" aria-hidden="true" />,
    },
  ];

  async function load() {
    const [nextTokens, nextGrants] = await Promise.all([api.listTokens(), api.listOAuthGrants()]);
    setTokens(nextTokens);
    setGrants(nextGrants);
  }

  useEffect(() => {
    void load();
  }, []);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    const { token } = await api.createToken(name, scope);
    setFreshToken(token);
    setName("");
    await load();
  }

  async function onChangeTokenScope(token: Token, nextScope: Token["scope"]) {
    if (nextScope === token.scope) return;
    setUpdatingKey(`token:${token.id}`);
    try {
      const updated = await api.updateTokenScope(token.id, nextScope);
      setTokens((prev) => prev.map((entry) => (entry.id === updated.id ? updated : entry)));
    } finally {
      setUpdatingKey(null);
    }
  }

  async function onChangeGrantScope(grant: OAuthGrant, nextScope: Token["scope"]) {
    if (nextScope === grant.scope) return;
    setUpdatingKey(`grant:${grant.id}`);
    try {
      const updated = await api.updateOAuthGrantScope(grant.id, nextScope);
      setGrants((prev) => prev.map((entry) => (entry.id === updated.id ? updated : entry)));
    } finally {
      setUpdatingKey(null);
    }
  }

  async function onDelete(token: Token) {
    if (!confirm(t("settings.revokeTokenConfirm", { name: token.name }))) return;
    await api.deleteToken(token.id);
    await load();
  }

  async function onDisconnect(grant: OAuthGrant) {
    if (!confirm(t("settings.disconnectAppConfirm", { name: grant.client_name }))) return;
    await api.deleteOAuthGrant(grant.id);
    await load();
  }

  return (
    <div className="flex flex-col gap-4">
      <SettingsCard title={t("settings.mcpTitle")} description={t("settings.mcpHint")}>
        <SettingBlock>
          <div className="flex items-center gap-2 rounded-xl border border-[var(--c-border)] bg-[var(--c-bg)] py-1.5 pl-3 pr-1.5">
            <code className="min-w-0 flex-1 truncate text-sm">{mcpUrl}</code>
            <CopyButton value={mcpUrl} />
          </div>
          <div className="mt-5 rounded-xl border border-[var(--c-green3)] p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold">{t("settings.mcpOauthTitle")}</h3>
              <span className="rounded-full bg-[var(--c-mobile-nav-active)] px-2 py-0.5 text-xs font-medium">
                {t("settings.mcpOauthBadge")}
              </span>
            </div>
            <p className="mt-1 text-sm text-[var(--c-text-muted)]">{t("settings.mcpOauthIntro")}</p>
            <ol className="mt-3 flex list-decimal flex-col gap-1 pl-5 text-sm text-[var(--c-text-muted)]">
              <li>{t("settings.mcpOauthStep1")}</li>
              <li>{t("settings.mcpOauthStep2")}</li>
              <li>{t("settings.mcpOauthStep3")}</li>
            </ol>
            <p className="mt-3 text-sm text-[var(--c-text-muted)]">{t("settings.mcpOauthDone")}</p>
          </div>
          <div className="mt-4 rounded-xl border border-[var(--c-border)] p-4">
            <h3 className="font-semibold">{t("settings.mcpTokenTitle")}</h3>
            <p className="mt-1 text-sm text-[var(--c-text-muted)]">{t("settings.mcpTokenIntro")}</p>
            <ol className="mt-3 flex list-decimal flex-col gap-1 pl-5 text-sm text-[var(--c-text-muted)]">
              <li>{t("settings.mcpStepToken")}</li>
              <li>{t("settings.mcpStepUrl")}</li>
              <li>{t("settings.mcpStepHeader")}</li>
            </ol>
          <div className="mt-5 border-t border-[var(--c-border)] pt-4">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--c-text-muted)]">
                {t("settings.mcpClaudeTitle")}
              </span>
              <button
                type="button"
                onClick={async () => {
                  const snippet = JSON.stringify({
                    mcpServers: {
                      feedkeeper: {
                        url: mcpUrl,
                        headers: {
                          Authorization: `Bearer ${freshToken ?? "<YOUR_TOKEN>"}`
                        }
                      }
                    }
                  }, null, 2);
                  await navigator.clipboard.writeText(snippet);
                  alert(t("settings.mcpConfigCopied"));
                }}
                className="btn-secondary shrink-0"
              >
                {t("settings.mcpCopyConfig")}
              </button>
            </div>
            <pre className="mt-2 overflow-x-auto rounded-lg bg-[var(--c-bg)] p-3 text-xs text-[var(--c-text-muted)]">
{`{
  "mcpServers": {
    "feedkeeper": {
      "url": "${mcpUrl}",
      "headers": {
        "Authorization": "Bearer ${freshToken ? freshToken : "<YOUR_TOKEN>"}"
      }
    }
  }
}`}
            </pre>
          </div>
          </div>
        </SettingBlock>
      </SettingsCard>

      <SettingsCard title={t("settings.connectedAppsTitle")} description={t("settings.connectedAppsHint")}>
        {grants.length === 0 ? (
          <SettingBlock><p className="text-sm text-[var(--c-text-muted)]">{t("settings.noConnectedApps")}</p></SettingBlock>
        ) : (
          grants.map((grant) => (
            <div key={grant.id} className="flex flex-col gap-2.5 py-3.5 sm:flex-row sm:items-center sm:gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-medium">{grant.client_name}</span>
                </div>
                <p className="mt-0.5 truncate text-xs text-[var(--c-text-muted)]">
                  {t("settings.tokenCreatedOn", { date: dateFormatter.format(new Date(grant.created_at)) })}
                  {" · "}
                  {grant.last_used_at ? t("settings.tokenLastUsed", { time: formatRelativeTime(new Date(grant.last_used_at), i18n.resolvedLanguage) }) : t("settings.tokenNeverUsed")}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <CustomSelect
                  size="sm"
                  value={grant.scope}
                  onChange={(value) => void onChangeGrantScope(grant, value as Token["scope"])}
                  options={scopeOptions}
                  disabled={updatingKey === `grant:${grant.id}`}
                  ariaLabel={t("settings.tokenScopeLabel", { name: grant.client_name })}
                  className="flex-1 sm:w-48 sm:flex-none"
                />
                <button type="button" onClick={() => onDisconnect(grant)} className="btn-secondary shrink-0 hover:text-[var(--c-danger)]">
                  {t("settings.disconnectApp")}
                </button>
              </div>
            </div>
          ))
        )}
      </SettingsCard>

      <SettingsCard title={t("settings.tokensTitle")} description={t("settings.tokensHint")}>
        {freshToken && (
          <SettingBlock>
            <div className="rounded-xl border border-[var(--c-green3)] p-3">
              <p className="text-sm font-medium">{t("settings.tokenCreated")}</p>
              <div className="mt-2 flex items-center gap-2">
                <code className="min-w-0 flex-1 break-all text-xs">{freshToken}</code>
                <CopyButton value={freshToken} />
              </div>
              <p className="mt-2 text-xs text-[var(--c-text-muted)]">{t("settings.tokenCreatedHint")}</p>
            </div>
          </SettingBlock>
        )}

        <SettingBlock>
          <form onSubmit={onCreate} className="flex flex-col gap-3 sm:flex-row">
            <input type="text" required placeholder={t("settings.tokenNamePlaceholder")} aria-label={t("settings.tokenNamePlaceholder")} className="input sm:flex-1" value={name} onChange={(e) => setName(e.target.value)} />
            <CustomSelect
              value={scope}
              onChange={(value) => setScope(value as Token["scope"])}
              options={scopeOptions}
              className="sm:w-48"
            />
            <button type="submit" className="btn-primary shrink-0">{t("settings.createToken")}</button>
          </form>
        </SettingBlock>

        {tokens.length === 0 ? (
          <SettingBlock><p className="text-sm text-[var(--c-text-muted)]">{t("settings.noTokens")}</p></SettingBlock>
        ) : (
          tokens.map((token) => (
            <div key={token.id} className="flex flex-col gap-2.5 py-3.5 sm:flex-row sm:items-center sm:gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-medium">{token.name}</span>
                </div>
                <p className="mt-0.5 truncate text-xs text-[var(--c-text-muted)]">
                  <code>{token.token_prefix}…</code>
                  {" · "}
                  {t("settings.tokenCreatedOn", { date: dateFormatter.format(new Date(token.created_at)) })}
                  {" · "}
                  {token.last_used_at ? t("settings.tokenLastUsed", { time: formatRelativeTime(new Date(token.last_used_at), i18n.resolvedLanguage) }) : t("settings.tokenNeverUsed")}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <CustomSelect
                  size="sm"
                  value={token.scope}
                  onChange={(value) => void onChangeTokenScope(token, value as Token["scope"])}
                  options={scopeOptions}
                  disabled={updatingKey === `token:${token.id}`}
                  ariaLabel={t("settings.tokenScopeLabel", { name: token.name })}
                  className="flex-1 sm:w-48 sm:flex-none"
                />
                <button type="button" onClick={() => onDelete(token)} className="btn-secondary shrink-0 hover:text-[var(--c-danger)]">
                  {t("settings.deleteToken")}
                </button>
              </div>
            </div>
          ))
        )}
      </SettingsCard>
    </div>
  );
}
