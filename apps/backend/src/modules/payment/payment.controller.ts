import {
  Controller,
  Post,
  Get,
  Param,
  Body,
  Headers,
  HttpCode,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { PaymentService } from './payment.service';
import { InitiatePaymentDto, VerifyPaymentDto } from './dto/payment.dto';

/**
 * Contrôleur de paiement MonCash.
 * Accepte les tokens JWT backend OU les tokens de session Supabase (`sb-token-<userId>`).
 */
@Controller('api/v1/payments')
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  private extractUserId(authHeader?: string): string {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      if (process.env.NODE_ENV === 'development') return 'customer-dev';
      throw new UnauthorizedException('Ou dwe konekte pou fè peman MonCash');
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      if (process.env.NODE_ENV === 'development') return 'customer-dev';
      throw new UnauthorizedException('Sesyon pa valid');
    }
    if (token.startsWith('sb-token-')) {
      return token.replace('sb-token-', '').trim() || 'supabase-user';
    }
    try {
      const parts = token.split('.');
      if (parts.length === 3) {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        const uid = payload.sub || payload.userId || payload.id;
        if (uid) return String(uid);
      }
    } catch { /* fall through */ }
    return 'authenticated-user';
  }

  /**
   * POST /api/v1/payments/moncash/initiate
   * Initie un paiement MonCash pour une commande.
   */
  @Post('moncash/initiate')
  @HttpCode(HttpStatus.OK)
  async initiateMonCash(
    @Headers('authorization') authHeader: string | undefined,
    @Body() dto: InitiatePaymentDto,
  ) {
    const userId = this.extractUserId(authHeader);
    const result = await this.paymentService.initiatePayment(userId, dto);
    return {
      success: true,
      data: result,
      message: 'Redirije itilizatè a sou paj MonCash la',
    };
  }

  /**
   * POST /api/v1/payments/moncash/verify
   * Vérifie le statut d'un paiement après retour de la page MonCash.
   */
  @Post('moncash/verify')
  @HttpCode(HttpStatus.OK)
  async verifyMonCash(
    @Headers('authorization') authHeader: string | undefined,
    @Body() dto: VerifyPaymentDto,
  ) {
    const userId = this.extractUserId(authHeader);
    const result = await this.paymentService.verifyAndConfirmPayment(userId, dto);
    return {
      success: result.status === 'PAID',
      data: result,
    };
  }

  /**
   * GET /api/v1/payments/status/:orderId
   * Retourne le statut courant d'un paiement.
   */
  @Get('status/:orderId')
  async getStatus(
    @Headers('authorization') authHeader: string | undefined,
    @Param('orderId') orderId: string,
  ) {
    const userId = this.extractUserId(authHeader);
    const result = await this.paymentService.getPaymentStatus(userId, orderId);
    return {
      success: true,
      data: result,
    };
  }
}
