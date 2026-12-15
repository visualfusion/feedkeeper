import { base64URLStringToBuffer, bufferToBase64URLString, type PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import { ApiError } from "./client.ts";
import { securityRequest } from "./security.ts";

interface LoginCallbacks {
  onAutofill: (available: boolean) => void;
  onSelect: () => void;
  onSuccess: () => Promise<void>;
  onError: (error: unknown) => void;
}

type PasskeyStatic = typeof PublicKeyCredential & {
  getClientCapabilities?: () => Promise<{ conditionalGet?: boolean }>;
  parseRequestOptionsFromJSON?: (options: PublicKeyCredentialRequestOptionsJSON) => PublicKeyCredentialRequestOptions;
  signalUnknownCredential?: (options: { rpId: string; credentialId: string }) => Promise<void>;
};

async function supportsConditionalPasskey(): Promise<boolean> {
  const pkc = window.PublicKeyCredential as PasskeyStatic | undefined;
  if (!pkc) return false;
  if (typeof pkc.getClientCapabilities === "function") {
    const caps = await pkc.getClientCapabilities().catch(() => null);
    if (caps && typeof caps.conditionalGet === "boolean") return caps.conditionalGet;
  }
  return await pkc.isConditionalMediationAvailable?.().catch(() => false) ?? false;
}

function decodeRequestOptions(publicKey: PublicKeyCredentialRequestOptionsJSON, conditional: boolean): PublicKeyCredentialRequestOptions {
  const pkc = window.PublicKeyCredential as PasskeyStatic | undefined;
  if (typeof pkc?.parseRequestOptionsFromJSON === "function") {
    const parsed = pkc.parseRequestOptionsFromJSON(publicKey);
    return conditional ? { ...parsed, allowCredentials: [] } : parsed;
  }
  return {
    ...publicKey,
    extensions: publicKey.extensions as AuthenticationExtensionsClientInputs | undefined,
    challenge: base64URLStringToBuffer(publicKey.challenge),
    allowCredentials: conditional ? [] : publicKey.allowCredentials?.map(key => ({
      type: "public-key",
      id: base64URLStringToBuffer(key.id),
      transports: key.transports as AuthenticatorTransport[] | undefined,
    })),
  };
}

function encodeAssertion(result: PublicKeyCredential) {
  const withJson = result as PublicKeyCredential & { toJSON?: () => { id: string } };
  if (typeof withJson.toJSON === "function") return withJson.toJSON();
  const response = result.response as AuthenticatorAssertionResponse;
  return {
    id: result.id,
    rawId: bufferToBase64URLString(result.rawId),
    type: result.type,
    clientExtensionResults: result.getClientExtensionResults(),
    response: {
      clientDataJSON: bufferToBase64URLString(response.clientDataJSON),
      authenticatorData: bufferToBase64URLString(response.authenticatorData),
      signature: bufferToBase64URLString(response.signature),
      userHandle: response.userHandle ? bufferToBase64URLString(response.userHandle) : null,
    },
  };
}

/** One pending ceremony per login form. Password submission and navigation cancel it. */
export function createPasskeyLogin(callbacks: LoginCallbacks) {
  let controller: AbortController | undefined;
  let renewal: ReturnType<typeof setTimeout> | undefined;
  function stop() {
    controller?.abort();
    controller = undefined;
    clearTimeout(renewal);
  }
  async function start(conditional = true) {
    if (controller && conditional) return;
    stop();
    const current = new AbortController();
    const { signal } = current;
    controller = current;
    let selected = false;
    try {
      if (conditional) {
        const available = await supportsConditionalPasskey();
        if (signal.aborted) return;
        callbacks.onAutofill(available);
        if (!available) return;
      }
      const options = await securityRequest<{ challengeId: string; publicKey: PublicKeyCredentialRequestOptionsJSON }>("/passkeys/options", {}, "POST", signal);
      if (signal.aborted) return;
      // Server challenges expire after five minutes, even while conditional UI is waiting.
      if (conditional) renewal = setTimeout(() => { stop(); void start(); }, 4 * 60_000);
      const result = await navigator.credentials.get({
        signal,
        ...(conditional ? { mediation: "conditional" as const } : {}),
        publicKey: decodeRequestOptions(options.publicKey, conditional),
      }) as PublicKeyCredential | null;
      if (signal.aborted || !result) return;
      clearTimeout(renewal);
      selected = true;
      callbacks.onSelect();
      const credential = encodeAssertion(result);
      try {
        await securityRequest("/passkeys/verify", { challengeId: options.challengeId, credential }, "POST", signal);
      } catch (verifyError) {
        if (verifyError instanceof ApiError && verifyError.status === 404 && options.publicKey.rpId) {
          const pkc = window.PublicKeyCredential as PasskeyStatic | undefined;
          await pkc?.signalUnknownCredential?.({ rpId: options.publicKey.rpId, credentialId: credential.id }).catch(() => {});
        }
        throw verifyError;
      }
      if (!signal.aborted) await callbacks.onSuccess();
    } catch (error) {
      if (!signal.aborted) {
        if (selected || !conditional) callbacks.onError(error);
        else if (!(error instanceof Error) || error.name !== "NotAllowedError") callbacks.onAutofill(false);
      }
    } finally {
      if (controller === current) { clearTimeout(renewal); controller = undefined; }
    }
  }
  return { start, stop };
}
