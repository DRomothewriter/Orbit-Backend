import rateLimit from 'express-rate-limit';

const parsePositiveInt = (value: string | undefined, fallback: number): number => {
	const parsed = Number.parseInt(value ?? '', 10);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const shouldSkipRateLimit = (): boolean =>
	process.env.NODE_ENV === 'test' && process.env.ENABLE_RATE_LIMIT_IN_TEST !== 'true';

export const loginLimiter = rateLimit({
	windowMs: parsePositiveInt(process.env.AUTH_LOGIN_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
	max: parsePositiveInt(process.env.AUTH_LOGIN_RATE_LIMIT_MAX, 5),
	standardHeaders: true,
	legacyHeaders: false,
	skip: shouldSkipRateLimit,
	message: {
		error: 'Too many login attempts from this IP. Please try again later.',
	},
});

export const signupLimiter = rateLimit({
	windowMs: parsePositiveInt(process.env.AUTH_SIGNUP_RATE_LIMIT_WINDOW_MS, 60 * 60 * 1000),
	max: parsePositiveInt(process.env.AUTH_SIGNUP_RATE_LIMIT_MAX, 5),
	standardHeaders: true,
	legacyHeaders: false,
	skip: shouldSkipRateLimit,
	message: {
		error: 'Too many sign up attempts from this IP. Please try again later.',
	},
});

const createPasswordResetLimiter = () =>
	rateLimit({
		windowMs: parsePositiveInt(process.env.AUTH_PASSWORD_RESET_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
		max: parsePositiveInt(process.env.AUTH_PASSWORD_RESET_RATE_LIMIT_MAX, 5),
		standardHeaders: true,
		legacyHeaders: false,
		skip: shouldSkipRateLimit,
		message: {
			error: 'Too many password reset requests from this IP. Please try again later.',
		},
	});

export const forgotPasswordLimiter = createPasswordResetLimiter();
export const resetPasswordLimiter = createPasswordResetLimiter();
