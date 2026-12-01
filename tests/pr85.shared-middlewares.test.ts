import fs from 'fs';
import path from 'path';
import { Request, Response, NextFunction } from 'express';

// Mock @aws-sdk/client-s3 before importing s3.ts
const mockS3Send = jest.fn();
jest.mock('@aws-sdk/client-s3', () => ({
	S3Client: jest.fn().mockImplementation(() => ({ send: mockS3Send })),
	DeleteObjectCommand: jest.fn().mockImplementation((params) => ({ params })),
}));

jest.mock('../src/app/groups/groupMember.model', () => ({
	__esModule: true,
	default: {
		findOne: jest.fn(),
	},
}));

jest.mock('../src/app/communities/communityMember.model', () => ({
	__esModule: true,
	default: {
		findOne: jest.fn(),
	},
}));

const mockNotificationSave = jest.fn();
const MockNotification: any = jest.fn().mockImplementation((data: any) => ({
	...data,
	_id: '507f1f77bcf86cd799439099',
	save: mockNotificationSave,
}));
MockNotification.find = jest.fn();
MockNotification.updateMany = jest.fn();
MockNotification.findOneAndDelete = jest.fn();

jest.mock('../src/app/notifications/notification.model', () => ({
	__esModule: true,
	default: MockNotification,
	NotificationType: {
		MESSAGE: 'MESSAGE',
	},
}));

import {
	ASTRONOMICAL_DEFAULT_AVATARS,
	getRandomAstronomicalAvatar,
	getShuffledAstronomicalAvatars,
	isDefaultAstronomicalAvatar,
	isGoogleHostedAvatar,
} from '../src/app/shared/defaultAvatars';
import {
	isS3Configured,
	resolveUploadedFileUrl,
	extractS3Key,
	resolveUploadedFileKey,
	deleteImageFromS3,
} from '../src/app/middlewares/s3';
import GroupMember from '../src/app/groups/groupMember.model';
import CommunityMember from '../src/app/communities/communityMember.model';
import { isGroupMember } from '../src/app/middlewares/isGroupMember';
import { isCommunityAdmin } from '../src/app/middlewares/isCommunityAdmin';
import {
	createNotification,
	getAllMyNotifications,
	deleteNotification,
} from '../src/app/notifications/notification.controller';

const createMockRes = () =>
	({
		status: jest.fn().mockReturnThis(),
		json: jest.fn().mockReturnThis(),
	} as unknown as Response);

describe('PR #85 - defaultAvatars, s3, middlewares & notifications', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	describe('defaultAvatars', () => {
		it('should return random and shuffled astronomical avatars', () => {
			const avatar = getRandomAstronomicalAvatar();
			expect(ASTRONOMICAL_DEFAULT_AVATARS).toContain(avatar);
			expect(isDefaultAstronomicalAvatar(avatar)).toBe(true);
			expect(isDefaultAstronomicalAvatar('https://example.com/a.png')).toBe(false);
			expect(isDefaultAstronomicalAvatar(null)).toBe(false);

			const shuffled = getShuffledAstronomicalAvatars();
			expect(shuffled).toHaveLength(ASTRONOMICAL_DEFAULT_AVATARS.length);
			expect(new Set(shuffled).size).toBe(ASTRONOMICAL_DEFAULT_AVATARS.length);
		});

		it('isGoogleHostedAvatar should only accept https googleusercontent.com hosts', () => {
			expect(isGoogleHostedAvatar('https://lh3.googleusercontent.com/a/avatar')).toBe(true);
			expect(isGoogleHostedAvatar('https://googleusercontent.com/avatar')).toBe(true);
			expect(isGoogleHostedAvatar('http://lh3.googleusercontent.com/a/avatar')).toBe(false);
			expect(isGoogleHostedAvatar('https://evil.com/googleusercontent.com/a')).toBe(false);
			expect(isGoogleHostedAvatar('not-a-url')).toBe(false);
			expect(isGoogleHostedAvatar(null)).toBe(false);
		});
	});

	describe('s3 middleware helpers', () => {
		it('resolveUploadedFileUrl should return s3 location or local uploads URL', () => {
			const req = {
				protocol: 'http',
				get: jest.fn().mockReturnValue('localhost:3000'),
			} as unknown as Request;

			expect(
				resolveUploadedFileUrl(req, {
					location: 'https://server-class-bucket.s3.amazonaws.com/pic.png',
				} as any)
			).toBe('https://server-class-bucket.s3.amazonaws.com/pic.png');

			expect(
				resolveUploadedFileUrl(req, {
					filename: 'uuid_test photo.png',
				} as any)
			).toBe('http://localhost:3000/uploads/uuid_test%20photo.png');
		});

		it('resolveUploadedFileKey should prefer key over filename', () => {
			expect(resolveUploadedFileKey({ key: 's3-key.png', filename: 'local.png' } as any)).toBe(
				's3-key.png'
			);
			expect(resolveUploadedFileKey({ filename: 'local.png' } as any)).toBe('local.png');
		});

		it('extractS3Key should validate S3/bucket hostnames strictly', () => {
			expect(extractS3Key('')).toBeNull();
			expect(extractS3Key('local-file.png')).toBe('local-file.png');
			expect(extractS3Key('https://server-class-bucket.s3.us-east-2.amazonaws.com/abc%201.png')).toBe(
				'abc 1.png'
			);
			expect(extractS3Key('https://evil.com/amazonaws.com/abc.png')).toBeNull();
			expect(extractS3Key('https://[invalid-url')).toBeNull();
		});

		it('deleteImageFromS3 should safely delete local files and reject path traversal', async () => {
			const uploadsDir = path.resolve(process.cwd(), 'uploads');
			const existsSpy = jest.spyOn(fs, 'existsSync').mockReturnValue(true);
			const unlinkSpy = jest.spyOn(fs, 'unlinkSync').mockImplementation(() => undefined);

			await deleteImageFromS3('');
			await deleteImageFromS3('../secret.txt');
			await deleteImageFromS3('sub/file.png');
			expect(unlinkSpy).not.toHaveBeenCalled();

			if (!isS3Configured()) {
				await deleteImageFromS3('valid-image.png');
				expect(unlinkSpy).toHaveBeenCalledWith(path.resolve(uploadsDir, 'valid-image.png'));
			}

			existsSpy.mockRestore();
			unlinkSpy.mockRestore();
		});
	});

	describe('isGroupMember & isCommunityAdmin', () => {
		it('isGroupMember should allow valid member and cleanup file on rejection/error', async () => {
			const next = jest.fn() as NextFunction;
			const validGroupId = '507f1f77bcf86cd799439011';
			const unlinkSpy = jest.spyOn(fs, 'unlinkSync').mockImplementation(() => undefined);
			jest.spyOn(fs, 'existsSync').mockReturnValue(false);

			// Invalid groupId with uploaded file
			const resBad = createMockRes();
			await isGroupMember(
				{
					user: { id: 'u1' },
					params: {},
					body: { groupId: 'bad-id' },
					file: { filename: 'temp.png' },
				} as any,
				resBad,
				next
			);
			expect(resBad.status).toHaveBeenCalledWith(400);

			// Not found
			(GroupMember.findOne as jest.Mock).mockResolvedValueOnce(null);
			const resNotFound = createMockRes();
			await isGroupMember(
				{ user: { id: 'u1' }, params: { groupId: validGroupId }, body: {} } as any,
				resNotFound,
				next
			);
			expect(resNotFound.status).toHaveBeenCalledWith(404);

			// Valid member
			(GroupMember.findOne as jest.Mock).mockResolvedValueOnce({ _id: 'm1' });
			await isGroupMember(
				{ user: { id: 'u1' }, params: { groupId: validGroupId }, body: {} } as any,
				createMockRes(),
				next
			);
			expect(next).toHaveBeenCalledTimes(1);

			// DB error
			(GroupMember.findOne as jest.Mock).mockRejectedValueOnce(new Error('DB fail'));
			const resErr = createMockRes();
			await isGroupMember(
				{ user: { id: 'u1' }, params: { groupId: validGroupId }, body: {} } as any,
				resErr,
				next
			);
			expect(resErr.status).toHaveBeenCalledWith(500);
			unlinkSpy.mockRestore();
		});

		it('isCommunityAdmin should enforce admin role and handle errors', async () => {
			const next = jest.fn() as NextFunction;
			const cid = '507f1f77bcf86cd799439021';

			(CommunityMember.findOne as jest.Mock).mockResolvedValueOnce(null);
			const res404 = createMockRes();
			await isCommunityAdmin({ user: { id: 'u1' }, params: { communityId: cid } } as any, res404, next);
			expect(res404.status).toHaveBeenCalledWith(404);

			(CommunityMember.findOne as jest.Mock).mockResolvedValueOnce({ role: 'member' });
			const res403 = createMockRes();
			await isCommunityAdmin({ user: { id: 'u1' }, params: { communityId: cid } } as any, res403, next);
			expect(res403.status).toHaveBeenCalledWith(403);

			(CommunityMember.findOne as jest.Mock).mockResolvedValueOnce({ role: 'admin' });
			await isCommunityAdmin({ user: { id: 'u1' }, params: { communityId: cid } } as any, createMockRes(), next);
			expect(next).toHaveBeenCalledTimes(1);

			(CommunityMember.findOne as jest.Mock).mockRejectedValueOnce(new Error('DB fail'));
			const res500 = createMockRes();
			await isCommunityAdmin({ user: { id: 'u1' }, params: { communityId: cid } } as any, res500, next);
			expect(res500.status).toHaveBeenCalledWith(500);
		});
	});

	describe('notification.controller', () => {
		it('should handle createNotification, getAllMyNotifications, and deleteNotification', async () => {
			mockNotificationSave.mockResolvedValueOnce(true);
			const resCreate = createMockRes();
			await createNotification(
				{ body: { receiverId: 'u1', messageId: 'm1' } } as any,
				resCreate
			);
			expect(resCreate.status).toHaveBeenCalledWith(201);

			MockNotification.find.mockResolvedValueOnce([{ _id: 'n1' }]);
			const resList = createMockRes();
			await getAllMyNotifications({ user: { id: 'u1' } } as any, resList);
			expect(resList.status).toHaveBeenCalledWith(200);

			// Invalid notificationId
			const resBad = createMockRes();
			await deleteNotification(
				{ user: { id: 'u1' }, params: { notificationId: 'bad-id' } } as any,
				resBad
			);
			expect(resBad.status).toHaveBeenCalledWith(400);

			// Not found
			MockNotification.findOneAndDelete.mockResolvedValueOnce(null);
			const res404 = createMockRes();
			await deleteNotification(
				{
					user: { id: 'u1' },
					params: { notificationId: '507f1f77bcf86cd799439031' },
				} as any,
				res404
			);
			expect(res404.status).toHaveBeenCalledWith(404);

			// Deleted
			MockNotification.findOneAndDelete.mockResolvedValueOnce({ _id: 'n1' });
			const res200 = createMockRes();
			await deleteNotification(
				{
					user: { id: 'u1' },
					params: { notificationId: '507f1f77bcf86cd799439031' },
				} as any,
				res200
			);
			expect(res200.status).toHaveBeenCalledWith(200);
		});
	});
});
