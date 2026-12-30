import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import * as crypto from 'crypto';

const SUPABASE_URL =
  process.env.SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  'https://xwmxgpdkmrzoraibdzrf.supabase.co';

const SUPABASE_SERVICE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_SERVICE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inh3bXhncGRrbXJ6b3JhaWJkenJmIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5MTQyMDYxMywiZXhwIjoyMTA2OTk2NjEzfQ.Bg6Sv7HR35FShSu9QiTpYcYKUq8RrH3tg0IPFYq6zQU';

const SESSION_SECRET =
  process.env.ADMIN_SESSION_SECRET ||
  process.env.JWT_SECRET ||
  'dlh_admin_session_secret_2026';

const SETTINGS_KEY = 'admin_credentials';
const DISPATCHERS_KEY = 'dispatcher_accounts';

const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(plain: string, stored: string): boolean {
  if (!stored) return false;
  if (stored.startsWith('scrypt:')) {
    const parts = stored.split(':');
    if (parts.length !== 3) return false;
    const [, salt, hexHash] = parts;
    const derived = crypto.scryptSync(plain, salt, 64);
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }
  // Legacy plaintext compatibility
  return plain === stored;
}

function signSessionToken(payload: Record<string, unknown>): string {
  const data = Buffer.from(
    JSON.stringify({ ...payload, exp: Date.now() + 7 * 86400_000 }),
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(data)
    .digest('base64url');
  return `${data}.${sig}`;
}

async function loadMasterCreds() {
  const { data } = await supabaseAdmin
    .from('platform_settings')
    .select('value')
    .eq('key', SETTINGS_KEY)
    .maybeSingle();

  if (!data?.value) {
    return {
      username: 'admin',
      passwordHash: 'admin',
      role: 'SUPER_ADMIN',
      updatedAt: new Date().toISOString(),
      email: 'admin@deliverylakay.ht',
    };
  }
  const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
  return {
    username: parsed.username || 'admin',
    passwordHash: parsed.passwordHash || parsed.password || 'admin',
    role: parsed.role || 'SUPER_ADMIN',
    updatedAt: parsed.updatedAt || new Date().toISOString(),
    email: parsed.email || 'admin@deliverylakay.ht',
  };
}

export async function GET() {
  try {
    const creds = await loadMasterCreds();
    return NextResponse.json({
      username: creds.username,
      role: creds.role,
      updatedAt: creds.updatedAt,
      email: creds.email,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erè chajman paramèt.' },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = body?.action;

    if (action === 'logout') {
      const res = NextResponse.json({ success: true });
      res.cookies.delete('dlh_admin_session');
      return res;
    }

    if (action === 'update') {
      const currentPass = String(body?.currentPass || '').trim();
      const newUsername = String(body?.newUsername || '').trim();
      const newPass = String(body?.newPass || '').trim();

      if (!newUsername || newUsername.length < 3) {
        return NextResponse.json(
          { error: 'Nouvo non itilizatè a dwe gen omwen 3 karaktè.' },
          { status: 400 },
        );
      }
      if (!newPass || newPass.length < 4) {
        return NextResponse.json(
          { error: 'Nouvo modpas la dwe gen omwen 4 karaktè.' },
          { status: 400 },
        );
      }

      const creds = await loadMasterCreds();
      if (!verifyPassword(currentPass, creds.passwordHash)) {
        return NextResponse.json(
          { error: 'Ansyen modpas ou antre a pa kòrèk.' },
          { status: 401 },
        );
      }

      const updatedPayload = {
        username: newUsername,
        passwordHash: hashPassword(newPass),
        role: creds.role || 'SUPER_ADMIN',
        updatedAt: new Date().toISOString(),
        email: creds.email || 'admin@deliverylakay.ht',
      };

      const { error } = await supabaseAdmin.from('platform_settings').upsert(
        {
          key: SETTINGS_KEY,
          value: JSON.stringify(updatedPayload),
          category: 'security',
          description: 'Admin dashboard login credentials (hashed)',
          updatedAt: updatedPayload.updatedAt,
        },
        { onConflict: 'key' },
      );

      if (error) {
        return NextResponse.json(
          { error: `Erè pandan anrejistreman: ${error.message}` },
          { status: 500 },
        );
      }

      return NextResponse.json({ success: true, username: newUsername });
    }

    // Default: login
    const identifier = String(body?.identifier || '').trim();
    const cleanId = identifier.toLowerCase();
    const cleanPass = String(body?.password || '').trim();

    if (!cleanId || !cleanPass) {
      return NextResponse.json(
        { error: 'Non itilizatè ak modpas obligatwa.' },
        { status: 400 },
      );
    }

    const creds = await loadMasterCreds();
    let authedUser: any = null;

    // 1. Master admin check
    if (cleanId === creds.username.toLowerCase() && verifyPassword(cleanPass, creds.passwordHash)) {
      // Transparently upgrade legacy plaintext password to scrypt hash
      if (!creds.passwordHash.startsWith('scrypt:')) {
        await supabaseAdmin
          .from('platform_settings')
          .upsert(
            {
              key: SETTINGS_KEY,
              value: JSON.stringify({
                username: creds.username,
                passwordHash: hashPassword(cleanPass),
                role: creds.role,
                updatedAt: new Date().toISOString(),
                email: creds.email,
              }),
              category: 'security',
              description: 'Admin dashboard login credentials (hashed)',
              updatedAt: new Date().toISOString(),
            },
            { onConflict: 'key' },
          )
          .then(() => {});
      }

      authedUser = {
        id: 'master-admin',
        username: creds.username,
        firstName: creds.username === 'admin' ? 'Administrateur' : creds.username,
        lastName: 'Principal',
        role: creds.role || 'SUPER_ADMIN',
        email: creds.email || 'admin@deliverylakay.ht',
      };
    }

    // 2. Dispatcher account check
    if (!authedUser) {
      const { data: dispData } = await supabaseAdmin
        .from('platform_settings')
        .select('value')
        .eq('key', DISPATCHERS_KEY)
        .maybeSingle();

      const list = dispData?.value
        ? typeof dispData.value === 'string'
          ? JSON.parse(dispData.value)
          : dispData.value
        : [];

      if (Array.isArray(list)) {
        const matched = list.find(
          (d: any) =>
            String(d.username || '').toLowerCase() === cleanId ||
            (d.phone && String(d.phone).toLowerCase() === cleanId),
        );
        if (matched) {
          if (matched.isActive === false) {
            return NextResponse.json(
              { error: 'Kont dispatch sa a dezaktive pa administrasyon an.' },
              { status: 403 },
            );
          }
          if (verifyPassword(cleanPass, String(matched.passwordHash || matched.password || ''))) {
            authedUser = {
              id: matched.id,
              username: matched.username,
              firstName: matched.fullName,
              lastName: '',
              role: 'DISPATCHER',
              phone: matched.phone,
            };
          }
        }
      }
    }

    // 3. Supabase users table (SUPER_ADMIN / ADMIN / FINANCE)
    if (!authedUser) {
      const { data: supaUsers } = await supabaseAdmin
        .from('users')
        .select('id, firstName, lastName, phoneNumber, email, role, isActive')
        .or(`phoneNumber.eq.${identifier},email.ilike.${identifier}`)
        .in('role', ['SUPER_ADMIN', 'ADMIN', 'FINANCE'])
        .limit(1);

      if (supaUsers && supaUsers.length > 0) {
        const u = supaUsers[0];
        if (u.isActive === false) {
          return NextResponse.json(
            { error: 'Kont sa a dezaktive pa administrasyon an.' },
            { status: 403 },
          );
        }
        if (verifyPassword(cleanPass, creds.passwordHash)) {
          authedUser = {
            id: u.id,
            username: u.phoneNumber || u.email || 'admin',
            firstName: u.firstName || 'Admin',
            lastName: u.lastName || '',
            role: u.role,
            email: u.email || undefined,
          };
        }
      }
    }

    if (!authedUser) {
      return NextResponse.json(
        { error: 'Non itilizatè oswa modpas pa kòrèk.' },
        { status: 401 },
      );
    }

    const token = signSessionToken({
      id: authedUser.id,
      username: authedUser.username,
      role: authedUser.role,
    });

    const res = NextResponse.json({ user: authedUser, token });
    res.cookies.set('dlh_admin_session', token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 7 * 86400,
    });
    return res;
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erè sèvè pandan koneksyon an.' },
      { status: 500 },
    );
  }
}
