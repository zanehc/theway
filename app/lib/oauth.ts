// Social login (Google, Kakao, Apple) for both the website and the app shell.
//
// Website: Supabase redirects the page to the provider and back to /auth/callback.
// App: Google refuses logins inside an embedded WebView, so the provider page opens in the
// system browser (Custom Tabs / SFSafariViewController). Supabase then redirects to
// com.theway.cafe://auth/callback?code=..., the OS hands that URL back to the app, and
// NativeBridge (app/components/NativeBridge.tsx) loads /auth/callback with the code.
// The PKCE code verifier stays in the WebView's localStorage the whole time, which is why
// signInWithOAuth must run here, in the WebView, and only the provider page goes outside.
import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { APP_URL_SCHEME, hasPlugin, isNativeApp, nativePlatform } from "./native";

export type OAuthProvider = "google" | "kakao";

/** Must be listed under Authentication > URL Configuration > Redirect URLs in Supabase. */
export const NATIVE_AUTH_CALLBACK = `${APP_URL_SCHEME}://auth/callback`;

const SCOPES: Partial<Record<OAuthProvider, string>> = {
  kakao: "profile_nickname profile_image account_email",
};

/**
 * Starts a Google or Kakao login. Returns an error message, or null when the login page
 * was opened. In the app, onCancel runs when the user closes the login page without finishing.
 */
export async function startOAuthLogin(
  provider: OAuthProvider,
  options: { onCancel?: () => void } = {}
): Promise<string | null> {
  const native = isNativeApp() && hasPlugin("Browser");

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: native ? NATIVE_AUTH_CALLBACK : `${window.location.origin}/auth/callback`,
      scopes: SCOPES[provider],
      // In the app, open the provider page ourselves instead of navigating the WebView.
      skipBrowserRedirect: native,
    },
  });
  if (error) return error.message;
  if (!native) return null;
  if (!data?.url) return "로그인 주소를 받지 못했습니다.";

  const { Browser } = await import("@capacitor/browser");
  const finished = await Browser.addListener("browserFinished", () => {
    finished.remove();
    options.onCancel?.();
  });
  await Browser.open({ url: data.url, presentationStyle: "popover" });
  return null;
}

/** Where to go after a successful sign-in: profile setup for brand-new accounts. */
export function pathAfterSignIn(user: Pick<User, "created_at">): string {
  const isNew = Date.now() - new Date(user.created_at).getTime() < 120_000;
  return isNew ? "/auth/profile-setup" : "/?success=" + encodeURIComponent("로그인되었습니다.");
}

/** Sign in with Apple is offered in the iOS app (App Store guideline 4.8). */
export function canSignInWithApple(): boolean {
  return nativePlatform() === "ios" && hasPlugin("SocialLogin");
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Native Sign in with Apple, then exchanges Apple's ID token for a Supabase session.
 * Resolves with the path to open next, an error message, or `cancelled` when the user backed out.
 */
export async function signInWithApple(): Promise<{ error: string } | { path: string } | { cancelled: true }> {
  const { SocialLogin } = await import("@capgo/capacitor-social-login");
  await SocialLogin.initialize({ apple: { clientId: APP_URL_SCHEME } });

  // Apple gets the hash; Supabase gets the raw value and checks that it hashes to the claim.
  const rawNonce = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");

  let idToken: string | null = null;
  try {
    const { result } = await SocialLogin.login({
      provider: "apple",
      options: { scopes: ["name", "email"], nonce: await sha256Hex(rawNonce) },
    });
    idToken = result.idToken;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // ASAuthorizationError.canceled (1001)
    if (/cancel|1001/i.test(message)) return { cancelled: true };
    return { error: message };
  }
  if (!idToken) return { error: "Apple 인증 정보를 받지 못했습니다." };

  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: "apple",
    token: idToken,
    nonce: rawNonce,
  });
  if (error || !data.user) return { error: error?.message || "Apple 로그인 처리에 실패했습니다." };
  return { path: pathAfterSignIn(data.user) };
}
