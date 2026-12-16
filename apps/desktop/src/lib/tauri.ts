import { invoke } from "@tauri-apps/api/core";

export interface StoredSession {
  access_token: string;
  supabase_access_token: string;
  expires_at: number;
  user_id: string;
}

export interface DesktopSettings {
  theme: "dark" | "light" | "system";
  native_notifications: boolean;
  launch_at_login: boolean;
  active_workspace_id: string | null;
  compact_mode: boolean;
}

export interface PreparedOAuthSession {
  session_id: string;
  redirect_uri: string;
  pkce: {
    code_verifier: string;
    code_challenge: string;
    code_challenge_method: "S256";
  };
}

export interface OAuthCallbackResult {
  code: string;
  state: string;
}

export interface DesktopAppInfo {
  name: string;
  version: string;
  os: string;
  arch: string;
}

const SESSION_FALLBACK_KEY = "gth_session_fallback";
const SETTINGS_FALLBACK_KEY = "gth_settings_fallback";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function prepareGitHubOAuth(): Promise<PreparedOAuthSession> {
  if (isTauriRuntime()) {
    return invoke<PreparedOAuthSession>("prepare_github_oauth");
  }
  // Browser dev fallback using Web Crypto PKCE
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const verifier = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return {
    session_id: `web-${challenge.slice(0, 12)}`,
    redirect_uri: `${window.location.origin}/oauth/callback`,
    pkce: {
      code_verifier: verifier,
      code_challenge: challenge,
      code_challenge_method: "S256",
    },
  };
}

export async function awaitGitHubOAuthCallback(
  sessionId: string,
  timeoutSecs = 180
): Promise<OAuthCallbackResult> {
  if (!isTauriRuntime()) {
    throw new Error("Loopback callback listener requires the Tauri desktop runtime");
  }
  return invoke<OAuthCallbackResult>("await_github_oauth_callback", {
    sessionId,
    timeoutSecs,
  });
}

export async function saveSecureSession(session: StoredSession): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("save_session", { session });
    return;
  }
  sessionStorage.setItem(SESSION_FALLBACK_KEY, JSON.stringify(session));
}

export async function loadSecureSession(): Promise<StoredSession | null> {
  if (isTauriRuntime()) {
    return invoke<StoredSession | null>("load_session");
  }
  const raw = sessionStorage.getItem(SESSION_FALLBACK_KEY);
  return raw ? (JSON.parse(raw) as StoredSession) : null;
}

export async function clearSecureSession(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("clear_session");
    return;
  }
  sessionStorage.removeItem(SESSION_FALLBACK_KEY);
}

export async function loadDesktopSettings(): Promise<DesktopSettings> {
  if (isTauriRuntime()) {
    return invoke<DesktopSettings>("get_settings");
  }
  const raw = localStorage.getItem(SETTINGS_FALLBACK_KEY);
  if (raw) return JSON.parse(raw) as DesktopSettings;
  return {
    theme: "dark",
    native_notifications: true,
    launch_at_login: false,
    active_workspace_id: null,
    compact_mode: false,
  };
}

export async function saveDesktopSettings(settings: DesktopSettings): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("save_settings", { settings });
    return;
  }
  localStorage.setItem(SETTINGS_FALLBACK_KEY, JSON.stringify(settings));
}

export async function sendNativeNotification(title: string, body: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("send_native_notification", { title, body }).catch(() => undefined);
    return;
  }
  if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    new Notification(title, { body });
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("open_external_url", { url });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export async function getDesktopAppInfo(): Promise<DesktopAppInfo> {
  if (isTauriRuntime()) {
    return invoke<DesktopAppInfo>("get_app_info");
  }
  return {
    name: "GitHub Team Hub",
    version: "1.0.0",
    os: "web-preview",
    arch: "browser",
  };
}
