import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import express from 'express';

// Use actual fs for real temporary file assertions in this test suite
jest.unmock('fs');

describe('Activity Logger (.txt + GeoIP + Loki + S3 + Download) (Mitigation 2)', () => {
	let tempDir: string;
	let tempLogFile: string;
	const originalEnv = { ...process.env };

	beforeEach(() => {
		tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-activity-log-'));
		tempLogFile = path.join(tempDir, 'activity.txt');
		process.env.ACTIVITY_LOG_FILE = tempLogFile;
		delete process.env.LOKI_PUSH_URL;
		delete process.env.LOG_S3_BUCKET;
		delete process.env.LOG_EXPORT_TOKEN;
		jest.resetModules();
	});

	afterEach(() => {
		process.env = { ...originalEnv };
		fs.rmSync(tempDir, { recursive: true, force: true });
		jest.restoreAllMocks();
	});

	it('writes user action logs (call started, group created, image sent) to a readable .txt file', async () => {
		const { logUserAction } = await import('../src/services/activityLogger.service');

		await logUserAction({
			action: 'call_started',
			actor: 'ana',
			target: 'Diseño',
			message: 'usuario "ana" inició llamada en grupo "Diseño"',
			metadata: { groupId: '507f1f77bcf86cd799439011' },
		});

		await logUserAction({
			action: 'group_created',
			actor: 'ana',
			target: 'Proyecto Orbit',
			message: 'usuario "ana" creó grupo "Proyecto Orbit"',
			metadata: { groupId: '507f1f77bcf86cd799439012' },
		});

		await logUserAction({
			action: 'image_sent',
			actor: 'ana',
			target: 'Proyecto Orbit',
			message: 'usuario "ana" mandó imagen en grupo "Proyecto Orbit"',
			metadata: { groupId: '507f1f77bcf86cd799439012' },
		});

		const content = fs.readFileSync(tempLogFile, 'utf-8');
		expect(content).toContain('[USER_ACTION]');
		expect(content).toContain('usuario "ana" inició llamada en grupo "Diseño"');
		expect(content).toContain('usuario "ana" creó grupo "Proyecto Orbit"');
		expect(content).toContain('usuario "ana" mandó imagen en grupo "Proyecto Orbit"');
	});

	it('resolves IP geolocation and logs API requests with country, coordinates, and hour of day', async () => {
		const { resolveIpLocation, logApiRequest } = await import('../src/services/activityLogger.service');

		const publicGeo = resolveIpLocation('8.8.8.8');
		expect(publicGeo.country).toBe('US');
		expect(typeof publicGeo.lat).toBe('number');
		expect(typeof publicGeo.lon).toBe('number');

		const localGeo = resolveIpLocation('127.0.0.1');
		expect(localGeo.country).toBe('LOCAL');

		await logApiRequest({
			method: 'POST',
			path: '/groups',
			statusCode: 201,
			ip: '8.8.8.8',
			durationMs: 42,
			timestamp: new Date('2026-12-02T20:15:00.000Z'),
		});

		const content = fs.readFileSync(tempLogFile, 'utf-8');
		expect(content).toContain('[API_REQUEST]');
		expect(content).toContain('method=POST');
		expect(content).toContain('path=/groups');
		expect(content).toContain('status=201');
		expect(content).toContain('country=US');
		expect(content).toContain('hour=20');
	});

	it('pushes structured log streams to Loki when LOKI_PUSH_URL is configured', async () => {
		process.env.LOKI_PUSH_URL = 'http://localhost:3100/loki/api/v1/push';
		const fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 204 });
		(global as any).fetch = fetchMock;

		const { logUserAction } = await import('../src/services/activityLogger.service');

		await logUserAction({
			action: 'group_created',
			actor: 'diego',
			target: 'Backend Team',
			message: 'usuario "diego" creó grupo "Backend Team"',
		});

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, options] = fetchMock.mock.calls[0];
		expect(url).toBe('http://localhost:3100/loki/api/v1/push');
		expect(options.method).toBe('POST');
		const payload = JSON.parse(options.body);
		expect(payload.streams[0].stream).toMatchObject({
			app: 'orbit-backend',
			log_type: 'user_action',
			action: 'group_created',
		});
		expect(payload.streams[0].values[0][1]).toContain('usuario "diego" creó grupo "Backend Team"');
	});

	it('exposes protected download endpoint for the .txt activity log', async () => {
		process.env.LOG_EXPORT_TOKEN = 'super-secret-log-token';
		const { logUserAction } = await import('../src/services/activityLogger.service');
		const { default: logsRouter } = await import('../src/app/logs/logs.routes');

		await logUserAction({
			action: 'group_created',
			actor: 'ana',
			target: 'General',
			message: 'usuario "ana" creó grupo "General"',
		});

		const app = express();
		app.use('/logs', logsRouter);

		const unauthorized = await request(app).get('/logs/activity/download');
		expect(unauthorized.status).toBe(401);

		const authorized = await request(app)
			.get('/logs/activity/download')
			.set('X-Log-Token', 'super-secret-log-token');

		expect(authorized.status).toBe(200);
		expect(authorized.headers['content-type']).toContain('text/plain');
		expect(authorized.headers['content-disposition']).toContain('orbit-activity-logs.txt');
		expect(authorized.text).toContain('usuario "ana" creó grupo "General"');
	});

	it('logs HTTP error when Loki rejects a stream and handles S3 export and 503/500 states', async () => {
		const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
		process.env.LOKI_PUSH_URL = 'http://localhost:3100/loki/api/v1/push';
		process.env.LOKI_AUTH_HEADER = 'Bearer test-loki-token';
		(global as any).fetch = jest.fn().mockResolvedValue({ ok: false, status: 429 });

		const { logUserAction, exportActivityLogToS3 } = await import('../src/services/activityLogger.service');
		await logUserAction({
			action: 'user_login',
			actor: 'ana',
			message: 'usuario "ana" inició sesión',
		});

		expect(errorSpy).toHaveBeenCalledWith('Error pushing activity log to Loki: HTTP 429');
		await expect(exportActivityLogToS3()).rejects.toThrow('LOG_S3_BUCKET is not configured');

		delete process.env.LOG_EXPORT_TOKEN;
		const { default: logsRouter } = await import('../src/app/logs/logs.routes');
		const app = express();
		app.use('/logs', logsRouter);

		const unconfiguredDownload = await request(app).get('/logs/activity/download');
		expect(unconfiguredDownload.status).toBe(503);

		const unconfiguredExport = await request(app).post('/logs/activity/export-s3');
		expect(unconfiguredExport.status).toBe(503);

		process.env.LOG_EXPORT_TOKEN = 'super-secret-log-token';
		const unauthorizedExport = await request(app).post('/logs/activity/export-s3');
		expect(unauthorizedExport.status).toBe(401);

		const failedExport = await request(app)
			.post('/logs/activity/export-s3')
			.set('X-Log-Token', 'super-secret-log-token');
		expect(failedExport.status).toBe(500);

		errorSpy.mockRestore();
	});
});
