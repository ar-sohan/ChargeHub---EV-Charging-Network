/**
 * What the payments module needs from a card/wallet gateway. The sandbox
 * implements it today; a production provider (SSLCommerz, Stripe, bKash
 * tokenized checkout) is a new class behind the same token, with no changes to
 * booking or payment logic.
 */
export interface PaymentGateway {
  readonly name: string;

  createCheckout(input: {
    paymentId: string;
    reference: string;
    amount: number;
    currency: string;
    description: string;
    customerEmail: string;
    returnUrl: string;
  }): Promise<{ sessionId: string; checkoutUrl: string; expiresAt: Date }>;

  refund(input: {
    gatewayTxnId: string;
    amount: number;
    reason: string;
  }): Promise<{ refundId: string }>;

  /** Throws when the signature or timestamp is invalid. */
  parseWebhook(
    rawBody: Buffer,
    signatureHeader: string | undefined,
  ): GatewayEvent;
}

export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');

export type GatewayEvent =
  | {
      id: string;
      type: 'payment.succeeded';
      data: {
        sessionId: string;
        txnId: string;
        amount: number;
        instrument: string;
      };
    }
  | {
      id: string;
      type: 'payment.failed';
      data: { sessionId: string; reason: string };
    };
