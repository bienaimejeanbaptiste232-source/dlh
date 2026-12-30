import { Controller, Post, Body, UseGuards } from '@nestjs/common';
import { PricingService, PriceQuoteInput } from './pricing.service';
import { RateLimit, RateLimitGuard } from '../../common/guards/rate-limit.guard';

@Controller('api/v1/pricing')
export class PricingController {
  constructor(private readonly pricingService: PricingService) {}

  @UseGuards(RateLimitGuard)
  @RateLimit(30, 60)
  @Post('quote')
  async getQuote(@Body() input: PriceQuoteInput) {
    const quote = await this.pricingService.calculateQuote(input);
    return {
      success: true,
      data: quote,
    };
  }
}
