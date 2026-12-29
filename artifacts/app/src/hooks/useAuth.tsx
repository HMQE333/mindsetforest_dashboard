import { useState, useEffect, createContext, useContext } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { User, Session } from "@supabase/supabase-js";

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  loading: true,
  signOut: async () => {},
});

/** Grove keeps its accounts in this Supabase project too, marked at sign-up. They do not open MindsetForest. */
export const isGroveAccount = (u: User | null | undefined): boolean => u?.user_metadata?.app === "grove";

// Supabase hands over a new user object on every auth event (a token refresh each hour, a
// return to the tab). Keeping the old one while it is the same account stops every hook
// that depends on `user` from loading its data again and the screen from flickering.
export function sameUser(a: User | null, b: User | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.id === b.id && a.updated_at === b.updated_at && a.email === b.email;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        // Not awaited here: a call to auth inside this callback would wait for itself.
        if (isGroveAccount(session?.user)) { setTimeout(() => void supabase.auth.signOut({ scope: "local" }), 0); session = null; }
        setSession(session);
        setUser((prev) => { const next = session?.user ?? null; return sameUser(prev, next) ? prev : next; });
        setLoading(false);
      }
    );

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (isGroveAccount(session?.user)) session = null;
      setSession(session);
      setUser((prev) => { const next = session?.user ?? null; return sameUser(prev, next) ? prev : next; });
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
