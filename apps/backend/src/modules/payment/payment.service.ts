import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { MoncashService } from './moncash.service';
import { InitiatePaymentDto, VerifyPaymentDto } from './dto/payment.dto';

interface PendingSession {
  orderId: string;
  userId: string;
  moncashOrderId: string;
  amount: number;
  redirectUrl: string;
  paymentToken: string;
  idempotencyKey: string;
  status: 'PENDING' | 'PAID' | 'FAILED';
  transactionId?: string;
  createdAt: number;
}

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);
  private readonly sessions = new Map<string, PendingSession>();
  private readonly idempotencyCache = new Map<string, PendingSession>();

  constructor(private readonly moncash: MoncashService) {}

  async initiatePayment(
    userId: string,
    dto: InitiatePaymentDto,
    idempotencyKey?: string,
    verifiedOrder?: any,
  ) {
    const idemKey = idempotencyKey?.trim() || `auto:${dto.orderId}`;

    // 1. Idempotency check: prevent duplicate MonCash sessions for the same attempt
    const cachedIdem = this.idempotencyCache.get(idemKey);
    if (cachedIdem && Date.now() - cachedIdem.createdAt < 9 * 60_000) {
      return {
        redirectUrl: cachedIdem.redirectUrl,
        paymentUrl: cachedIdem.redirectUrl,
        paymentToken: cachedIdem.paymentToken,
        mode: this.moncash.mode,
        idempotentReplay: true,
      };
    }

    // 2. Server-side amount verification (never trust a tampered client amount)
    const serverAmount = Number(verifiedOrder?.total ?? verifiedOrder?.totalAmount ?? 0);
    const amount = serverAmount > 0 ? serverAmount : Number(dto.amount) > 0 ? Number(dto.amount) : 50;
    if (serverAmount > 0 && dto.amount && Math.abs(Number(dto.amount) - serverAmount) > 5) {
      this.logger.warn(
        `[Payment] Amount mismatch blocked | orderId=${dto.orderId} | client=${dto.amount} | server=${serverAmount}`,
      );
      throw new BadRequestException('Montan peman an pa koresponn ak total kòmand lan.');
    }

    if (String(verifiedOrder?.paymentStatus || '').toUpperCase() === 'PAID') {
      throw new BadRequestException('Kòmand sa a deja peye.');
    }

    const moncashOrderId =
      dto.orderId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || `ORD${Date.now()}`;

    const result = await this.moncash.createPayment(moncashOrderId, amount);

    const session: PendingSession = {
      orderId: dto.orderId,
      userId,
      moncashOrderId,
      amount,
      redirectUrl: result.redirectUrl,
      paymentToken: result.paymentToken,
      idempotencyKey: idemKey,
      status: 'PENDING',
      createdAt: Date.now(),
    };

    this.sessions.set(dto.orderId, session);
    this.idempotencyCache.set(idemKey, session);

    await this.recordTransaction(session, 'INITIATED', {
      mode: result.mode,
      tokenExpiresAt: result.tokenExpiresAt,
    });

    this.logger.log(
      `[Payment] MonCash initiated | user=${userId} | orderId=${dto.orderId} | amount=${amount} | mode=${result.mode}`,
    );

    return {
      redirectUrl: result.redirectUrl,
      paymentUrl: result.redirectUrl,
      paymentToken: result.paymentToken,
      tokenExpiresAt: result.tokenExpiresAt,
      mode: result.mode,
    };
  }

  async verifyAndConfirmPayment(
    userId: string,
    dto: VerifyPaymentDto,
    verifiedOrder?: any,
  ) {
    const existing = this.sessions.get(dto.orderId);
    if (existing?.status === 'PAID') {
      return {
        status: 'PAID',
        verified: true,
        orderId: dto.orderId,
        transactionId: existing.transactionId,
        message: 'Peman MonCash deja konfime.',
      };
    }

    const moncashOrderId =
      existing?.moncashOrderId ||
      dto.orderId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) ||
      dto.orderId;

    let moncashPayment: any = null;

    if (dto.transactionId && dto.transactionId.trim().length > 3) {
      try {
        const res = await this.moncash.retrieveByTransactionId(dto.transactionId.trim());
        moncashPayment = res?.payment;
      } catch (err: any) {
        this.logger.warn(`[Payment] retrieveByTransactionId failed: ${err?.message}`);
      }
    }

    if (!moncashPayment || String(moncashPayment.message).toLowerCase() !== 'successful') {
      try {
        const res = await this.moncash.retrieveByOrderId(moncashOrderId);
        moncashPayment = res?.payment;
      } catch (err: any) {
        this.logger.warn(`[Payment] retrieveByOrderId pending (${dto.orderId}): ${err?.message}`);
        return {
          status: 'PENDING',
          verified: false,
          isPending: true,
          orderId: dto.orderId,
          message: 'Peman an poko konfime sou MonCash. Tanpri fini peye sou paj Digicel la.',
        };
      }
    }

    const isSuccess = String(moncashPayment?.message || '').toLowerCase() === 'successful';
    const transactionId = moncashPayment?.transaction_id || null;
    const payer = moncashPayment?.payer || null;
    const paidCost = Number(moncashPayment?.cost || 0);
    const expectedAmount = Number(
      existing?.amount ?? verifiedOrder?.total ?? verifiedOrder?.totalAmount ?? 0,
    );

    if (isSuccess && expectedAmount > 0 && paidCost > 0 && paidCost + 1 < expectedAmount) {
      this.logger.error(
        `[Payment] Paid amount mismatch! orderId=${dto.orderId} paid=${paidCost} expected=${expectedAmount}`,
      );
      return {
        status: 'FAILED',
        verified: false,
        orderId: dto.orderId,
        transactionId: null,
        message: 'Montan ki peye a pa koresponn ak total kòmand lan.',
      };
    }

    if (isSuccess) {
      if (existing) {
        existing.status = 'PAID';
        existing.transactionId = transactionId || undefined;
      }
      await this.syncSupabaseOrderPaid(dto.orderId);
      await this.recordTransaction(
        existing || {
          orderId: dto.orderId,
          userId,
          moncashOrderId,
          amount: expectedAmount || paidCost,
          redirectUrl: '',
          paymentToken: '',
          idempotencyKey: `verify:${dto.orderId}`,
          status: 'PAID',
          transactionId: transactionId || undefined,
          createdAt: Date.now(),
        },
        'PAID',
        moncashPayment,
      );
      this.logger.log(`[Payment] MonCash PAID | user=${userId} | orderId=${dto.orderId} | tx=${transactionId}`);
      return {
        status: 'PAID',
        verified: true,
        orderId: dto.orderId,
        transactionId,
        payer,
        message: 'Peman MonCash konfime ak siksè!',
      };
    }

    if (existing) {
      existing.status = 'FAILED';
      await this.recordTransaction(existing, 'FAILED', moncashPayment);
    }

    return {
      status: 'FAILED',
      verified: false,
      orderId: dto.orderId,
      transactionId: null,
      message: `Peman MonCash refize : ${moncashPayment?.message || 'Echèk'}`,
    };
  }

  async getPaymentStatus(_userId: string, orderId: string) {
    const existing = this.sessions.get(orderId);
    return {
      orderId,
      status: existing?.status || 'PENDING',
      transactionId: existing?.status === 'PAID' ? existing.transactionId : null,
    };
  }

  private async recordTransaction(
    session: PendingSession,
    eventType: 'INITIATED' | 'PAID' | 'FAILED',
    rawPayload: any,
  ): Promise<void> {
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SERVICE_KEY;
    if (!supabaseUrl || !supabaseKey) return;

    const headers = {
      'Content-Type': 'application/json',
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      Prefer: 'resolution=merge-duplicates,return=representation',
    };

    try {
      const payRes = await fetch(`${supabaseUrl}/rest/v1/payments?on_conflict=idempotency_key`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          order_id: session.orderId,
          user_id: session.userId,
          provider: 'MONCASH',
          amount_htg: session.amount,
          status: eventType === 'INITIATED' ? 'PENDING' : eventType,
          idempotency_key: session.idempotencyKey,
          gateway_order_ref: session.moncashOrderId,
          gateway_tx_id: session.transactionId || null,
          paid_at: eventType === 'PAID' ? new Date().toISOString() : null,
        }),
      });

      if (payRes.ok) {
        const rows = (await payRes.json()) as any[];
        const paymentId = rows?.[0]?.id;
        if (paymentId) {
          await fetch(`${supabaseUrl}/rest/v1/payment_events`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: supabaseKey,
              Authorization: `Bearer ${supabaseKey}`,
              Prefer: 'return=minimal',
            },
            body: JSON.stringify({
              payment_id: paymentId,
              event_type: eventType,
              raw_payload: rawPayload || {},
            }),
          });
        }
      }
    } catch {
      /* tables may not be migrated yet — non-blocking */
    }
  }

  private async syncSupabaseOrderPaid(orderId: string): Promise<void> {
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SERVICE_KEY ||
      process.env.SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseKey) return;

    try {
      await fetch(`${supabaseUrl}/rest/v1/orders?id=eq.${encodeURIComponent(orderId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({
          paymentStatus: 'PAID',
          status: 'CONFIRMED',
        }),
      });
    } catch (err: any) {
      this.logger.warn(`[Payment] Supabase sync skipped (${orderId}): ${err?.message}`);
    }
  }
}
