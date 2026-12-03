import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';

interface HttpErrorLike extends Error {
	status?: number;
	statusCode?: number;
	type?: string;
	body?: unknown;
}

const isJsonSyntaxError = (err: HttpErrorLike): boolean =>
	err.type === 'entity.parse.failed' ||
	(err instanceof SyntaxError && (err.status === 400 || err.statusCode === 400) && 'body' in err);

export const notFoundHandler = (_req: Request, res: Response): Response => {
	const errorId = crypto.randomUUID();
	return res.status(404).json({
		error: 'Resource not found',
		errorId,
	});
};

export const globalErrorHandler = (
	err: HttpErrorLike,
	req: Request,
	res: Response,
	next: NextFunction
): Response | void => {
	if (res.headersSent) {
		return next(err);
	}

	const errorId = crypto.randomUUID();

	console.error('[ErrorHandler]', {
		errorId,
		method: req.method,
		path: req.originalUrl,
		name: err?.name,
		type: err?.type,
		message: err?.message,
		stack: err?.stack,
	});

	if (isJsonSyntaxError(err)) {
		return res.status(400).json({
			error: 'Invalid JSON payload',
			errorId,
		});
	}

	if (err?.type === 'entity.too.large' || err?.status === 413 || err?.statusCode === 413) {
		return res.status(413).json({
			error: 'Payload too large',
			errorId,
		});
	}

	return res.status(500).json({
		error: 'Internal server error',
		errorId,
	});
};
