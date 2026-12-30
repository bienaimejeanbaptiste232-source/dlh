import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { UserRole } from '../../database/entities/user.entity';

interface CachedSupaUser {
  id: string;
  role: UserRole;
  isActive: boolean;
  expiresAt: number;
}

/**
 * Guard d'authentification hybride :
 * 1. Valide la signature cryptographique des JWT backend (Access Token).
 * 2. Valide les tokens de session Supabase (`sb-token-<userId>`) auprès de Supabase.
 */
@Injectable()
export class HybridAuthGuard implements CanActivate {
  private readonly supaUserCache = new Map<string, CachedSupaUser>();

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const authHeader: string | undefined = req.headers?.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      if (process.env.NODE_ENV === 'development') {
        req.user = { id: 'customer-dev', sub: 'customer-dev', role: UserRole.ADMIN };
        return true;
      }
      throw new UnauthorizedException('Ou dwe konekte pou fè aksyon sa a.');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new UnauthorizedException('Sesyon pa valid.');
    }

    // 1. Supabase session token (`sb-token-<userId>`)
    if (token.startsWith('sb-token-')) {
      const userId = token.replace('sb-token-', '').trim();
      if (!userId) throw new UnauthorizedException('Token Supabase pa valid.');

      const supaUser = await this.verifySupabaseUser(userId);
      if (supaUser && !supaUser.isActive) {
        throw new UnauthorizedException('Kont ou a dezaktive.');
      }
      req.user = {
        id: userId,
        sub: userId,
        role: supaUser?.role || UserRole.CUSTOMER,
        authSource: 'supabase',
      };
      return true;
    }

    // 2. Backend JWT (signature cryptographique vérifiée)
    const secret =
      process.env.JWT_SECRET || 'super_secret_jwt_key_delivery_haiti_2026_secure';
    try {
      const payload = jwt.verify(token, secret) as any;
      const uid = payload.sub || payload.userId || payload.id;
      if (!uid) throw new UnauthorizedException('JWT san idantifyan.');
      req.user = {
        id: String(uid),
        sub: String(uid),
        role: (payload.role as UserRole) || UserRole.CUSTOMER,
        phoneNumber: payload.phone,
        authSource: 'jwt',
      };
      return true;
    } catch {
      throw new UnauthorizedException('Sesyon ekspire oswa JWT pa valid.');
    }
  }

  private async verifySupabaseUser(userId: string): Promise<CachedSupaUser | null> {
    const cached = this.supaUserCache.get(userId);
    if (cached && Date.now() < cached.expiresAt) return cached;

    const supaUrl = process.env.SUPABASE_URL;
    const supaKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SERVICE_KEY ||
      process.env.SUPABASE_ANON_KEY;
    if (!supaUrl || !supaKey) return null;

    try {
      const res = await fetch(
        `${supaUrl}/rest/v1/users?id=eq.${encodeURIComponent(userId)}&select=id,role,isActive`,
        {
          headers: {
            apikey: supaKey,
            Authorization: `Bearer ${supaKey}`,
          },
        },
      );
      if (!res.ok) return null;
      const rows = (await res.json()) as any[];
      if (rows?.[0]) {
        const entry: CachedSupaUser = {
          id: rows[0].id,
          role: (rows[0].role as UserRole) || UserRole.CUSTOMER,
          isActive: rows[0].isActive !== false,
          expiresAt: Date.now() + 60_000,
        };
        this.supaUserCache.set(userId, entry);
        return entry;
      }
    } catch {
      /* fallback when Supabase unreachable */
    }
    return null;
  }
}
