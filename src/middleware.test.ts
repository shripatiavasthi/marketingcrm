import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { NextRequest } from 'next/server';

// --- Scenario knobs the mock reads -----------------------------------------
// `mockUser`         — what getUser() resolves to (a refreshed session ⇒ user,
//                      or null for the logged-out path).
// `refreshedCookies` — cookies Supabase writes via setAll() during getUser(),
//                      i.e. the freshly *rotated* auth token. The whole point
//                      of the test is that these must survive onto whatever
//                      response the middleware returns — including redirects.
let mockUser: { id: string } | null = null;
let refreshedCookies: Array<{
  name: string;
  value: string;
  options: Record<string, unknown>;
}> = [];

vi.mock('@supabase/ssr', () => ({
  createServerClient: (
    _url: string,
    _key: string,
    opts: {
      cookies: { setAll: (c: typeof refreshedCookies) => void };
    }
  ) => ({
    auth: {
      // Mirrors real auth-js: an expired access token is transparently
      // refreshed inside getUser(), which rotates the refresh token and
      // pushes the new cookies through setAll() before resolving.
      getUser: async () => {
        if (refreshedCookies.length) opts.cookies.setAll(refreshedCookies);
        return { data: { user: mockUser } };
      },
    },
  }),
}));

// Imported after the mock is registered.
const { middleware } = await import('./middleware');

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
  mockUser = null;
  refreshedCookies = [];
});

afterEach(() => vi.clearAllMocks());

const ROTATED = {
  name: 'sb-test-auth-token',
  value: 'rotated-refresh-token',
  options: { path: '/', httpOnly: true },
};

describe('middleware — refreshed auth cookies survive redirects', () => {
  it('carries the rotated token when redirecting a signed-in user off /login', async () => {
    mockUser = { id: 'user-1' };
    refreshedCookies = [ROTATED];

    const res = await middleware(new NextRequest('https://app.test/login'));

    // Redirect to /dashboard…
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('/dashboard');
    // …and the rotated cookie MUST ride along, otherwise the browser keeps
    // replaying the now-consumed refresh token and the session wedges until
    // the user manually clears cookies.
    expect(res.cookies.get(ROTATED.name)?.value).toBe(ROTATED.value);
  });

  it('carries the rotated token when redirecting an unauth user to /login', async () => {
    mockUser = null;
    // Even on the logged-out path getUser() may emit cookie writes (e.g.
    // clearing a dead session); those must not be dropped on the redirect.
    refreshedCookies = [{ ...ROTATED, value: 'cleared' }];

    const res = await middleware(new NextRequest('https://app.test/dashboard'));

    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('/login');
    expect(res.cookies.get(ROTATED.name)?.value).toBe('cleared');
  });

  it('redirects a signed-in user with an invite token to /join/<token>', async () => {
    mockUser = { id: 'user-1' };
    refreshedCookies = [ROTATED];

    const res = await middleware(
      new NextRequest('https://app.test/login?invite=abc123')
    );

    expect(res.headers.get('location')).toContain('/join/abc123');
    expect(res.cookies.get(ROTATED.name)?.value).toBe(ROTATED.value);
  });

  it('passes through (no redirect) for a signed-in user on a protected page', async () => {
    mockUser = { id: 'user-1' };
    refreshedCookies = [ROTATED];

    const res = await middleware(new NextRequest('https://app.test/dashboard'));

    // No redirect — the normal NextResponse.next() already carries cookies.
    expect(res.headers.get('location')).toBeNull();
    expect(res.cookies.get(ROTATED.name)?.value).toBe(ROTATED.value);
  });
});

describe('middleware — every dashboard route requires a session', () => {
  // Read the route group rather than hard-coding a list, so a new page added
  // under src/app/(dashboard)/ fails here until it is added to
  // protectedPaths. /flows, /agents and /notifications were missed that way
  // and rendered a broken page to signed-out visitors instead of redirecting.
  const dashboardRoutes = readdirSync(join(__dirname, 'app', '(dashboard)'), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `/${entry.name}`);

  it.each(dashboardRoutes)(
    'keeps the product owner out of %s',
    async (route) => {
      vi.stubEnv('SUPER_ADMIN_USER_ID', 'platform');
      try {
        mockUser = { id: 'platform' };
        const res = await middleware(
          new NextRequest('https://app.test' + route + '/nested')
        );
        expect(res.headers.get('location')).toBe(
          'https://app.test/super-admin'
        );
      } finally {
        vi.unstubAllEnvs();
      }
    }
  );

  it('finds the dashboard route group', () => {
    expect(dashboardRoutes).toContain('/dashboard');
  });

  it.each(dashboardRoutes)(
    'redirects a signed-out visitor from %s to /login',
    async (route) => {
      mockUser = null;

      const res = await middleware(new NextRequest(`https://app.test${route}`));

      expect(res.status).toBe(307);
      expect(new URL(res.headers.get('location')!).pathname).toBe('/login');
    }
  );
});

describe('subscriber dashboard routing', () => {
  afterEach(() => vi.unstubAllEnvs());
  it.each([
    ['/api/account/members', 403],
    ['/api/contacts/export', 403],
    ['/api/whatsapp/send', 403],
    ['/api/invitations/redeem', 403],
    ['/super-admin', 200],
    ['/api/health', 200],
    ['/api/whatsapp/webhook', 200],
  ] as const)('checks platform access for POST %s', async (path, status) => {
    vi.stubEnv('SUPER_ADMIN_USER_ID', 'platform');
    mockUser = { id: 'platform' };
    refreshedCookies = [ROTATED];
    const res = await middleware(
      new NextRequest('https://app.test' + path, { method: 'POST' })
    );
    expect(res.status).toBe(status);
    expect(res.cookies.get(ROTATED.name)?.value).toBe(ROTATED.value);
  });
  it.each([
    ['platform', '/dashboard', '/super-admin'],
    ['platform', '/login', '/super-admin'],
    ['platform', '/login?invite=abc', '/super-admin'],
    ['platform', '/join/abc', '/super-admin'],
    ['platform', '/reset-password', null],
    ['platform', '/auth/callback', null],
    ['platform', '/settings/users?page=2', '/super-admin?page=2'],
    ['owner', '/dashboard', null],
    ['platform', '/dashboard?view=crm', '/super-admin'],
    ['platform', '/dashboard?range=7d', '/super-admin'],
    ['platform', '/super-admin', null],
    ['platform', '/super-admin/users', null],
    ['owner', '/super-admin/users', '/dashboard'],
    [null, '/super-admin/users', '/login'],
    ['platform', '/super-admin/packages', null],
    ['owner', '/super-admin/packages', '/dashboard'],
    [null, '/super-admin/packages', '/login'],
    ['platform', '/super-admin/subscriptions', null],
    ['owner', '/super-admin/subscriptions', '/dashboard'],
    [null, '/super-admin/subscriptions', '/login'],
    ['owner', '/super-admin', '/dashboard'],
    [null, '/super-admin', '/login'],
  ] as const)('routes %s at %s', async (id, path, redirect) => {
    vi.stubEnv('SUPER_ADMIN_USER_ID', 'platform');
    mockUser = id ? { id } : null;
    refreshedCookies = [ROTATED];
    const response = await middleware(
      new NextRequest('https://app.test' + path)
    );
    expect(response.headers.get('location')).toBe(
      redirect ? 'https://app.test' + redirect : null
    );
    expect(response.cookies.get(ROTATED.name)?.value).toBe(ROTATED.value);
  });
});
