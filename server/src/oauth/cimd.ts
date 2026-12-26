import { z } from "zod";
import { fetch as undiciFetch } from "undici";
import { assertPublicHttpUrl, createPublicDispatcher } from "../feeds/ssrfGuard.js";
import { upsertCimdClient, type OAuthClient } from "./store.js";

const CIMD_MAX_URL_LENGTH = 2000;
const CIMD_MAX_BODY_BYTES = 32 * 1024;
const CIMD_TIMEOUT_MS = 5000;
const CIMD_CACHE_TTL_MS = 5 * 60 * 1000;
const CIMD_CACHE_MAX_ENTRIES = 500;

const cimdDocumentSchema = z.object({
  client_id: z.string(),
  client_name: z.string().trim().min(1).max(100).optional(),
  redirect_uris: z.array(z.string().max(2000)).min(1).max(10),
  token_endpoint_auth_method: z.literal("none").optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
});

interface CacheEntry {
  client: OAuthClient;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();
interface CimdReadableBody {
  getReader(): {
    read(): Promise<{ done: boolean; value?: Uint8Array }>;
    cancel(): Promise<unknown>;
    releaseLock(): void;
  };
}
type CimdResponse = {
  ok: boolean;
  status: number;
  body?: CimdReadableBody | null;
  text: () => Promise<string>;
};
type CimdFetcher = (url: string) => Promise<CimdResponse>;
let customFetcher: CimdFetcher | null = null;

export function setCimdFetcher(fetcher: CimdFetcher | null): void {
  customFetcher = fetcher;
}

export function clearCimdCache(): void {
  cache.clear();
}

/**
 * Validates that a client_id looks like an OAuth Client ID Metadata Document (CIMD) URL:
 * HTTPS, non-root pathname, no dot segments, no credentials, no fragment.
 */
export function isCimdClientId(value: string): boolean {
  if (!value || value.length > CIMD_MAX_URL_LENGTH) return false;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (!parsed.hostname) return false;
  if (parsed.username || parsed.password || parsed.hash) return false;
  if (!parsed.pathname || parsed.pathname === "/") return false;

  // Check raw pathname before normalization for dot segments (., ..).
  const schemeEnd = value.indexOf("://");
  const afterHost = schemeEnd >= 0 ? value.slice(schemeEnd + 3) : value;
  const pathStart = afterHost.indexOf("/");
  if (pathStart === -1) return false;
  const rawPath = afterHost.slice(pathStart).split(/[?#]/, 1)[0] ?? "";
  const segments = rawPath.split("/");
  if (segments.some((seg) => seg === "." || seg === "..")) return false;
  return true;
}

async function readBodyCapped(response: Pick<CimdResponse, "body" | "text">): Promise<string | null> {
  if (response.body) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > CIMD_MAX_BODY_BYTES) {
          await reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    return Buffer.concat(chunks, total).toString("utf8");
  }
  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > CIMD_MAX_BODY_BYTES) return null;
  return text;
}

async function fetchCimdDocument(clientId: string): Promise<string | null> {
  if (customFetcher) {
    const res = await customFetcher(clientId);
    if (!res.ok || res.status !== 200) return null;
    return readBodyCapped(res);
  }

  await assertPublicHttpUrl(clientId);
  const dispatcher = createPublicDispatcher();
  try {
    const res = await undiciFetch(clientId, {
      method: "GET",
      headers: { accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(CIMD_TIMEOUT_MS),
      dispatcher,
    });
    if (!res.ok || res.status !== 200) return null;
    const contentLength = res.headers.get("content-length");
    if (contentLength && Number(contentLength) > CIMD_MAX_BODY_BYTES) return null;
    return await readBodyCapped(res);
  } finally {
    dispatcher.close().catch(() => {});
  }
}

export async function resolveCimdClient(
  clientId: string,
  validRedirectUri: (uri: string) => boolean,
): Promise<OAuthClient | null> {
  if (!isCimdClientId(clientId)) return null;

  const now = Date.now();
  const cached = cache.get(clientId);
  if (cached && cached.expiresAt > now) {
    return cached.client;
  }
  if (cached) cache.delete(clientId);

  let rawBody: string | null;
  try {
    rawBody = await fetchCimdDocument(clientId);
  } catch {
    return null;
  }
  if (!rawBody) return null;

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return null;
  }

  const parsed = cimdDocumentSchema.safeParse(json);
  if (!parsed.success) return null;
  const doc = parsed.data;
  if (doc.client_id !== clientId) return null;
  if (!doc.redirect_uris.every(validRedirectUri)) return null;
  if (doc.grant_types && !doc.grant_types.includes("authorization_code")) return null;
  if (doc.response_types && !doc.response_types.includes("code")) return null;

  const fallbackName = new URL(clientId).hostname;
  const clientName = doc.client_name ?? fallbackName;
  const uniqueRedirects = [...new Set(doc.redirect_uris)];

  const client: OAuthClient = {
    client_id: clientId,
    client_name: clientName,
    redirect_uris: uniqueRedirects,
    created_at: new Date(now).toISOString(),
  };

  if (cache.size >= CIMD_CACHE_MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(clientId, { client, expiresAt: now + CIMD_CACHE_TTL_MS });
  return client;
}

/** Persists a validated CIMD client once the user explicitly grants authorization. */
export function persistCimdClient(client: OAuthClient): OAuthClient | null {
  return upsertCimdClient(client.client_id, client.client_name, client.redirect_uris);
}
