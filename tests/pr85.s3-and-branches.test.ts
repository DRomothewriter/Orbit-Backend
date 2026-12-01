import path from 'path';

const mockS3Send = jest.fn();

jest.mock('@aws-sdk/client-s3', () => ({
	S3Client: jest.fn().mockImplementation(() => ({
		send: (...args: any[]) => mockS3Send(...args),
	})),
	DeleteObjectCommand: jest.fn().mockImplementation((params) => ({ params })),
}));

describe('s3 middleware full branch coverage', () => {
	const originalEnv = { ...process.env };

	afterEach(() => {
		process.env = { ...originalEnv };
		jest.resetModules();
		jest.clearAllMocks();
	});

	it('covers isS3Configured across production, configured credentials, and placeholders', () => {
		process.env.NODE_ENV = 'production';
		jest.isolateModules(() => {
			const s3Mod = require('../src/app/middlewares/s3');
			expect(s3Mod.isS3Configured()).toBe(true);
		});

		process.env.NODE_ENV = 'test';
		process.env.AWS_REGION = 'us-east-2';
		process.env.S3_ACCESS_KEY = 'real-access-key';
		process.env.S3_SECRET_KEY = 'real-secret-key';
		jest.isolateModules(() => {
			const s3Mod = require('../src/app/middlewares/s3');
			expect(s3Mod.isS3Configured()).toBe(true);
		});

		process.env.NODE_ENV = 'test';
		process.env.AWS_REGION = 'tu_region';
		process.env.S3_ACCESS_KEY = 'tu_access';
		process.env.S3_SECRET_KEY = 'tu_secret';
		jest.isolateModules(() => {
			const s3Mod = require('../src/app/middlewares/s3');
			expect(s3Mod.isS3Configured()).toBe(false);
		});
	});

	it('covers uploadS3 fileFilter, localDiskStorage destination/filename, resolveUploadedFileUrl and resolveUploadedFileKey', () => {
		process.env.NODE_ENV = 'test';
		process.env.AWS_REGION = '';
		process.env.S3_REGION = '';
		process.env.S3_ACCESS_KEY = '';
		process.env.S3_SECRET_KEY = '';

		jest.isolateModules(() => {
			const isolatedFs = require('fs');
			const s3Mod = require('../src/app/middlewares/s3');
			const upload: any = s3Mod.uploadS3;

			// fileFilter valid vs invalid
			const cbValid = jest.fn();
			upload.fileFilter({} as any, { originalname: 'photo.PNG', mimetype: 'image/png' } as any, cbValid);
			expect(cbValid).toHaveBeenCalledWith(null, true);

			const cbInvalidMime = jest.fn();
			upload.fileFilter({} as any, { originalname: 'doc.png', mimetype: 'text/plain' } as any, cbInvalidMime);
			expect(cbInvalidMime).toHaveBeenCalledWith(null, false);

			const cbInvalidExt = jest.fn();
			upload.fileFilter({} as any, { originalname: 'script.svg', mimetype: 'image/svg+xml' } as any, cbInvalidExt);
			expect(cbInvalidExt).toHaveBeenCalledWith(null, false);

			// localDiskStorage destination (creates dir when missing, handles error)
			isolatedFs.existsSync.mockReturnValueOnce(false);
			isolatedFs.mkdirSync.mockClear();
			const cbDestOk = jest.fn();
			upload.storage.getDestination({} as any, {} as any, cbDestOk);
			expect(isolatedFs.mkdirSync).toHaveBeenCalled();
			expect(cbDestOk).toHaveBeenCalledWith(null, expect.stringContaining('uploads'));

			isolatedFs.existsSync.mockImplementationOnce(() => {
				throw new Error('fs error');
			});
			const cbDestErr = jest.fn();
			upload.storage.getDestination({} as any, {} as any, cbDestErr);
			expect(cbDestErr).toHaveBeenCalledWith(expect.any(Error), expect.any(String));

			// localDiskStorage filename sanitization (non-ASCII + path traversal)
			const cbFilename = jest.fn();
			upload.storage.getFilename({} as any, { originalname: '../café foto.jpg' } as any, cbFilename);
			expect(cbFilename).toHaveBeenCalledWith(null, expect.stringMatching(/^[0-9a-f-]+_caf_ foto\.jpg$/));

			// resolveUploadedFileUrl (S3 location, host header, fallback localhost, missing filename)
			expect(
				s3Mod.resolveUploadedFileUrl({ get: () => 'api.orbit.local', protocol: 'https' } as any, {
					location: 'https://bucket.s3.amazonaws.com/img.png',
				} as any)
			).toBe('https://bucket.s3.amazonaws.com/img.png');

			expect(
				s3Mod.resolveUploadedFileUrl({ get: () => 'api.orbit.local', protocol: 'https' } as any, {
					filename: 'a b.png',
				} as any)
			).toBe('https://api.orbit.local/uploads/a%20b.png');

			expect(
				s3Mod.resolveUploadedFileUrl({ get: () => undefined, protocol: 'http' } as any, {
					filename: 'pic.png',
				} as any)
			).toMatch(/^http:\/\/localhost:\d+\/uploads\/pic\.png$/);

			// resolveUploadedFileKey
			expect(s3Mod.resolveUploadedFileKey({ key: 's3-key.png', filename: 'local.png' } as any)).toBe('s3-key.png');
			expect(s3Mod.resolveUploadedFileKey({ filename: 'local.png' } as any)).toBe('local.png');
			expect(s3Mod.resolveUploadedFileKey({} as any)).toBe('');
		});
	});

	it('covers s3Storage metadata and key callbacks when S3 is configured', () => {
		process.env.NODE_ENV = 'production';
		jest.isolateModules(() => {
			const s3Mod = require('../src/app/middlewares/s3');
			const storage: any = s3Mod.uploadS3.storage;
			const fileObj = { fieldname: 'image', originalname: '../foto_ñ.png', mimetype: 'image/png' };

			const cbMeta = jest.fn();
			storage.getMetadata({} as any, fileObj, cbMeta);
			expect(cbMeta).toHaveBeenCalledWith(
				null,
				expect.objectContaining({
					fieldName: 'image',
					mimetype: 'image/png',
				})
			);

			const cbKey = jest.fn();
			storage.getKey({} as any, { originalname: 'avatar.jpg' }, cbKey);
			expect(cbKey).toHaveBeenCalledWith(null, expect.stringMatching(/^[0-9a-f-]+_avatar\.jpg$/));
		});
	});

	it('covers deleteImageFromS3 in S3 mode and local mode (including unlink and path guards)', async () => {
		// S3 mode
		process.env.NODE_ENV = 'production';
		process.env.S3_MEDIA_BUCKET_NAME = 'orbit-test-bucket';
		await new Promise<void>((resolve, reject) => {
			jest.isolateModules(async () => {
				try {
					const s3Mod = require('../src/app/middlewares/s3');
					mockS3Send.mockResolvedValueOnce({});
					await s3Mod.deleteImageFromS3('https://orbit-test-bucket.s3.amazonaws.com/avatar.png');
					expect(mockS3Send).toHaveBeenCalledTimes(1);

					// Non-S3 URL should not call S3 send
					await s3Mod.deleteImageFromS3('https://evil.example.com/avatar.png');
					expect(mockS3Send).toHaveBeenCalledTimes(1);

					// Raw key in S3 mode
					mockS3Send.mockResolvedValueOnce({});
					await s3Mod.deleteImageFromS3('raw-key.png');
					expect(mockS3Send).toHaveBeenCalledTimes(2);
					resolve();
				} catch (err) {
					reject(err);
				}
			});
		});

		// Local mode
		process.env.NODE_ENV = 'test';
		process.env.AWS_REGION = '';
		process.env.S3_ACCESS_KEY = '';
		process.env.S3_SECRET_KEY = '';
		await new Promise<void>((resolve, reject) => {
			jest.isolateModules(async () => {
				try {
					const isolatedFs = require('fs');
					const s3Mod = require('../src/app/middlewares/s3');
					isolatedFs.existsSync.mockReturnValueOnce(true);
					const unlinkSpy = jest.spyOn(isolatedFs, 'unlinkSync').mockImplementationOnce(() => undefined);

					await s3Mod.deleteImageFromS3('valid-local-file.png');
					expect(unlinkSpy).toHaveBeenCalledWith(
						path.resolve(process.cwd(), 'uploads', 'valid-local-file.png')
					);

					// Traversal or empty rejected
					await s3Mod.deleteImageFromS3('../secret.txt');
					await s3Mod.deleteImageFromS3('sub/file.png');
					await s3Mod.deleteImageFromS3('');
					expect(unlinkSpy).toHaveBeenCalledTimes(1);

					unlinkSpy.mockRestore();
					resolve();
				} catch (err) {
					reject(err);
				}
			});
		});
	});
});
