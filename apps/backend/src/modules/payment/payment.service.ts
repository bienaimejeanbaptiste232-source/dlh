import { Injectable, Logger } from '@nestjs/common';
import { MoncashService } from './moncash.service';
import { InitiatePaymentDto, VerifyPaymentDto } from './dto/payment.dto';

interface PendingSession {
  orderId: string;
  moncashOrderId: string;
  amount: number;
  redirectUrl: string;
  paymentToken: string;
  status: 'PENDING' | 'PAID' | 'FAILED';
  transactionId?: string;
  createdAt: number;
}

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);
  private readonly sessions = new Map<string, PendingSession>();

  constructor(private readonly moncash: MoncashService) {}

  async initiatePayment(userId: string, dto: InitiatePaymentDto) {
    const amount = Number(dto.amount) > 0 ? Number(dto.amount) : 50;
    const moncashOrderId =
      dto.orderId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || `ORD${Date.now()}`;

    const result = await this.moncash.createPayment(moncashOrderId, amount);

    this.sessions.set(dto.orderId, {
      orderId: dto.orderId,
      moncashOrderId,
      amount,
      redirectUrl: result.redirectUrl,
      paymentToken: result.paymentToken,
      status: 'PENDING',
      createdAt: Date.now(),
    });

    this.logger.log(
      `[Payment] MonCash initiated | user=${userId} | orderId=${dto.orderId} | mode=${result.mode}`,
    );

    return {
      redirectUrl: result.redirectUrl,
      paymentUrl: result.redirectUrl,
      paymentToken: result.paymentToken,
      tokenExpiresAt: result.tokenExpiresAt,
      mode: result.mode,
    };
  }

  async verifyAndConfirmPayment(userId: string, dto: VerifyPaymentDto) {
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

    if (isSuccess) {
      if (existing) {
        existing.status = 'PAID';
        existing.transactionId = transactionId || undefined;
      }
      await this.syncSupabaseOrderPaid(dto.orderId);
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
