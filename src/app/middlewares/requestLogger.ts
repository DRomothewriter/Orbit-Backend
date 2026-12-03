import { NextFunction, Request, Response } from 'express';
import { logApiRequest } from '../../services/activityLogger.service';

export const requestLogger = (req: Request, res: Response, next: NextFunction): void => {
	const start = Date.now();
	const forwardedFor = req.headers['x-forwarded-for'];
	const clientIp = Array.isArray(forwardedFor)
		? forwardedFor[0]
		: forwardedFor || req.ip || req.socket?.remoteAddress || '127.0.0.1';

	res.on('finish', () => {
		const durationMs = Date.now() - start;
		void logApiRequest({
			method: req.method,
			path: req.originalUrl?.split('?')[0] || req.path || '/',
			statusCode: res.statusCode,
			ip: clientIp,
			durationMs,
		});
	});

	next();
};
