import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, ensureCsrfToken, setAuthTokens } from '../lib/api';
import { AuthHospital, AuthUser } from '../types/auth';

interface LoginResponse {
  accessToken: string;
  csrfToken: string;
  user: AuthUser;
  hospital: AuthHospital | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  hospital: AuthHospital | null;
  isLoading: boolean;
  demoMode: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  demoLogin: (email: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

let initialBootstrapPromise: Promise<{
  demoMode?: boolean;
  session: LoginResponse | null;
}> | null = null;

function hasSessionCookie(): boolean {
  return /(?:^|; )hims_session=1(?:;|$)/.test(document.cookie);
}

function runInitialBootstrap() {
  if (!initialBootstrapPromise) {
    initialBootstrapPromise = (async () => {
      let demoMode: boolean | undefined;
      try {
        const meta = await apiRequest<{ demoMode?: boolean }>('/meta', { skipAuthRefresh: true });
        if (typeof meta.demoMode === 'boolean') {
          demoMode = meta.demoMode;
        }
      } catch {
      }

      let session: LoginResponse | null = null;
      if (hasSessionCookie()) {
        try {
          const csrf = await ensureCsrfToken();
          session = await apiRequest<LoginResponse>('/auth/refresh', {
            method: 'POST',
            headers: { 'X-CSRF-Token': csrf },
            skipAuthRefresh: true
          });
          setAuthTokens(session.accessToken, session.csrfToken);
        } catch {
          setAuthTokens(null);
          session = null;
        }
      }
      return { demoMode, session };
    })();
  }
  return initialBootstrapPromise;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [hospital, setHospital] = useState<AuthHospital | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [demoMode, setDemoMode] = useState(import.meta.env.VITE_DEMO_MODE === 'true');

  useEffect(() => {
    let active = true;
    runInitialBootstrap()
      .then(({ demoMode: serverDemo, session }) => {
        if (!active) return;
        if (typeof serverDemo === 'boolean') {
          setDemoMode(serverDemo);
        }
        if (session) {
          setUser(session.user);
          setHospital(session.hospital);
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiRequest<LoginResponse>('/auth/login', {
      method: 'POST',
      body: { email, password },
      skipAuthRefresh: true
    });
    setAuthTokens(res.accessToken, res.csrfToken);
    setUser(res.user);
    setHospital(res.hospital);
    return res.user;
  }, []);

  const demoLogin = useCallback(async (email: string) => {
    const res = await apiRequest<LoginResponse>('/auth/demo-login', {
      method: 'POST',
      body: { email },
      skipAuthRefresh: true
    });
    setAuthTokens(res.accessToken, res.csrfToken);
    setUser(res.user);
    setHospital(res.hospital);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      const csrf = await ensureCsrfToken();
      await apiRequest('/auth/logout', {
        method: 'POST',
        headers: { 'X-CSRF-Token': csrf },
        skipAuthRefresh: true
      });
    } catch {
    } finally {
      setAuthTokens(null, null);
      setUser(null);
      setHospital(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, hospital, isLoading, demoMode, login, demoLogin, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
