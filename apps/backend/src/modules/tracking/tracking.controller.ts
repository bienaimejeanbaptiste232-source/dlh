import { Controller, Get, Param, Req, UseGuards } from '@nestjs/common';
import { TrackingService } from './tracking.service';
import { HybridAuthGuard } from '../../common/guards/hybrid-auth.guard';
import { OrderOwnerGuard } from '../../common/guards/order-owner.guard';

@Controller('tracking')
export class TrackingController {
  constructor(private readonly trackingService: TrackingService) {}

  /**
   * Consulter l'état complet de suivi d'une livraison (route, ETA, position en direct)
   */
  @UseGuards(HybridAuthGuard, OrderOwnerGuard)
  @Get('delivery/:orderId')
  async getDeliveryTracking(@Param('orderId') orderId: string, @Req() req: any) {
    const userId = req.user?.id || 'guest';
    const userRole = req.user?.role || 'CUSTOMER';
    return this.trackingService.getOrderTrackingState(orderId, userId, userRole);
  }
}
