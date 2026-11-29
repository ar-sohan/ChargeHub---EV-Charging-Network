// Isolated test environment: its own database and Redis db index.
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.DB_NAME = process.env.TEST_DB_NAME ?? 'chargehub_test';
process.env.REDIS_URL =
  process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1';
process.env.JWT_ACCESS_SECRET = 'e2e-access-secret-that-is-long-enough-123';
process.env.SANDBOX_WEBHOOK_SECRET = 'e2e-sandbox-webhook-secret-0123456789';
process.env.API_PUBLIC_URL = ''; // deliver webhooks in-process
process.env.MERCHANT_BKASH_NUMBER = '01700000000';
process.env.SWAGGER_ENABLED = 'false';
