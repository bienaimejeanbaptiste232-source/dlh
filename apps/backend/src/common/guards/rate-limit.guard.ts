import {
  Injectable,
  CanActivate,
  ExecutionContext,
  SetMetadata,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

export const RATE_LIMIT_KEY = 'rate_limit_config';

export interface RateLimitConfig {
  limit: number;
  windowSeconds: number;
}

export const RateLimit = (limit = 10, windowSeconds = 60) =>
  SetMetadata(RATE_LIMIT_KEY, { limit, windowSeconds } as RateLimitConfig);

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const cfg = this.reflector.getAllAndOverride<RateLimitConfig>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!cfg) return true;

    const req = context.switchToHttp().getRequest();
    const ip =
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      req.ip ||
      'unknown';
    const userId = req.user?.id || 'anon';
    const route = `${req.method}:${req.route?.path || req.url}`;
    const key = `${route}:${userId}:${ip}`;

    const now = Date.now();
    const windowMs = cfg.windowSeconds * 1000;
    const timestamps = (this.hits.get(key) || []).filter((t) => now - t < windowMs);

    if (timestamps.length >= cfg.limit) {
      throw new HttpException(
        'Twòp rekèt an menm tan. Tanpri tann kèk segonn epi re-eseye.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    timestamps.push(now);
    this.hits.set(key, timestamps);
    return true;
  }
}
