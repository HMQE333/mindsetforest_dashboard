/**
 * A read that fails because the login is no longer valid (expired or revoked
 * token) is not "no connection". It used to show "Can't reach the server"
 * until the cookies were cleared. Now: refresh the session once; if the
 * refresh is refused too, sign out locally so the login screen appears.
 */
export interface ErrLike { code?: string | null; message?: string | null; status?: number | null }

const AUTH_CODES = /^(PGRST30[0-3]|401|403|bad_jwt|session_not_found|refresh_token_not_found|refresh_token_already_used)$/i;
const AUTH_TEXT = /jwt|token.*(expired|invalid)|invalid.*token|not authenticated|unauthori[sz]ed|session.*(missing|not found)|refresh token/i;

export function isAuthError(e: ErrLike | null | undefined): boolean {
  if (!e) return false;
  if (e.status === 401) return true;
  if (e.code && AUTH_CODES.test(String(e.code))) return true;
  return AUTH_TEXT.test(String(e.message ?? ""));
}

let inFlight: Promise<boolean> | null = null;

/** true = a fresh session is in place, retry the read. false = signed out. */
export function recoverSession(): Promise<boolean> {
  if (!inFlight) {
    inFlight = (async () => {
      const { supabase } = await import("@/integrations/supabase/client");
      const { data, error } = await supabase.auth.refreshSession();
      if (!error && data.session) return true;
      console.warn("[auth] session refresh refused, signing out", error);
      await supabase.auth.signOut({ scope: "local" });
      return false;
    })().finally(() => { setTimeout(() => { inFlight = null; }, 5000); });
  }
  return inFlight;
}
