import { Request, Response } from 'express';
import { adminAuthService } from './adminAuth.service';
import { ApiResponse } from '../../core/response/apiResponse';
import { env } from '../../config/env';
import { z } from 'zod';

const adminLoginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

function adminRefreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: env.NODE_ENV === 'production' ? ('none' as const) : ('lax' as const),
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: `${env.API_PREFIX}/auth/admin`,
  };
}

function adminRefreshClearCookieOptions() {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: env.NODE_ENV === 'production' ? ('none' as const) : ('lax' as const),
    path: `${env.API_PREFIX}/auth/admin`,
  };
}

function isTrustedAdminOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  const normalizedOrigin = origin.replace(/\/+$/, '');
  const configuredOrigins = (env.CORS_ORIGINS || '')
    .split(',')
    .map((value) => value.trim().replace(/\/+$/, ''))
    .filter((value) => value && value !== '*');
  return (
    configuredOrigins.includes(normalizedOrigin) ||
    normalizedOrigin === 'https://kings-taxi.vercel.app' ||
    /^https:\/\/kings-taxi([a-zA-Z0-9_-]*)\.vercel\.app$/.test(normalizedOrigin) ||
    (env.NODE_ENV !== 'production' && /^http:\/\/localhost(:\d+)?$/.test(normalizedOrigin))
  );
}

function getAdminRefreshCookie(req: Request): string | undefined {
  const match = req.headers.cookie?.match(/(?:^|;\s*)kt_admin_refresh_token=([^;]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : undefined;
}

export class AdminAuthController {
  public static async login(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = adminLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      ApiResponse.error(res, 'INVALID_CREDENTIALS', 'Invalid email or password.', 401);
      return;
    }

    try {
      const ipAddress = req.ip || (req.headers['x-forwarded-for'] as string);
      const userAgent = req.headers['user-agent'];

      const result = await adminAuthService.login({
        email: parsed.data.email,
        password: parsed.data.password,
        ipAddress,
        userAgent,
      });

      res.cookie('kt_admin_refresh_token', result.refreshToken, adminRefreshCookieOptions());
      const { refreshToken: _refreshToken, ...clientResult } = result;
      ApiResponse.success(res, clientResult, 'Administrator authenticated successfully');
    } catch (err: any) {
      const unavailable = err?.statusCode === 503;
      ApiResponse.error(
        res,
        unavailable ? 'SERVICE_UNAVAILABLE' : 'INVALID_CREDENTIALS',
        unavailable ? 'Authentication service is temporarily unavailable.' : 'Invalid email or password.',
        unavailable ? 503 : 401
      );
    }
  }

  public static async forgotPassword(req: Request, res: Response) {
    try {
      const { email } = req.body;
      if (!email) {
        ApiResponse.badRequest(res, 'Administrator email address is required.');
        return;
      }

      const ipAddress = req.ip || (req.headers['x-forwarded-for'] as string);
      const userAgent = req.headers['user-agent'];

      const result = await adminAuthService.initiatePasswordReset({
        email,
        ipAddress,
        userAgent,
      });

      ApiResponse.success(res, result, result.message);
    } catch (err: any) {
      ApiResponse.error(res, 'RECOVERY_ERROR', err.message || 'Unable to process password reset request', err.statusCode || 400);
    }
  }

  public static async resendResetOtp(req: Request, res: Response) {
    try {
      const { email } = req.body;
      if (!email) {
        ApiResponse.badRequest(res, 'Administrator email address is required.');
        return;
      }

      const ipAddress = req.ip || (req.headers['x-forwarded-for'] as string);
      const userAgent = req.headers['user-agent'];

      const result = await adminAuthService.resendPasswordResetOtp({
        email,
        ipAddress,
        userAgent,
      });

      ApiResponse.success(res, result, result.message);
    } catch (err: any) {
      ApiResponse.error(res, 'RECOVERY_ERROR', err.message || 'Unable to resend verification code', err.statusCode || 400);
    }
  }

  public static async verifyResetOtp(req: Request, res: Response) {
    try {
      const { email, otp } = req.body;
      if (!email || !otp) {
        ApiResponse.badRequest(res, 'Administrator email and 6-digit OTP code are required.');
        return;
      }

      const ipAddress = req.ip || (req.headers['x-forwarded-for'] as string);
      const userAgent = req.headers['user-agent'];

      const result = await adminAuthService.verifyPasswordResetOtp({
        email,
        otp,
        ipAddress,
        userAgent,
      });

      ApiResponse.success(res, result, result.message);
    } catch (err: any) {
      ApiResponse.error(res, 'VERIFICATION_ERROR', err.message || 'Verification failed', err.statusCode || 400);
    }
  }

  public static async resetPassword(req: Request, res: Response) {
    try {
      const { email, resetToken, newPassword } = req.body;
      if (!email || !resetToken || !newPassword) {
        ApiResponse.badRequest(res, 'Email, reset authorization token, and new password are required.');
        return;
      }

      const ipAddress = req.ip || (req.headers['x-forwarded-for'] as string);
      const userAgent = req.headers['user-agent'];

      const result = await adminAuthService.resetPasswordWithToken({
        email,
        resetToken,
        newPassword,
        ipAddress,
        userAgent,
      });

      ApiResponse.success(res, result, result.message);
    } catch (err: any) {
      ApiResponse.error(res, 'RESET_ERROR', err.message || 'Password reset failed', err.statusCode || 400);
    }
  }

  public static async changePassword(req: Request, res: Response) {
    try {
      const adminId = req.user?.sub;
      if (!adminId) {
        ApiResponse.unauthorized(res, 'Unauthorized administrator session.');
        return;
      }

      const { currentPassword, newPassword } = req.body;
      if (!currentPassword || !newPassword) {
        ApiResponse.badRequest(res, 'Current password and new password are required.');
        return;
      }

      const ipAddress = req.ip || (req.headers['x-forwarded-for'] as string);
      const userAgent = req.headers['user-agent'];

      const result = await adminAuthService.changePassword({
        adminId,
        currentPassword,
        newPassword,
        ipAddress,
        userAgent,
      });

      ApiResponse.success(res, result, result.message);
    } catch (err: any) {
      ApiResponse.badRequest(res, err.message || 'Unable to update password');
    }
  }

  public static async getCurrentAdmin(req: Request, res: Response) {
    try {
      const adminId = req.user?.sub;
      if (!adminId) {
        ApiResponse.unauthorized(res, 'Unauthorized administrator session.');
        return;
      }

      const profile = await adminAuthService.getProfile(adminId);
      ApiResponse.success(res, profile, 'Administrator profile retrieved successfully');
    } catch (err: any) {
      ApiResponse.notFound(res, err.message || 'Administrator profile not found');
    }
  }

  public static async refreshToken(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const cookieToken = getAdminRefreshCookie(req);
      if (cookieToken && !isTrustedAdminOrigin(req.headers.origin)) {
        ApiResponse.error(res, 'FORBIDDEN', 'Untrusted request origin.', 403);
        return;
      }
      const rawRefreshToken = req.body?.refreshToken || cookieToken;

      if (!rawRefreshToken) {
        ApiResponse.error(res, 'INVALID_REFRESH_TOKEN', 'Refresh token is required', 401);
        return;
      }

      const ipAddress = req.ip || (req.headers['x-forwarded-for'] as string);
      const userAgent = req.headers['user-agent'];

      const result = await adminAuthService.refreshToken(rawRefreshToken, ipAddress, userAgent);

      res.cookie('kt_admin_refresh_token', result.refreshToken, adminRefreshCookieOptions());
      const { refreshToken: _refreshToken, ...clientResult } = result;
      ApiResponse.success(res, clientResult, 'Token refreshed successfully');
    } catch (err: any) {
      ApiResponse.error(
        res,
        err.code || 'REFRESH_ERROR',
        err.message || 'Token refresh failed',
        err.statusCode || 401
      );
    }
  }

  public static async logout(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const cookieToken = getAdminRefreshCookie(req);
      if (cookieToken && !isTrustedAdminOrigin(req.headers.origin)) {
        res.clearCookie('kt_admin_refresh_token', adminRefreshClearCookieOptions());
        ApiResponse.error(res, 'FORBIDDEN', 'Untrusted request origin.', 403);
        return;
      }
      const rawRefreshToken = req.body?.refreshToken || cookieToken;
      const adminId = req.user?.sub;
      await adminAuthService.logout(rawRefreshToken, adminId);
      res.clearCookie('kt_admin_refresh_token', adminRefreshClearCookieOptions());
      ApiResponse.success(res, { loggedOut: true }, 'Administrator session terminated successfully');
    } catch {
      res.clearCookie('kt_admin_refresh_token', adminRefreshClearCookieOptions());
      ApiResponse.error(
        res,
        'SERVICE_UNAVAILABLE',
        'The administrator session could not be revoked. Please retry.',
        503
      );
    }
  }
}
