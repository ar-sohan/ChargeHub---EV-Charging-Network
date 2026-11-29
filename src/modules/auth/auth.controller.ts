import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';

import { ACCESS_COOKIE, REFRESH_COOKIE } from './auth.constants';
import { AuthService, ClientInfo, IssuedTokens } from './auth.service';
import {
  AllowPending,
  AuthUser,
  CurrentUser,
  Public,
} from './decorators/auth.decorators';
import {
  ForgotPasswordDto,
  LoginDto,
  RefreshDto,
  RegisterDto,
  ResetPasswordDto,
} from './dto/auth.dto';

const STRICT = { default: { limit: 10, ttl: 60_000 } };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Post('register')
  @Public()
  @Throttle(STRICT)
  @ApiOperation({ summary: 'Sign up as a driver, garage owner or technician' })
  async register(
    @Body() dto: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, tokens } = await this.auth.register(dto, this.client(req));
    return this.respond(req, res, user, tokens);
  }

  @Post('login')
  @Public()
  @HttpCode(200)
  @Throttle(STRICT)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, tokens } = await this.auth.login(dto, this.client(req));
    return this.respond(req, res, user, tokens);
  }

  @Post('refresh')
  @Public()
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Rotate the refresh token and get a new access token',
  })
  async refresh(
    @Body() dto: RefreshDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const raw =
      (req.cookies as Record<string, string>)?.[REFRESH_COOKIE] ??
      dto.refreshToken;
    try {
      const { user, tokens } = await this.auth.refresh(raw, this.client(req));
      return this.respond(req, res, user, tokens);
    } catch (err) {
      this.clearCookies(res);
      throw err;
    }
  }

  @Post('logout')
  @Public()
  @HttpCode(204)
  async logout(
    @Body() dto: RefreshDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.logout(
      (req.cookies as Record<string, string>)?.[REFRESH_COOKIE] ??
        dto.refreshToken,
    );
    this.clearCookies(res);
  }

  @Post('logout-all')
  @AllowPending()
  @HttpCode(204)
  @ApiOperation({ summary: 'Sign out on every device' })
  async logoutAll(
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.logoutEverywhere(user.id);
    this.clearCookies(res);
  }

  @Post('forgot-password')
  @Public()
  @HttpCode(202)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async forgot(@Body() dto: ForgotPasswordDto) {
    await this.auth.forgotPassword(dto.email);
    return {
      message: 'If that email is registered, a reset link is on its way.',
    };
  }

  @Post('reset-password')
  @Public()
  @HttpCode(204)
  @Throttle(STRICT)
  async reset(@Body() dto: ResetPasswordDto) {
    await this.auth.resetPassword(dto);
  }

  @Get('socket-ticket')
  @AllowPending()
  @ApiOperation({
    summary: 'One-minute token for connecting to the realtime socket',
  })
  async socketTicket(@CurrentUser() user: AuthUser) {
    return { ticket: await this.auth.socketTicket(user.id) };
  }

  // ---- helpers ----

  private client(req: Request): ClientInfo {
    return { ip: req.ip, userAgent: req.headers['user-agent'] };
  }

  private cookieBase(): CookieOptions {
    const secure =
      this.config.get<boolean>('COOKIE_SECURE') ??
      this.config.get('NODE_ENV') === 'production';
    return {
      httpOnly: true,
      secure,
      sameSite: 'lax',
      domain: this.config.get<string>('COOKIE_DOMAIN') || undefined,
    };
  }

  private respond(
    req: Request,
    res: Response,
    user: unknown,
    tokens: IssuedTokens,
  ) {
    const base = this.cookieBase();
    res.cookie(ACCESS_COOKIE, tokens.accessToken, {
      ...base,
      path: '/',
      maxAge: tokens.accessExpiresIn * 1000,
    });
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
      ...base,
      path: '/api/v1/auth',
      expires: tokens.refreshExpiresAt,
    });
    // Browsers only ever see httpOnly cookies, so injected scripts can't read tokens.
    // Native/mobile clients opt in to receiving them with `X-Auth-Mode: token`.
    if (req.headers['x-auth-mode'] === 'token') {
      return {
        user,
        accessToken: tokens.accessToken,
        expiresIn: tokens.accessExpiresIn,
        refreshToken: tokens.refreshToken,
      };
    }
    return { user, expiresIn: tokens.accessExpiresIn };
  }

  private clearCookies(res: Response) {
    const base = this.cookieBase();
    res.clearCookie(ACCESS_COOKIE, { ...base, path: '/' });
    res.clearCookie(REFRESH_COOKIE, { ...base, path: '/api/v1/auth' });
  }
}
