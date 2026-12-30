import {
  Controller,
  Post,
  Get,
  Param,
  Body,
  Headers,
  Req,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { PaymentService } from './payment.service';
import { InitiatePaymentDto, VerifyPaymentDto } from './dto/payment.dto';
import { HybridAuthGuard } from '../../common/guards/hybrid-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { OrderOwnerGuard } from '../../common/guards/order-owner.guard';
import { RateLimit, RateLimitGuard } from '../../common/guards/rate-limit.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '../../database/entities/user.entity';

/**
 * Contrôleur de paiement MonCash sécurisé :
 * - HybridAuthGuard (JWT signé OU session Supabase vérifiée)
 * - RolesGuard (RBAC)
 * - OrderOwnerGuard (vérifie la propriété de la commande)
 * - RateLimitGuard (anti-spam / anti-brute-force)
 * - Idempotency-Key support
 */
@Controller('api/v1/payments')
@UseGuards(HybridAuthGuard, RolesGuard, RateLimitGuard)
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  @Post('moncash/initiate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(OrderOwnerGuard)
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN, UserRole.DISPATCHER)
  @RateLimit(8, 60)
  async initiateMonCash(
    @Req() req: any,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() dto: InitiatePaymentDto,
  ) {
    const result = await this.paymentService.initiatePayment(
      req.user.id,
      dto,
      idempotencyKey,
      req.verifiedOrder,
    );
    return {
      success: true,
      data: result,
      message: 'Redirije itilizatè a sou paj MonCash la',
    };
  }

  @Post('moncash/verify')
  @HttpCode(HttpStatus.OK)
  @UseGuards(OrderOwnerGuard)
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN, UserRole.DISPATCHER)
  @RateLimit(20, 60)
  async verifyMonCash(
    @Req() req: any,
    @Body() dto: VerifyPaymentDto,
  ) {
    const result = await this.paymentService.verifyAndConfirmPayment(
      req.user.id,
      dto,
      req.verifiedOrder,
    );
    return {
      success: result.status === 'PAID',
      data: result,
    };
  }

  @Get('status/:orderId')
  @UseGuards(OrderOwnerGuard)
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN, UserRole.DISPATCHER, UserRole.FINANCE)
  @RateLimit(30, 60)
  async getStatus(
    @Req() req: any,
    @Param('orderId') orderId: string,
  ) {
    const result = await this.paymentService.getPaymentStatus(req.user.id, orderId);
    return {
      success: true,
      data: result,
    };
  }
}
