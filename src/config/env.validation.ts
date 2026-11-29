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
}
