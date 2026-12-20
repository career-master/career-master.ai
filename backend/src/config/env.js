require('dotenv').config();

/**
 * Environment Configuration
 * Centralized environment variables with validation
 */
const env = {
  // Server
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: process.env.PORT || 3000,

  // MongoDB
  // Local MongoDB: mongodb://localhost:27017/careermaster
  // MongoDB Atlas: mongodb+srv://username:password@cluster0.xxxxx.mongodb.net/dbname?appName=...
  // No fallback in production: a missing URI must stop startup, never silently use a dev DB.
  MONGODB_URI:
    process.env.MONGODB_URI ||
    (process.env.NODE_ENV === 'production' ? '' : 'mongodb://localhost:27017/careermaster'),

  // JWT Secrets
  JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET || 'your-access-secret-key-change-in-production',
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || 'your-refresh-secret-key-change-in-production',
  JWT_ACCESS_EXPIRY: process.env.JWT_ACCESS_EXPIRY || '15m',
  JWT_ACCESS_EXPIRY_SECONDS: parseInt(process.env.JWT_ACCESS_EXPIRY_SECONDS || '900', 10), // 15 minutes in seconds
  JWT_REFRESH_EXPIRY: process.env.JWT_REFRESH_EXPIRY || '7d',

  // Email Configuration
  // Resend API (preferred - more reliable)
  RESEND_API_KEY: process.env.RESEND_API_KEY || '',
  // SMTP Configuration (fallback)
  SMTP_HOST: process.env.SMTP_HOST || 'smtp.gmail.com',
  SMTP_PORT: process.env.SMTP_PORT || '587',
  SMTP_SECURE: process.env.SMTP_SECURE === 'true' || process.env.SMTP_SECURE === true, // true for 465, false for other ports
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  EMAIL_FROM: process.env.EMAIL_FROM || 'noreply@careermaster.com',
  EMAIL_FROM_NAME: process.env.EMAIL_FROM_NAME || 'Career Master',

  // OTP Configuration
  OTP_EXPIRY_MINUTES: parseInt(process.env.OTP_EXPIRY_MINUTES || '10', 10),

  // Password Hashing
  BCRYPT_ROUNDS: parseInt(process.env.BCRYPT_ROUNDS || '12', 10),

  // Rate Limiting
  RATE_LIMIT_WINDOW_MS: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000', 10), // 15 minutes
  RATE_LIMIT_MAX_REQUESTS: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '100', 10),

  // Profile completion gate (for quizzes / subjects)
  PROFILE_COMPLETION_ENFORCED: process.env.PROFILE_COMPLETION_ENFORCED !== 'false',
  PROFILE_MIN_COMPLETION_PERCENT: parseInt(process.env.PROFILE_MIN_COMPLETION_PERCENT || '70', 10),

  // CORS Configuration
  CORS_ORIGIN: process.env.CORS_ORIGIN || 'http://localhost:3000,http://localhost:3001',

  /** Public frontend URL; certificate QR codes link to `${PUBLIC_APP_URL}/verify-certificate/<number>` */
  PUBLIC_APP_URL: (
    process.env.PUBLIC_APP_URL ||
    process.env.FRONTEND_URL ||
    (process.env.CORS_ORIGIN || 'http://localhost:3000').split(',')[0]
  )
    .trim()
    .replace(/\/+$/, ''),

  // Cloudinary Configuration
  // Get credentials from: https://cloudinary.com/console
  // Example format:
  // CLOUDINARY_CLOUD_NAME=dxyz12345 (alphanumeric, 8-15 chars)
  // CLOUDINARY_API_KEY=123456789012345 (numeric, 15-20 digits)
  // CLOUDINARY_API_SECRET=abcdefghijklmnopqrstuvwxyz123456 (alphanumeric, 30-40 chars)
  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME || '',
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY || '',
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET || '',

  // Google OAuth Configuration
  // Get credentials from: https://console.cloud.google.com/apis/credentials
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',

  /** Optional HTTPS URL to a background image (JPG/PNG) for subject certificates */
  CERTIFICATE_BACKGROUND_URL: process.env.CERTIFICATE_BACKGROUND_URL || '',
  /**
   * Optional absolute path to a landscape certificate template image (JPG/PNG).
   * If unset, bundled `default-certificate-template` is used when no CERTIFICATE_BACKGROUND_URL.
   */
  CERTIFICATE_ACHIEVEMENT_TEMPLATE_PATH: process.env.CERTIFICATE_ACHIEVEMENT_TEMPLATE_PATH || '',
  /**
   * Optional HTTPS URL to the same achievement template (e.g. Cloudinary). Takes precedence over PATH then bundled file.
   */
  CERTIFICATE_ACHIEVEMENT_TEMPLATE_URL: process.env.CERTIFICATE_ACHIEVEMENT_TEMPLATE_URL || ''
};

// Validate required environment variables in production
if (env.NODE_ENV === 'production') {
  const required = [
    'MONGODB_URI',
    'JWT_ACCESS_SECRET',
    'JWT_REFRESH_SECRET'
  ];

  // Email is required - either Resend API key OR SMTP credentials
  const hasEmailConfig = env.RESEND_API_KEY || (env.SMTP_USER && env.SMTP_PASS);
  if (!hasEmailConfig) {
    required.push('RESEND_API_KEY or (SMTP_USER and SMTP_PASS)');
  }

  const missing = required.filter(key => !process.env[key]);

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  // MongoDB must be a real remote database, not a local/dev instance.
  if (!/^mongodb(\+srv)?:\/\//.test(env.MONGODB_URI)) {
    throw new Error('MONGODB_URI must start with mongodb:// or mongodb+srv://');
  }
  if (/^mongodb(\+srv)?:\/\/([^@/]*@)?(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])([:/,]|$)/i.test(env.MONGODB_URI)) {
    throw new Error('MONGODB_URI points at a local host; refusing to start in production.');
  }

  // JWT secrets must be explicit, strong, distinct, and not the shipped placeholders.
  const weak = (v) => v.length < 32 || /change-in-production|your-.*-secret|changeme|secret123/i.test(v);
  for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
    if (weak(env[key])) {
      throw new Error(`${key} must be at least 32 characters and not a placeholder (generate: openssl rand -hex 48)`);
    }
  }
  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different');
  }
}

module.exports = env;
