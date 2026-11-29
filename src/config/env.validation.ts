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
});

export interface Env {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  LOG_LEVEL: string;
  CORS_ORIGINS: string;
  FRONTEND_URL: string;
  TRUST_PROXY: number;
  SWAGGER_ENABLED: boolean;
}
