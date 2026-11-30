import { randomUUID } from 'crypto';
import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';

export interface AccessTokenPayload {
  id: string;
  email: string;
  role: string;
}

export interface RefreshTokenPayload {
  id: string;
}

/**
 * Generate a short-lived JWT access token
 * @param payload User ID, email, role
 * @returns Signed JWT string
 */
export const generateAccessToken = (payload: AccessTokenPayload): string => {
  const expiresIn = env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'];
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, { expiresIn });
};

/**
 * Generate a long-lived JWT refresh token
 * @param payload User ID
 * @returns Signed JWT string
 */
export const generateRefreshToken = (payload: RefreshTokenPayload): string => {
  const expiresIn = env.JWT_REFRESH_EXPIRES_IN as SignOptions['expiresIn'];
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, { expiresIn, jwtid: randomUUID() });
};

/**
 * Verify and decode an access token
 * @param token Raw JWT access token
 * @returns Decoded AccessTokenPayload or throws JsonWebTokenError / TokenExpiredError
 */
export const verifyAccessToken = (token: string): AccessTokenPayload => {
  return jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
};

/**
 * Verify and decode a refresh token
 * @param token Raw JWT refresh token
 * @returns Decoded RefreshTokenPayload or throws JsonWebTokenError / TokenExpiredError
 */
export const verifyRefreshToken = (token: string): RefreshTokenPayload => {
  return jwt.verify(token, env.JWT_REFRESH_SECRET) as RefreshTokenPayload;
};

export default {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
};
