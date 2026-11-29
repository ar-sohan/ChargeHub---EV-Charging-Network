import * as Joi from 'joi';

/**
 * Every environment variable the API reads is declared here. The app refuses to
 * boot when a required value is missing or malformed, so misconfiguration shows
 * up at deploy time instead of as a 500 in production.
 */
export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().port().default(3000),
  LOG_LEVEL: Joi.string()
    .valid('fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent')
    .default('info'),

  // Comma-separated list of browser origins allowed to call the API.
  CORS_ORIGINS: Joi.string().default('http://localhost:5000'),
  // Public URL of the web app, used in emails and payment redirects.
  FRONTEND_URL: Joi.string().uri().default('http://localhost:5000'),
  // Number of reverse proxies in front of the app (Render, Nginx...).
  TRUST_PROXY: Joi.number().integer().min(0).default(1),
  SWAGGER_ENABLED: Joi.boolean().default(true),

  // Postgres: DATABASE_URL (Neon, Supabase, Render...) wins over DB_*.
  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .optional(),
  DB_HOST: Joi.string().default('localhost'),
  DB_PORT: Joi.number().port().default(5432),
  DB_USER: Joi.string().default('postgres'),
  DB_PASSWORD: Joi.string().allow('').default(''),
  DB_NAME: Joi.string().default('chargehub'),
  DB_SSL: Joi.boolean().optional(),
  DB_LOGGING: Joi.boolean().default(false),
  DB_RUN_MIGRATIONS: Joi.boolean().default(true),
  DB_POOL_SIZE: Joi.number().integer().min(1).default(10),

  REDIS_URL: Joi.string()
    .uri({ scheme: ['redis', 'rediss'] })
    .default('redis://localhost:6379'),

  // Auth. Generate secrets with: node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_TTL_SECONDS: Joi.number().integer().min(60).max(3600).default(900),
  JWT_REFRESH_TTL_DAYS: Joi.number().integer().min(1).max(90).default(30),
  // Defaults to true in production. Set false only for plain-http local testing.
  COOKIE_SECURE: Joi.boolean().optional(),
  COOKIE_DOMAIN: Joi.string().hostname().optional(),

  // SMTP. Leave MAIL_HOST empty in development to log emails instead of sending.
  MAIL_HOST: Joi.string().allow('').optional(),
  MAIL_PORT: Joi.number().port().default(587),
  MAIL_USER: Joi.string().allow('').optional(),
  MAIL_PASS: Joi.string().allow('').optional(),
  MAIL_FROM: Joi.string().default('ChargeHub <no-reply@chargehub.local>'),

  // Marketplace rules
  BOOKING_HOLD_MINUTES: Joi.number().integer().min(5).max(60).default(15),
  PLATFORM_FEE_PERCENT: Joi.number().min(0).max(50).default(10),

  // Payments (sandbox gateway + manual wallets)
  SANDBOX_WEBHOOK_SECRET: Joi.string().min(24).required(),
  // Public base URL of this API. When set, sandbox webhooks are delivered over
  // HTTP like a real gateway; when empty they are handed over in-process.
  API_PUBLIC_URL: Joi.string().uri().allow('').optional(),
  MERCHANT_BKASH_NUMBER: Joi.string().allow('').optional(),
  MERCHANT_NAGAD_NUMBER: Joi.string().allow('').optional(),
});

export interface Env {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  LOG_LEVEL: string;
  CORS_ORIGINS: string;
  FRONTEND_URL: string;
  TRUST_PROXY: number;
  SWAGGER_ENABLED: boolean;
  DATABASE_URL?: string;
  DB_HOST: string;
  DB_PORT: number;
  DB_USER: string;
  DB_PASSWORD: string;
  DB_NAME: string;
  DB_SSL?: boolean;
  DB_LOGGING: boolean;
  DB_RUN_MIGRATIONS: boolean;
  DB_POOL_SIZE: number;
  REDIS_URL: string;
  JWT_ACCESS_SECRET: string;
  JWT_ACCESS_TTL_SECONDS: number;
  JWT_REFRESH_TTL_DAYS: number;
  COOKIE_SECURE?: boolean;
  COOKIE_DOMAIN?: string;
  MAIL_HOST?: string;
  MAIL_PORT: number;
  MAIL_USER?: string;
  MAIL_PASS?: string;
  MAIL_FROM: string;
  BOOKING_HOLD_MINUTES: number;
  PLATFORM_FEE_PERCENT: number;
  SANDBOX_WEBHOOK_SECRET: string;
  API_PUBLIC_URL?: string;
  MERCHANT_BKASH_NUMBER?: string;
  MERCHANT_NAGAD_NUMBER?: string;
}
