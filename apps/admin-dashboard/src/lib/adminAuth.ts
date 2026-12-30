import { supabase } from './supabase';

export interface AdminCredentials {
  username: string;
  password?: string;
  role: string;
  updatedAt?: string;
  email?: string;
}

export interface DispatcherAccount {
  id: string;
  username: string;
  fullName: string;
  phone: string;
  password: string;
  role: 'DISPATCHER';
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface AdminUser {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  role: string;
  email?: string;
  phone?: string;
}

const SETTINGS_KEY = 'admin_credentials';
const DISPATCHERS_KEY = 'dispatcher_accounts';

const DEFAULT_CREDS: AdminCredentials = {
  username: 'admin',
  password: 'admin',
  role: 'SUPER_ADMIN',
  updatedAt: new Date().toISOString(),
};

/**
 * Rekipere enfòmasyon piblik admin lan depi API sèvè a (pa janm ekspoze modpas nan navigatè a)
 */
export async function getAdminCredentials(): Promise<AdminCredentials> {
  try {
    const res = await fetch('/api/admin-auth', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      return {
        username: data.username || 'admin',
        password: '',
        role: data.role || 'SUPER_ADMIN',
        updatedAt: data.updatedAt || new Date().toISOString(),
        email: data.email || 'admin@deliverylakay.ht',
      };
    }
  } catch {
    /* fallback */
  }
  return {
    username: 'admin',
    password: '',
    role: 'SUPER_ADMIN',
    updatedAt: new Date().toISOString(),
    email: 'admin@deliverylakay.ht',
  };
}

/**
 * Chanje non itilizatè ak modpas admin sou sèvè a (modpas hashé ak scrypt)
 */
export async function updateAdminCredentials(
  currentPass: string,
  newUsername: string,
  newPass: string
): Promise<{ success: boolean; username: string }> {
  const res = await fetch('/api/admin-auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'update',
      currentPass,
      newUsername,
      newPass,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'Erè pandan chanjman modpas la.');
  }
  return { success: true, username: data.username };
}

// ════════════════════════════════════════════════════════════════
// JESTYON ITILIZATÈ DISPATCH (DISPATCHERS MANAGEMENT)
// ════════════════════════════════════════════════════════════════

/**
 * Rekipere lis tout kont dispatchers ki nan sistèm nan
 */
export async function getDispatchers(): Promise<DispatcherAccount[]> {
  try {
    const { data, error } = await supabase
      .from('platform_settings')
      .select('value')
      .eq('key', DISPATCHERS_KEY)
      .maybeSingle();

    if (error || !data?.value) {
      return [];
    }

    const list = typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
    return Array.isArray(list) ? list : [];
  } catch (err) {
    console.warn('Failed to load dispatchers:', err);
    return [];
  }
}

/**
 * Sovgade lis dispatchers nan Supabase
 */
async function saveDispatchers(list: DispatcherAccount[]): Promise<void> {
  const { error } = await supabase.from('platform_settings').upsert(
    {
      key: DISPATCHERS_KEY,
      value: JSON.stringify(list),
      category: 'dispatch',
      description: 'Dispatch operators and limited agents accounts',
      updatedAt: new Date().toISOString(),
    },
    { onConflict: 'key' }
  );

  if (error) {
    throw new Error(`Erè anrejistreman dispatchers: ${error.message}`);
  }
}

/**
 * Kreye yon nouvo itilizatè dispatch
 */
export async function createDispatcher(account: {
  username: string;
  fullName: string;
  phone: string;
  password: string;
}): Promise<DispatcherAccount> {
  const cleanUsername = account.username.trim().toLowerCase();
  const cleanPhone = account.phone.trim();
  const cleanPass = account.password.trim();
  const cleanName = account.fullName.trim();

  if (!cleanName || cleanName.length < 2) {
    throw new Error('Tanpri antre yon non konplè valab.');
  }
  if (!cleanUsername || cleanUsername.length < 3) {
    throw new Error('Non itilizatè a dwe gen omwen 3 karaktè.');
  }
  if (!cleanPass || cleanPass.length < 4) {
    throw new Error('Modpas la dwe gen omwen 4 karaktè.');
  }

  const existing = await getDispatchers();
  const duplicate = existing.find(
    (d) =>
      d.username.toLowerCase() === cleanUsername ||
      (cleanPhone && d.phone && d.phone === cleanPhone)
  );

  if (duplicate) {
    throw new Error('Gen yon itilizatè dispatch ki deja gen non sa a oswa nimewo telefòn sa a.');
  }

  const newDispatcher: DispatcherAccount = {
    id: `disp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    username: cleanUsername,
    fullName: cleanName,
    phone: cleanPhone,
    password: cleanPass,
    role: 'DISPATCHER',
    isActive: true,
    createdAt: new Date().toISOString(),
  };

  const updatedList = [newDispatcher, ...existing];
  await saveDispatchers(updatedList);
  return newDispatcher;
}

/**
 * Modifye yon itilizatè dispatch (aktif/inaktif, chanje modpas, non, elatriye)
 */
export async function updateDispatcher(
  id: string,
  updates: Partial<DispatcherAccount>
): Promise<DispatcherAccount> {
  const list = await getDispatchers();
  const index = list.findIndex((d) => d.id === id);

  if (index === -1) {
    throw new Error('Itilizatè dispatch sa a pa egziste.');
  }

  const updated: DispatcherAccount = {
    ...list[index],
    ...updates,
    updatedAt: new Date().toISOString(),
  };

  list[index] = updated;
  await saveDispatchers(list);
  return updated;
}

/**
 * Efase yon itilizatè dispatch
 */
export async function deleteDispatcher(id: string): Promise<void> {
  const list = await getDispatchers();
  const filtered = list.filter((d) => d.id !== id);
  await saveDispatchers(filtered);
}

// ════════════════════════════════════════════════════════════════
// OTANTIFIKASYON GLOBAL (ADMIN & DISPATCHERS)
// ════════════════════════════════════════════════════════════════

/**
 * Verifye koneksyon sou sèvè a (Admin oswa Dispatcher) epi kreye sesyon HttpOnly
 */
export async function authenticateAdmin(
  identifier: string,
  pass: string
): Promise<{ user: AdminUser; token: string }> {
  const res = await fetch('/api/admin-auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'login',
      identifier: identifier.trim(),
      password: pass.trim(),
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'Non itilizatè oswa modpas pa kòrèk.');
  }
  return { user: data.user, token: data.token };
}
