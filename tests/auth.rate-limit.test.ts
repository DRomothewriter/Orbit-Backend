import request from 'supertest';

jest.mock('../src/app/auth/auth.controller', () => ({
	login: jest.fn((_req, res) => res.status(200).json({ ok: true })),
	signup: jest.fn((_req, res) => res.status(201).json({ ok: true })),
	verifyEmail: jest.fn((_req, res) => res.status(200).json({ ok: true })),
	verifyEmailByLink: jest.fn((_req, res) => res.status(200).json({ ok: true })),
	forgotPassword: jest.fn((_req, res) => res.status(200).json({ ok: true })),
	resetPassword: jest.fn((_req, res) => res.status(200).json({ ok: true })),
	resendVerificationCode: jest.fn((_req, res) => res.status(200).json({ ok: true })),
	google: jest.fn((_req, res) => res.status(200).json({ ok: true })),
}));

jest.mock('../src/services/mediasoup.service', () => ({
	mediasoupService: {
		initialize: jest.fn(),
		getRouterRtpCapabilities: jest.fn(),
	},
}));

describe('Auth Endpoint Rate Limiting (Security Mitigation 1)', () => {
	const originalEnableFlag = process.env.ENABLE_RATE_LIMIT_IN_TEST;

	beforeAll(() => {
		process.env.ENABLE_RATE_LIMIT_IN_TEST = 'true';
	});

	afterAll(() => {
		if (originalEnableFlag === undefined) {
			delete process.env.ENABLE_RATE_LIMIT_IN_TEST;
		} else {
			process.env.ENABLE_RATE_LIMIT_IN_TEST = originalEnableFlag;
		}
	});

	it('enables trust proxy on Express app so client IPs behind Nginx are respected', async () => {
		const { app } = await import('../src/index');
		expect(app.get('trust proxy')).toBe(1);
	});

	it('enforces strict rate limiting on POST /auth/login after 5 requests per IP', async () => {
		const { app } = await import('../src/index');
		const ip = '198.51.100.10';

		for (let i = 0; i < 5; i++) {
			const res = await request(app)
				.post('/auth/login')
				.set('X-Forwarded-For', ip)
				.send({ email: 'user@orbit.com', password: 'wrong' });
			expect(res.status).toBe(200);
			expect(res.headers['ratelimit-limit']).toBe('5');
		}

		const blocked = await request(app)
			.post('/auth/login')
			.set('X-Forwarded-For', ip)
			.send({ email: 'user@orbit.com', password: 'wrong' });

		expect(blocked.status).toBe(429);
		expect(blocked.body).toHaveProperty('error');
		expect(blocked.headers['retry-after']).toBeDefined();

		// A different IP should still be allowed
		const otherIpRes = await request(app)
			.post('/auth/login')
			.set('X-Forwarded-For', '198.51.100.11')
			.send({ email: 'user@orbit.com', password: 'wrong' });
		expect(otherIpRes.status).toBe(200);
	});

	it('enforces strict rate limiting on POST /auth/signup after 5 requests per IP', async () => {
		const { app } = await import('../src/index');
		const ip = '198.51.100.20';

		for (let i = 0; i < 5; i++) {
			const res = await request(app)
				.post('/auth/signup')
				.set('X-Forwarded-For', ip)
				.send({ username: 'alice', email: 'alice@orbit.com', password: 'Password1!' });
			expect(res.status).toBe(201);
			expect(res.headers['ratelimit-limit']).toBe('5');
		}

		const blocked = await request(app)
			.post('/auth/signup')
			.set('X-Forwarded-For', ip)
			.send({ username: 'alice', email: 'alice@orbit.com', password: 'Password1!' });

		expect(blocked.status).toBe(429);
		expect(blocked.body).toHaveProperty('error');
	});

	it('enforces independent strict rate limiting on POST /auth/forgot-password and POST /auth/reset-password', async () => {
		const { app } = await import('../src/index');
		const ip = '198.51.100.30';

		for (let i = 0; i < 5; i++) {
			const res = await request(app)
				.post('/auth/forgot-password')
				.set('X-Forwarded-For', ip)
				.send({ email: 'alice@orbit.com' });
			expect(res.status).toBe(200);
		}

		const blockedForgot = await request(app)
			.post('/auth/forgot-password')
			.set('X-Forwarded-For', ip)
			.send({ email: 'alice@orbit.com' });

		expect(blockedForgot.status).toBe(429);
		expect(blockedForgot.body).toHaveProperty('error');

		// /reset-password has its own independent 5-request budget
		for (let i = 0; i < 5; i++) {
			const res = await request(app)
				.post('/auth/reset-password')
				.set('X-Forwarded-For', ip)
				.send({ token: 'tok', newPassword: 'NewPassword1!' });
			expect(res.status).toBe(200);
		}

		const blockedReset = await request(app)
			.post('/auth/reset-password')
			.set('X-Forwarded-For', ip)
			.send({ token: 'tok', newPassword: 'NewPassword1!' });

		expect(blockedReset.status).toBe(429);
		expect(blockedReset.body).toHaveProperty('error');
	});
});
