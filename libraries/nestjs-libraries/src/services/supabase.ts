interface SupabaseUser {
  id: string;
  email_confirmed_at?: string;
  factors?: { status: string }[];
}

interface SupabaseSession {
  access_token: string;
  expires_in: number;
  user: SupabaseUser;
}

export function isSupabaseAuthEnabled() {
  return process.env.POSTIZ_AUTH_PROVIDER === 'supabase';
}

export function supabaseRequest(path: string, init?: RequestInit, token?: string) {
  const base = process.env.POSTIZ_SUPABASE_URL;
  const key = process.env.POSTIZ_SUPABASE_PUBLISHABLE_KEY;
  if (!base || !key) {
    throw new Error('Supabase URL and publishable key are required');
  }
  const url = new URL(base);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('Supabase requires an HTTPS project URL');
  }
  const headers = new Headers(init?.headers);
  headers.set('apikey', key);
  if (token) {
    headers.set('authorization', `Bearer ${token}`);
  }
  return fetch(new URL(path, url.origin), {
    ...init,
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(90_000),
  });
}

export async function supabasePasswordSession(email: string, password: string) {
  const response = await supabaseRequest('/auth/v1/token?grant_type=password', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) {
    throw new Error('Supabase sign-in failed');
  }
  const session: SupabaseSession = await response.json();
  if (!session.access_token || !session.user?.id || !session.user.email_confirmed_at) {
    throw new Error('A confirmed Supabase account is required');
  }
  return session;
}

export async function verifiedSupabaseUser(email: string, password: string) {
  const session = await supabasePasswordSession(email, password);
  const response = await supabaseRequest('/auth/v1/user', {}, session.access_token);
  if (!response.ok) {
    throw new Error('Supabase could not verify the account');
  }
  const user: SupabaseUser = await response.json();
  if (user.id !== session.user.id || !user.email_confirmed_at) {
    throw new Error('A confirmed Supabase account is required');
  }
  // An ordinary password exchange only grants AAL1. Do not silently downgrade MFA.
  if (user.factors?.some(({ status }) => status === 'verified')) {
    throw new Error('This account requires an MFA-capable Supabase login flow');
  }
  return user.id;
}
