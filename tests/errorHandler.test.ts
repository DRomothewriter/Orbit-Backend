import request from 'supertest';
import express from 'express';

jest.mock('../src/services/mediasoup.service', () => ({
	mediasoupService: {
		initialize: jest.fn(),
		getRouterRtpCapabilities: jest.fn(),
	},
}));

describe('OWASP ZAP Application Error Disclosure Mitigation (CWE-550)', () => {
	it('returns sanitized JSON 400 with errorId on malformed JSON to POST /communitys (ZAP payload)', async () => {
		const { app } = await import('../src/index');

		const res = await request(app)
			.post('/communitys')
			.set('Content-Type', 'application/json')
			.send('()("John Doe")');

		expect(res.status).toBe(400);
		expect(res.headers['content-type']).toContain('application/json');
		expect(res.body).toHaveProperty('error', 'Invalid JSON payload');
		expect(res.body).toHaveProperty('errorId');
		expect(typeof res.body.errorId).toBe('string');
		expect(res.text).not.toContain('SyntaxError');
		expect(res.text).not.toContain('Unexpected token');
		expect(res.text).not.toContain('node_modules');
		expect(res.text).not.toContain('<pre>');
	});

	it('returns sanitized JSON 400 with errorId on malformed JSON to POST /groups (ZAP payload)', async () => {
		const { app } = await import('../src/index');

		const res = await request(app)
			.post('/groups')
			.set('Content-Type', 'application/json')
			.send('()("John Doe")');

		expect(res.status).toBe(400);
		expect(res.headers['content-type']).toContain('application/json');
		expect(res.body).toHaveProperty('error', 'Invalid JSON payload');
		expect(res.body).toHaveProperty('errorId');
		expect(res.text).not.toContain('SyntaxError');
		expect(res.text).not.toContain('Unexpected token');
		expect(res.text).not.toContain('node_modules');
	});

	it('returns sanitized JSON 404 with errorId for unknown routes without HTML default error page', async () => {
		const { app } = await import('../src/index');

		const res = await request(app).get('/communitys');

		expect(res.status).toBe(404);
		expect(res.headers['content-type']).toContain('application/json');
		expect(res.body).toHaveProperty('error', 'Resource not found');
		expect(res.body).toHaveProperty('errorId');
		expect(res.text).not.toContain('Cannot GET');
		expect(res.headers['x-powered-by']).toBeUndefined();
	});

	it('masks unhandled internal exceptions with generic 500 JSON and errorId while logging server-side', async () => {
		const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
		const { globalErrorHandler } = await import('../src/app/middlewares/errorHandler');

		const testApp = express();
		testApp.get('/boom', () => {
			throw new Error('Sensitive DB path /var/lib/secret/db.ts failed');
		});
		testApp.use(globalErrorHandler);

		const res = await request(testApp).get('/boom');

		expect(res.status).toBe(500);
		expect(res.body).toHaveProperty('error', 'Internal server error');
		expect(res.body).toHaveProperty('errorId');
		expect(res.text).not.toContain('Sensitive DB path');
		expect(res.text).not.toContain('/var/lib/secret');
		expect(errorSpy).toHaveBeenCalled();

		errorSpy.mockRestore();
	});

	it('preserves 413 Payload Too Large and 415 Unsupported Media Type without exposing details', async () => {
		const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
		const { globalErrorHandler } = await import('../src/app/middlewares/errorHandler');

		const testApp = express();
		testApp.get('/too-large', (_req, _res, next) => {
			next(Object.assign(new Error('request entity too large'), { status: 413, type: 'entity.too.large' }));
		});
		testApp.get('/bad-charset', (_req, _res, next) => {
			next(Object.assign(new Error('unsupported charset'), { status: 415, type: 'charset.unsupported' }));
		});
		testApp.use(globalErrorHandler);

		const res413 = await request(testApp).get('/too-large');
		expect(res413.status).toBe(413);
		expect(res413.body).toHaveProperty('error', 'Payload too large');
		expect(res413.body).toHaveProperty('errorId');

		const res415 = await request(testApp).get('/bad-charset');
		expect(res415.status).toBe(415);
		expect(res415.body).toHaveProperty('error', 'Unsupported media type or charset');
		expect(res415.body).toHaveProperty('errorId');

		errorSpy.mockRestore();
	});
});
