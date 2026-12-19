import { Injectable, Logger, HttpException, HttpStatus } from '@nestjs/common';
import * as https from 'https';

export interface MoncashInitResult {
  paymentToken: string;
  redirectUrl: string;
  tokenExpiresAt: string;
  mode: 'sandbox' | 'production';
}

export interface MoncashPaymentDetails {
  reference?: string;
  transaction_id?: string;
  cost?: number;
  message?: string;
  payer?: string;
}

@Injectable()
export class MoncashService {
  private readonly logger = new Logger(MoncashService.name);

  private cachedToken: string | null = null;
  private tokenExpiresAt = 0;

  private get isProduction(): boolean {
    const explicit = (process.env.MONCASH_MODE || process.env.MONCASH_ENV || '').toLowerCase();
    if (explicit === 'production') return true;
    if (explicit === 'sandbox') return false;
    if (process.env.MONCASH_CLIENT_ID === '2b689e2271e4f5911c431023b26eebd6') return false;
    return process.env.NODE_ENV === 'production';
  }

  get mode(): 'sandbox' | 'production' {
    return this.isProduction ? 'production' : 'sandbox';
  }

  private get apiHost(): string {
    return this.isProduction
      ? 'moncashbutton.digicelgroup.com'
      : 'sandbox.moncashbutton.digicelgroup.com';
  }

  private get gatewayBase(): string {
    return this.isProduction
      ? 'https://moncashbutton.digicelgroup.com/Moncash-middleware'
      : 'https://sandbox.moncashbutton.digicelgroup.com/Moncash-middleware';
  }

  async getAccessToken(): Promise<string> {
    const now = Date.now();
    if (this.cachedToken && now < this.tokenExpiresAt - 15_000) {
      return this.cachedToken;
    }

    const clientId = process.env.MONCASH_CLIENT_ID;
    const clientSecret = process.env.MONCASH_SECRET;
    if (!clientId || !clientSecret) {
      throw new HttpException(
        'MonCash credentials manquants (MONCASH_CLIENT_ID / MONCASH_SECRET)',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const body = 'grant_type=client_credentials&scope=read%2Cwrite';

    try {
      const res = await this.httpsPost<{ access_token: string; expires_in: number }>(
        this.apiHost,
        '/Api/oauth/token',
        body,
        {
          Authorization: `Basic ${credentials}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
      );

      this.cachedToken = res.access_token;
      this.tokenExpiresAt = now + (res.expires_in || 59) * 1000;
      this.logger.log(`[MonCash:${this.mode}] OAuth token OK (expires_in=${res.expires_in}s)`);
      return this.cachedToken;
    } catch (err: any) {
      this.cachedToken = null;
      this.tokenExpiresAt = 0;
      this.logger.error(`[MonCash:${this.mode}] OAuth failed: ${err?.message || err}`);
      throw new HttpException(
        'Pa ka kontakte sèvè MonCash la kounye a. Tanpri re-eseye.',
        HttpStatus.BAD_GATEWAY,
      );
    }
  }

  async createPayment(orderId: string, amount: number): Promise<MoncashInitResult> {
    if (!amount || amount <= 0) {
      throw new HttpException('Montant invalide pour MonCash', HttpStatus.BAD_REQUEST);
    }

    const token = await this.getAccessToken();
    const cleanOrderId = orderId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || `ORD${Date.now()}`;
    const payload = JSON.stringify({ orderId: cleanOrderId, amount: Math.round(amount) });

    try {
      const res = await this.httpsPost<{
        mode?: string;
        payment_token?: { token: string; expired: string };
      }>(
        this.apiHost,
        '/Api/v1/CreatePayment',
        payload,
        {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
      );

      const paymentToken = res?.payment_token?.token;
      if (!paymentToken) {
        throw new Error('Missing payment_token in MonCash response');
      }

      const redirectUrl = `${this.gatewayBase}/Payment/Redirect?token=${encodeURIComponent(paymentToken)}`;
      this.logger.log(`[MonCash:${this.mode}] Payment created | orderId=${cleanOrderId} | amount=${amount}`);

      return {
        paymentToken,
        redirectUrl,
        tokenExpiresAt: res.payment_token?.expired || '',
        mode: this.mode,
      };
    } catch (err: any) {
      this.logger.error(`[MonCash:${this.mode}] CreatePayment failed: ${err?.message || err}`);
      throw new HttpException(
        'Erè pandan kreyasyon lyen MonCash la.',
        HttpStatus.BAD_GATEWAY,
      );
    }
  }

  async retrieveByOrderId(orderId: string): Promise<{ payment?: MoncashPaymentDetails }> {
    const token = await this.getAccessToken();
    return this.httpsPost(
      this.apiHost,
      '/Api/v1/RetrieveOrderPayment',
      JSON.stringify({ orderId }),
      {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
    );
  }

  async retrieveByTransactionId(transactionId: string): Promise<{ payment?: MoncashPaymentDetails }> {
    const token = await this.getAccessToken();
    return this.httpsPost(
      this.apiHost,
      '/Api/v1/RetrieveTransactionPayment',
      JSON.stringify({ transactionId }),
      {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
    );
  }

  private httpsPost<T>(
    hostname: string,
    path: string,
    body: string,
    headers: Record<string, string>,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const req = https.request(
        {
          hostname,
          port: 443,
          path,
          method: 'POST',
          headers: {
            ...headers,
            'Content-Length': Buffer.byteLength(body),
          },
          timeout: 15_000,
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
              try {
                resolve(JSON.parse(data) as T);
              } catch {
                reject(new Error(`Invalid JSON from MonCash: ${data.slice(0, 200)}`));
              }
            } else {
              reject(new Error(`MonCash HTTP ${res.statusCode}: ${data.slice(0, 300)}`));
            }
          });
        },
      );
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('MonCash request timeout'));
      });
      req.on('error', reject);
      req.write(body);
      req.end();
    });
  }
}
