import React, { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import { ClerkProvider as RealClerkProvider, useClerk as useRealClerk, useUser as useRealUser, Show as RealShow, SignIn as RealSignIn, SignUp as RealSignUp } from '@clerk/react';
import { setDemoAuthHeadersProvider } from '@workspace/api-client-react';
import { ShieldCheck, ArrowRight, Lock } from 'lucide-react';

export const rawClerkKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
export const explicitAuthMode = import.meta.env.VITE_PEOPLEOS_AUTH_MODE as 'clerk' | 'demo' | undefined;
export const hasValidClerkKey = Boolean(
  explicitAuthMode !== 'demo' &&
  rawClerkKey &&
  rawClerkKey.startsWith('pk_') &&
  !rawClerkKey.includes('localhost')
);

// Synthetic Demo User Type (explicitly non-production sandbox identities)
export interface MockUser {
  id: string;
  fullName: string;
  firstName: string;
  lastName: string;
  primaryEmailAddress: { emailAddress: string };
  imageUrl: string;
  role: string;
  department: string;
}

export const DEMO_USERS: Record<string, MockUser> = {
  admin: {
    id: 'user_demo_admin_01',
    fullName: 'Demo Admin 07',
    firstName: 'Demo',
    lastName: 'Admin 07',
    primaryEmailAddress: { emailAddress: 'demo.admin.07@rekker-demo.invalid' },
    imageUrl: '',
    role: 'hr_admin',
    department: 'People & Culture (Sandbox)',
  },
  manager: {
    id: 'user_demo_manager_01',
    fullName: 'Demo Manager 01',
    firstName: 'Demo',
    lastName: 'Manager 01',
    primaryEmailAddress: { emailAddress: 'demo.manager.01@rekker-demo.invalid' },
    imageUrl: '',
    role: 'hr_manager',
    department: 'Formulation & Filling (Sandbox)',
  },
  employee: {
    id: 'user_demo_employee_01',
    fullName: 'Demo Employee 02',
    firstName: 'Demo',
    lastName: 'Employee 02',
    primaryEmailAddress: { emailAddress: 'demo.employee.02@rekker-demo.invalid' },
    imageUrl: '',
    role: 'employee',
    department: 'Formulation & Filling (Sandbox)',
  },
};

interface DemoAuthContextType {
  isSignedIn: boolean;
  isFirstPartySession: boolean;
  user: MockUser | null;
  signInAs: (roleKey: keyof typeof DEMO_USERS) => void;
  signInWithCredentials: (email: string, password: string) => Promise<void>;
  signOut: () => void;
}

const DemoAuthContext = createContext<DemoAuthContextType>({
  isSignedIn: true,
  isFirstPartySession: false,
  user: DEMO_USERS.admin,
  signInAs: () => {},
  signInWithCredentials: async () => {},
  signOut: () => {},
});

const DEMO_STORAGE_KEY = 'rekker_peopleos_auth_user';
const FIRST_PARTY_USER_KEY = 'rekker_peopleos_cookie_user';

export function DemoAuthProvider({ children }: { children: ReactNode }) {
  const [activeKey, setActiveKey] = useState<string>(() => {
    try {
      return localStorage.getItem(DEMO_STORAGE_KEY) || 'admin';
    } catch {
      return 'admin';
    }
  });

  const [cookieUser, setCookieUser] = useState<MockUser | null>(() => {
    try {
      const raw = localStorage.getItem(FIRST_PARTY_USER_KEY);
      return raw ? (JSON.parse(raw) as MockUser) : null;
    } catch {
      return null;
    }
  });

  const [isSignedIn, setIsSignedIn] = useState<boolean>(() => {
    return activeKey !== 'signed_out' || Boolean(cookieUser);
  });

  const currentUser = cookieUser
    ? cookieUser
    : activeKey !== 'signed_out'
      ? (DEMO_USERS[activeKey] || DEMO_USERS.admin)
      : null;

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/me', { credentials: 'include' })
      .then(async (res) => {
        if (!res.ok || cancelled) return;
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) return;
        const data = (await res.json()) as {
          authenticated?: boolean;
          user?: { id: string; email: string; fullName: string; role: string };
        };
        if (data.authenticated && data.user && !cancelled) {
          const parts = data.user.fullName.split(' ');
          const mapped: MockUser = {
            id: data.user.id,
            fullName: data.user.fullName,
            firstName: parts[0] || data.user.fullName,
            lastName: parts.slice(1).join(' '),
            primaryEmailAddress: { emailAddress: data.user.email },
            imageUrl: '',
            role: data.user.role,
            department: 'PeopleOS Verified Session',
          };
          setCookieUser(mapped);
          setIsSignedIn(true);
          try {
            localStorage.setItem(FIRST_PARTY_USER_KEY, JSON.stringify(mapped));
          } catch {}
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (cookieUser) {
      // Real HttpOnly session cookie carries authentication; do not inject spoofable demo headers
      setDemoAuthHeadersProvider(null);
      return;
    }
    if (hasValidClerkKey && import.meta.env.PROD && import.meta.env.VITE_PEOPLEOS_ALLOW_STATIC_DEMO !== 'true') {
      setDemoAuthHeadersProvider(null);
      return;
    }
    setDemoAuthHeadersProvider((): Record<string, string> => {
      if (!isSignedIn || !currentUser) {
        return { 'x-peopleos-auth': 'signed-out' };
      }
      return {
        'x-peopleos-user-id': currentUser.id,
        'x-peopleos-role': currentUser.role,
      };
    });
    return () => setDemoAuthHeadersProvider(null);
  }, [isSignedIn, currentUser, cookieUser]);

  const signInAs = (roleKey: keyof typeof DEMO_USERS) => {
    setCookieUser(null);
    setActiveKey(roleKey);
    setIsSignedIn(true);
    try {
      localStorage.removeItem(FIRST_PARTY_USER_KEY);
      localStorage.setItem(DEMO_STORAGE_KEY, roleKey);
    } catch {}
  };

  const signInWithCredentials = async (email: string, password: string) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), password }),
    });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      throw new Error('Authentication API is unreachable (static preview mode). Use sandbox quick-access below.');
    }
    const body = (await res.json()) as {
      error?: string;
      user?: { id: string; email: string; fullName: string; role: string };
    };
    if (!res.ok || !body.user) {
      throw new Error(body.error || 'Invalid email or password.');
    }
    const parts = body.user.fullName.split(' ');
    const mapped: MockUser = {
      id: body.user.id,
      fullName: body.user.fullName,
      firstName: parts[0] || body.user.fullName,
      lastName: parts.slice(1).join(' '),
      primaryEmailAddress: { emailAddress: body.user.email },
      imageUrl: '',
      role: body.user.role,
      department: 'PeopleOS Verified Session',
    };
    setCookieUser(mapped);
    setIsSignedIn(true);
    try {
      localStorage.setItem(FIRST_PARTY_USER_KEY, JSON.stringify(mapped));
      localStorage.removeItem(DEMO_STORAGE_KEY);
    } catch {}
  };

  const signOut = () => {
    if (cookieUser) {
      fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    }
    setCookieUser(null);
    setActiveKey('signed_out');
    setIsSignedIn(false);
    try {
      localStorage.removeItem(FIRST_PARTY_USER_KEY);
      localStorage.setItem(DEMO_STORAGE_KEY, 'signed_out');
    } catch {}
  };

  return (
    <DemoAuthContext.Provider
      value={{
        isSignedIn,
        isFirstPartySession: Boolean(cookieUser),
        user: currentUser,
        signInAs,
        signInWithCredentials,
        signOut,
      }}
    >
      {children}
    </DemoAuthContext.Provider>
  );
}

// Unified Hooks
export function useUser() {
  if (hasValidClerkKey) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useRealUser();
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const ctx = useContext(DemoAuthContext);
  return {
    isLoaded: true,
    isSignedIn: ctx.isSignedIn,
    user: ctx.user,
  };
}

export function useClerk() {
  if (hasValidClerkKey) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useRealClerk();
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const ctx = useContext(DemoAuthContext);
  return {
    signOut: (opts?: { redirectUrl?: string }) => {
      ctx.signOut();
      if (opts?.redirectUrl) {
        window.location.href = opts.redirectUrl;
      }
    },
    openSignIn: () => {},
    addListener: (_listener: (e: { user: MockUser | null }) => void) => {
      return () => {};
    },
  };
}

export function Show({ when, children }: { when: 'signed-in' | 'signed-out'; children: ReactNode }) {
  if (hasValidClerkKey) {
    return <RealShow when={when}>{children}</RealShow>;
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { isSignedIn } = useUser();
  if (when === 'signed-in' && isSignedIn) return <>{children}</>;
  if (when === 'signed-out' && !isSignedIn) return <>{children}</>;
  return null;
}

export function SignIn({ routing, path, signUpUrl }: { routing?: string; path?: string; signUpUrl?: string }) {
  if (hasValidClerkKey) {
    return <RealSignIn routing={routing as any} path={path} signUpUrl={signUpUrl} />;
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const ctx = useContext(DemoAuthContext);
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const [email, setEmail] = useState('');
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const [password, setPassword] = useState('');
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const [loginError, setLoginError] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const [submitting, setSubmitting] = useState(false);
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const [forgotEmail, setForgotEmail] = useState('');
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const [forgotResult, setForgotResult] = useState<string | null>(null);

  const allowSandboxQuickLogin = import.meta.env.VITE_PEOPLEOS_STRICT_API !== 'true';

  const handleCookieLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setSubmitting(true);
    try {
      await ctx.signInWithCredentials(email, password);
      window.location.href = '/overview';
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-7 shadow-xl">
      <div className="mb-5 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-700">
          <ShieldCheck size={26} />
        </div>
        <h2 className="font-display text-2xl font-bold text-stone-900">Sign in to Rekker PeopleOS</h2>
        <p className="mt-1 text-xs text-stone-500">First-party Argon2id session authentication</p>
      </div>

      <form onSubmit={(e) => void handleCookieLogin(e)} className="space-y-3" data-testid="form-first-party-login">
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-stone-500">Work Email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="demo.hradmin@rekker-demo.invalid"
            className="w-full rounded-xl border border-stone-200 px-3 py-2.5 text-sm outline-none focus:border-[#C71D1D]"
            data-testid="input-login-email"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-stone-500">Password</span>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter password"
            className="w-full rounded-xl border border-stone-200 px-3 py-2.5 text-sm outline-none focus:border-[#C71D1D]"
            data-testid="input-login-password"
          />
        </label>
        {loginError && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800" data-testid="text-login-error">
            {loginError}
          </p>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#C71D1D] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#a91919] disabled:opacity-60"
          data-testid="button-login-submit"
        >
          {submitting ? 'Signing in…' : 'Sign In'}
          <ArrowRight size={16} />
        </button>
        <div className="pt-1 text-right">
          <button
            type="button"
            onClick={() => {
              setShowForgotPassword((prev) => !prev);
              setForgotEmail(email);
              setForgotResult(null);
            }}
            className="text-xs font-semibold text-[#C71D1D] hover:underline"
            data-testid="button-toggle-forgot-password"
          >
            {showForgotPassword ? 'Hide password recovery' : 'Forgot password?'}
          </button>
        </div>
      </form>

      {showForgotPassword && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setForgotResult(null);
            const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '';
            const res = await fetch(`${apiBase}/api/auth/forgot-password`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ email: forgotEmail.trim() }),
            });
            const body = (await res.json().catch(() => ({}))) as {
              message?: string;
              deliveryMode?: string;
              resetPreviewToken?: string;
            };
            if (!res.ok) {
              setForgotResult(body.message || 'Unable to send reset request right now.');
              return;
            }
            setForgotResult(
              body.resetPreviewToken
                ? `${body.message ?? 'Reset token generated.'} Token: ${body.resetPreviewToken}`
                : body.message ?? 'If that email is registered, a password reset link has been sent.',
            );
          }}
          className="mt-4 space-y-2.5 rounded-xl border border-stone-200 bg-stone-50 p-3.5"
          data-testid="form-forgot-password"
        >
          <p className="text-xs font-bold text-stone-800">Recover account password</p>
          <input
            type="email"
            required
            value={forgotEmail}
            onChange={(e) => setForgotEmail(e.target.value)}
            placeholder="name@company.co.ke"
            className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs outline-none focus:border-[#C71D1D]"
            data-testid="input-forgot-email"
          />
          <button type="submit" className="btn btn-secondary w-full text-xs" data-testid="button-forgot-submit">
            Send reset link
          </button>
          {forgotResult && (
            <p className="text-[11px] leading-4 text-stone-700 break-all" data-testid="text-forgot-result">
              {forgotResult}
            </p>
          )}
        </form>
      )}

      {allowSandboxQuickLogin && (
        <>
          <div className="my-5 flex items-center gap-3 text-[10px] font-bold uppercase tracking-wider text-stone-400">
            <span className="h-px flex-1 bg-stone-200" />
            <span>Sandbox Quick-Access</span>
            <span className="h-px flex-1 bg-stone-200" />
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                ctx.signInAs('admin');
                window.location.href = '/overview';
              }}
              className="flex w-full items-center justify-between rounded-xl border border-red-700/20 bg-red-50/50 p-3 text-left transition hover:border-red-700 hover:bg-red-50"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-red-700 text-xs font-bold text-white">
                  DA
                </div>
                <div>
                  <p className="text-xs font-bold text-stone-900">Demo Admin 07 <span className="ml-1 rounded bg-red-100 px-1.5 py-0.5 text-[10px] text-red-800">HR Admin</span></p>
                  <p className="text-[11px] text-stone-500">demo.hradmin@rekker-demo.invalid</p>
                </div>
              </div>
              <ArrowRight size={15} className="text-red-700" />
            </button>

            <button
              type="button"
              onClick={() => {
                ctx.signInAs('manager');
                window.location.href = '/overview';
              }}
              className="flex w-full items-center justify-between rounded-xl border border-stone-200 bg-white p-3 text-left transition hover:border-stone-400 hover:bg-stone-50"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-stone-700 text-xs font-bold text-white">
                  DM
                </div>
                <div>
                  <p className="text-xs font-bold text-stone-900">Demo Manager 01 <span className="ml-1 rounded bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-700">HR Manager</span></p>
                  <p className="text-[11px] text-stone-500">demo.manager@rekker-demo.invalid</p>
                </div>
              </div>
              <ArrowRight size={15} className="text-stone-400" />
            </button>

            <button
              type="button"
              onClick={() => {
                ctx.signInAs('employee');
                window.location.href = '/overview';
              }}
              className="flex w-full items-center justify-between rounded-xl border border-stone-200 bg-white p-3 text-left transition hover:border-stone-400 hover:bg-stone-50"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-stone-600 text-xs font-bold text-white">
                  DE
                </div>
                <div>
                  <p className="text-xs font-bold text-stone-900">Demo Employee 02 <span className="ml-1 rounded bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-700">Employee</span></p>
                  <p className="text-[11px] text-stone-500">demo.employee@rekker-demo.invalid</p>
                </div>
              </div>
              <ArrowRight size={15} className="text-stone-400" />
            </button>
          </div>
        </>
      )}

      <div className="mt-5 border-t border-stone-100 pt-4 text-center">
        <p className="flex items-center justify-center gap-1.5 text-[11px] text-stone-400">
          <Lock size={12} /> Enterprise Identity &amp; Kenya Data Protection Act 2019 Controls
        </p>
      </div>
    </div>
  );
}

export function SignUp({ routing, path, signInUrl }: { routing?: string; path?: string; signInUrl?: string; signUpUrl?: string }) {
  if (hasValidClerkKey) {
    return <RealSignUp routing={routing as any} path={path} signInUrl={signInUrl} />;
  }
  return <SignIn routing={routing} path={path} signUpUrl={signInUrl} />;
}

export function UnifiedAuthProvider({
  children,
  clerkPubKey,
  appearance,
  basePath,
  routerPush,
  routerReplace,
}: {
  children: ReactNode;
  clerkPubKey?: string;
  appearance?: any;
  basePath: string;
  routerPush: (to: string) => void;
  routerReplace: (to: string) => void;
}) {
  if (hasValidClerkKey && clerkPubKey) {
    return (
      <RealClerkProvider
        publishableKey={clerkPubKey}
        appearance={appearance}
        signInUrl={`${basePath}/sign-in`}
        signUpUrl={`${basePath}/sign-up`}
        routerPush={routerPush}
        routerReplace={routerReplace}
      >
        {children}
      </RealClerkProvider>
    );
  }

  return <DemoAuthProvider>{children}</DemoAuthProvider>;
}
