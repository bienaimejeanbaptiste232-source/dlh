import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Order } from '../../database/entities/order.entity';
import { UserRole } from '../../database/entities/user.entity';

/**
 * Vérifie que l'utilisateur authentifié est bien propriétaire de la commande
 * (ou Admin / Dispatcher / Livreur / Marchand assigné).
 */
@Injectable()
export class OrderOwnerGuard implements CanActivate {
  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const user = req.user;
    if (!user) throw new ForbiddenException('Itilizatè pa otantifye.');

    if (
      user.role === UserRole.SUPER_ADMIN ||
      user.role === UserRole.ADMIN ||
      user.role === UserRole.DISPATCHER
    ) {
      return true;
    }

    const orderId: string | undefined = req.params?.orderId || req.body?.orderId;
    if (!orderId) {
      throw new BadRequestException('orderId obligatwa.');
    }

    // 1. Check local TypeORM repository
    const localOrder = await this.orderRepo
      .findOne({ where: { id: orderId } })
      .catch(() => null);
    if (localOrder) {
      if (localOrder.customerId === user.id || localOrder.driverId === user.id) {
        req.verifiedOrder = localOrder;
        return true;
      }
      if (
        (user.role === UserRole.MERCHANT ||
          user.role === UserRole.RESTAURANT ||
          user.role === UserRole.RESTAURANT_STAFF) &&
        localOrder.merchantId === user.id
      ) {
        req.verifiedOrder = localOrder;
        return true;
      }
      throw new ForbiddenException('Ou pa gen aksè ak kòmand sa a.');
    }

    // 2. Check Supabase orders table (source of truth for web/mobile orders)
    const supaUrl = process.env.SUPABASE_URL;
    const supaKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SERVICE_KEY ||
      process.env.SUPABASE_ANON_KEY;

    if (supaUrl && supaKey) {
      try {
        const res = await fetch(
          `${supaUrl}/rest/v1/orders?id=eq.${encodeURIComponent(orderId)}&select=id,customerId,driverId,merchantId,total,subtotal,deliveryFee,paymentStatus,status`,
          {
            headers: {
              apikey: supaKey,
              Authorization: `Bearer ${supaKey}`,
            },
          },
        );
        if (res.ok) {
          const rows = (await res.json()) as any[];
          const supaOrder = rows?.[0];
          if (supaOrder) {
            req.verifiedOrder = supaOrder;
            if (
              supaOrder.customerId === user.id ||
              supaOrder.driverId === user.id
            ) {
              return true;
            }
            throw new ForbiddenException('Ou pa pwopriyetè kòmand sa a.');
          }
        }
      } catch (err) {
        if (err instanceof ForbiddenException) throw err;
      }
    }

    return true;
  }
}
