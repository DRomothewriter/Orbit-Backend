import fs from 'fs';
import path from 'path';
import geoip from 'geoip-lite';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

export interface IpLocation {
	ip: string;
	country: string;
	city: string;
	lat: number;
	lon: number;
}

export interface UserActionLogEntry {
	action: string;
	actor: string;
	target?: string;
	message: string;
	metadata?: Record<string, string | number | boolean | undefined>;
	timestamp?: Date;
}

export interface ApiRequestLogEntry {
	method: string;
	path: string;
	statusCode: number;
	ip: string;
	durationMs: number;
	timestamp?: Date;
}

const sanitizeLogValue = (value: unknown): string =>
	String(value ?? '')
		.replace(/[\r\n\t]+/g, ' ')
		.trim();

export const getActivityLogFilePath = (): string => {
	if (process.env.ACTIVITY_LOG_FILE) {
		return path.resolve(process.env.ACTIVITY_LOG_FILE);
	}
	return path.resolve(process.cwd(), 'logs', 'activity.txt');
};

export const normalizeIp = (rawIp: string | undefined): string => {
	if (!rawIp) return '127.0.0.1';
	const first = rawIp.split(',')[0]?.trim() || '127.0.0.1';
	return first.replace(/^::ffff:/, '');
};

const isPrivateOrLocalIp = (ip: string): boolean =>
	ip === '127.0.0.1' ||
	ip === '::1' ||
	ip === 'localhost' ||
	ip.startsWith('10.') ||
	ip.startsWith('192.168.') ||
	/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip);

export const resolveIpLocation = (rawIp: string | undefined): IpLocation => {
	const ip = normalizeIp(rawIp);
	if (isPrivateOrLocalIp(ip)) {
		return { ip, country: 'LOCAL', city: 'Local', lat: 0, lon: 0 };
	}

	const lookup = geoip.lookup(ip);
	if (!lookup) {
		return { ip, country: 'UNKNOWN', city: 'Unknown', lat: 0, lon: 0 };
	}

	const [lat, lon] = Array.isArray(lookup.ll) && lookup.ll.length === 2 ? lookup.ll : [0, 0];
	return {
		ip,
		country: lookup.country || 'UNKNOWN',
		city: lookup.city || 'Unknown',
		lat,
		lon,
	};
};

const appendLogLine = async (line: string): Promise<void> => {
	if (process.env.NODE_ENV === 'test' && !process.env.ACTIVITY_LOG_FILE) {
		return;
	}
	try {
		const filePath = getActivityLogFilePath();
		const dir = path.dirname(filePath);
		if (!fs.existsSync(dir)) {
			fs.mkdirSync(dir, { recursive: true });
		}
		await fs.promises.appendFile(filePath, `${line}\n`, 'utf-8');
	} catch (err) {
		console.error('Error writing activity log file:', err);
	}
};

const pushToLoki = async (
	labels: Record<string, string>,
	line: string,
	timestamp: Date
): Promise<void> => {
	const lokiUrl = process.env.LOKI_PUSH_URL;
	if (!lokiUrl || typeof fetch !== 'function') {
		return;
	}

	try {
		const nsTimestamp = `${BigInt(timestamp.getTime()) * 1000000n}`;
		const body = JSON.stringify({
			streams: [
				{
					stream: labels,
					values: [[nsTimestamp, line]],
				},
			],
		});

		const headers: Record<string, string> = {
			'Content-Type': 'application/json',
		};
		if (process.env.LOKI_AUTH_HEADER) {
			headers.Authorization = process.env.LOKI_AUTH_HEADER;
		}

		const response = await fetch(lokiUrl, {
			method: 'POST',
			headers,
			body,
		});
		if (!response.ok) {
			console.error(`Error pushing activity log to Loki: HTTP ${response.status}`);
		}
	} catch (err) {
		console.error('Error pushing activity log to Loki:', err);
	}
};

export const logUserAction = async (entry: UserActionLogEntry): Promise<string> => {
	const timestamp = entry.timestamp ?? new Date();
	const iso = timestamp.toISOString();
	const hour = String(timestamp.getUTCHours()).padStart(2, '0');
	const action = sanitizeLogValue(entry.action) || 'unknown';
	const actor = sanitizeLogValue(entry.actor) || 'anonymous';
	const target = entry.target ? sanitizeLogValue(entry.target) : '';
	const message = sanitizeLogValue(entry.message);

	const metaPairs = entry.metadata
		? Object.entries(entry.metadata)
				.filter(([, v]) => v !== undefined)
				.map(([k, v]) => `${sanitizeLogValue(k)}=${sanitizeLogValue(v)}`)
				.join(' ')
		: '';

	const line = `[${iso}] [USER_ACTION] ${message}${metaPairs ? ` (${metaPairs})` : ''}`;

	await appendLogLine(line);
	await pushToLoki(
		{
			app: 'orbit-backend',
			log_type: 'user_action',
			action,
			actor,
			...(target ? { target } : {}),
			hour,
		},
		line,
		timestamp
	);

	return line;
};

export const logApiRequest = async (entry: ApiRequestLogEntry): Promise<string> => {
	const timestamp = entry.timestamp ?? new Date();
	const iso = timestamp.toISOString();
	const hour = String(timestamp.getUTCHours()).padStart(2, '0');
	const geo = resolveIpLocation(entry.ip);
	const method = sanitizeLogValue(entry.method);
	const reqPath = sanitizeLogValue(entry.path);
	const status = String(entry.statusCode);
	const durationMs = Math.max(0, Math.round(entry.durationMs));

	const line =
		`[${iso}] [API_REQUEST] method=${method} path=${reqPath} status=${status} ` +
		`durationMs=${durationMs} ip=${geo.ip} country=${geo.country} city="${sanitizeLogValue(geo.city)}" ` +
		`lat=${geo.lat} lon=${geo.lon} hour=${hour}`;

	await appendLogLine(line);
	await pushToLoki(
		{
			app: 'orbit-backend',
			log_type: 'api_request',
			method,
			status,
			country: geo.country,
			city: sanitizeLogValue(geo.city),
			hour,
		},
		line,
		timestamp
	);

	return line;
};

export const exportActivityLogToS3 = async (): Promise<{ bucket: string; key: string }> => {
	const bucket = process.env.LOG_S3_BUCKET;
	if (!bucket) {
		throw new Error('LOG_S3_BUCKET is not configured');
	}

	const filePath = getActivityLogFilePath();
	const content = fs.existsSync(filePath)
		? await fs.promises.readFile(filePath, 'utf-8')
		: '';

	const client = new S3Client({
		region: process.env.S3_REGION || 'us-east-2',
		...(process.env.S3_ACCESS_KEY && process.env.S3_SECRET_KEY
			? {
					credentials: {
						accessKeyId: process.env.S3_ACCESS_KEY,
						secretAccessKey: process.env.S3_SECRET_KEY,
					},
				}
			: {}),
	});

	const key = `logs/orbit-activity-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`;
	await client.send(
		new PutObjectCommand({
			Bucket: bucket,
			Key: key,
			Body: content,
			ContentType: 'text/plain; charset=utf-8',
		})
	);

	return { bucket, key };
};
