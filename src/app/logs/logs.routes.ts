import crypto from 'crypto';
import fs from 'fs';
import { Request, Response, Router } from 'express';
import {
	exportActivityLogToS3,
	getActivityLogFilePath,
} from '../../services/activityLogger.service';

const router = Router();

const isAuthorizedLogRequest = (req: Request): boolean => {
	const expected = process.env.LOG_EXPORT_TOKEN;
	if (!expected) return false;

	const providedHeader = req.headers['x-log-token'];
	const providedQuery = typeof req.query.token === 'string' ? req.query.token : undefined;
	const provided =
		(typeof providedHeader === 'string' ? providedHeader : undefined) || providedQuery;

	if (!provided) return false;

	const expectedBuf = Buffer.from(expected, 'utf-8');
	const providedBuf = Buffer.from(provided, 'utf-8');
	if (expectedBuf.length !== providedBuf.length) return false;

	return crypto.timingSafeEqual(expectedBuf, providedBuf);
};

router.get('/activity/download', async (req: Request, res: Response) => {
	if (!process.env.LOG_EXPORT_TOKEN) {
		return res.status(503).json({ error: 'Log export is not configured' });
	}
	if (!isAuthorizedLogRequest(req)) {
		return res.status(401).json({ error: 'Unauthorized' });
	}

	const filePath = getActivityLogFilePath();
	const content = fs.existsSync(filePath)
		? await fs.promises.readFile(filePath, 'utf-8')
		: '';

	res.setHeader('Content-Type', 'text/plain; charset=utf-8');
	res.setHeader('Content-Disposition', 'attachment; filename="orbit-activity-logs.txt"');
	return res.status(200).send(content);
});

router.post('/activity/export-s3', async (req: Request, res: Response) => {
	if (!process.env.LOG_EXPORT_TOKEN) {
		return res.status(503).json({ error: 'Log export is not configured' });
	}
	if (!isAuthorizedLogRequest(req)) {
		return res.status(401).json({ error: 'Unauthorized' });
	}

	try {
		const result = await exportActivityLogToS3();
		return res.status(200).json({ exported: true, ...result });
	} catch (err) {
		console.error('Error exporting activity log to S3:', err);
		return res.status(500).json({ error: 'Failed to export activity logs to S3' });
	}
});

export default router;
