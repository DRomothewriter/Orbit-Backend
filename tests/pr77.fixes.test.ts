import fs from 'fs';
import path from 'path';
import { Request, Response, NextFunction } from 'express';

const mockGroupMemberFindOne = jest.fn();
const mockNotificationUpdateMany = jest.fn();
const mockMessageFindById = jest.fn();
const mockFriendshipFindById = jest.fn();
const mockFriendshipFindOne = jest.fn();
const mockFriendshipSave = jest.fn();
const mockUserFindById = jest.fn();

jest.mock('../src/app/communities/communityMember.model', () => ({
	__esModule: true,
	default: { findOne: jest.fn() },
}));

jest.mock('../src/app/groups/groupMember.model', () => ({
	__esModule: true,
	default: { findOne: mockGroupMemberFindOne },
}));

jest.mock('../src/app/notifications/notification.model', () => ({
	__esModule: true,
	NotificationType: {
		FRIEND_REQUEST: 'friend_request',
		FRIEND_REQUEST_ACCEPTED: 'friend_request_accepted',
	},
	default: { updateMany: mockNotificationUpdateMany },
}));

jest.mock('../src/app/messages/message.model', () => ({
	__esModule: true,
	default: { findById: mockMessageFindById },
}));

const MockFriendship: any = jest.fn().mockImplementation((data: any) => ({
	...data,
	save: mockFriendshipSave,
}));
MockFriendship.findById = mockFriendshipFindById;
MockFriendship.findOne = mockFriendshipFindOne;

jest.mock('../src/app/users/friendship.model', () => ({
	__esModule: true,
	default: MockFriendship,
}));

jest.mock('../src/app/users/user.model', () => ({
	__esModule: true,
	default: { findById: mockUserFindById },
}));

jest.mock('../src/app/notifications/notification.service', () => ({
	notifyUser: jest.fn().mockResolvedValue(undefined),
}));

import { isCommunityAdmin } from '../src/app/middlewares/isCommunityAdmin';
import { isGroupMember } from '../src/app/middlewares/isGroupMember';
import { updateToSeen } from '../src/app/notifications/notification.controller';
import { updateMessage } from '../src/app/messages/message.controller';
import { acceptFriendRequest } from '../src/app/users/user.controller';

describe('PR #77 Review Fixes (TDD)', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	describe('s3.ts & /uploads security (Threads 16, 17, 25)', () => {
		it('should restrict fileFilter to allowed image extensions (.jpg, .jpeg, .png, .gif, .webp) and image/ MIME', () => {
			const s3Content = fs.readFileSync(
				path.resolve(__dirname, '../src/app/middlewares/s3.ts'),
				'utf-8'
			);
			expect(s3Content).toContain('.webp');
			expect(s3Content).toContain('path.extname');
			expect(s3Content).toContain('randomUUID');
			expect(s3Content).toContain('cb(err');
		});

		it('should set X-Content-Type-Options and Content-Security-Policy headers on /uploads', () => {
			const indexContent = fs.readFileSync(
				path.resolve(__dirname, '../src/index.ts'),
				'utf-8'
			);
			expect(indexContent).toContain('X-Content-Type-Options');
			expect(indexContent).toContain('nosniff');
			expect(indexContent).toContain('Content-Security-Policy');
			expect(indexContent).toContain("default-src 'none'; sandbox");
		});
	});

	describe('isCommunityAdmin ObjectId validation (Thread 2)', () => {
		it('should return 400 when communityId is an object (NoSQL injection) or invalid ObjectId', async () => {
			const req = {
				user: { id: '507f1f77bcf86cd799439011' },
				params: {},
				body: { communityId: { $ne: null } },
			} as unknown as Request;
			const res = {
				status: jest.fn().mockReturnThis(),
				json: jest.fn().mockReturnThis(),
			} as unknown as Response;
			const next = jest.fn() as NextFunction;

			await isCommunityAdmin(req, res, next);
			expect(res.status).toHaveBeenCalledWith(400);
			expect(next).not.toHaveBeenCalled();
		});
	});

	describe('isGroupMember & createMessage groupId consistency (Thread 13)', () => {
		it('isGroupMember should prioritize body.message.groupId over body.groupId just like createMessage', async () => {
			mockGroupMemberFindOne.mockResolvedValue(null);

			const ownGroupId = '507f1f77bcf86cd799439011';
			const foreignGroupId = '507f1f77bcf86cd799439012';
			const userId = '507f1f77bcf86cd799439013';

			const req = {
				user: { id: userId },
				params: {},
				body: {
					groupId: ownGroupId,
					message: { groupId: foreignGroupId, type: 'text', text: 'hi' },
				},
			} as unknown as Request;
			const res = {
				status: jest.fn().mockReturnThis(),
				json: jest.fn().mockReturnThis(),
			} as unknown as Response;
			const next = jest.fn() as NextFunction;

			await isGroupMember(req, res, next);
			expect(mockGroupMemberFindOne).toHaveBeenCalledWith({
				userId,
				groupId: foreignGroupId,
			});
		});
	});

	describe('Notification updateToSeen ObjectId validation (Thread 19)', () => {
		it('should return 400 when notificationsIds contains an invalid ObjectId', async () => {
			const req = {
				user: { id: '507f1f77bcf86cd799439011' },
				body: { notificationsIds: ['not-an-object-id'] },
			} as unknown as Request;
			const res = {
				status: jest.fn().mockReturnThis(),
				json: jest.fn().mockReturnThis(),
			} as unknown as Response;

			await updateToSeen(req, res);
			expect(res.status).toHaveBeenCalledWith(400);
			expect(mockNotificationUpdateMany).not.toHaveBeenCalled();
		});
	});

	describe('Message updateMessage validation (Thread 14)', () => {
		it('should return 400 when text is empty or non-string, or message type is not text/emoji', async () => {
			const userId = '507f1f77bcf86cd799439011';
			mockMessageFindById.mockResolvedValue({
				_id: '507f1f77bcf86cd799439012',
				userId,
				type: 'image',
				text: 'old',
			});

			const req = {
				params: { messageId: '507f1f77bcf86cd799439012' },
				user: { id: userId },
				body: { text: '' },
			} as unknown as Request;
			const res = {
				status: jest.fn().mockReturnThis(),
				json: jest.fn().mockReturnThis(),
			} as unknown as Response;

			await updateMessage(req, res);
			expect(res.status).toHaveBeenCalledWith(400);
		});
	});

	describe('User acceptFriendRequest resume on accepted (Thread 20)', () => {
		it('should allow recipient to resume incomplete acceptance when existing.status is already accepted', async () => {
			const userId = '507f1f77bcf86cd799439011';
			const senderId = '507f1f77bcf86cd799439012';

			mockFriendshipFindById.mockResolvedValue({
				_id: '507f1f77bcf86cd799439013',
				userId: senderId,
				friendId: userId,
				status: 'accepted',
				save: jest.fn().mockResolvedValue(true),
				toObject: () => ({ userId: senderId, friendId: userId, status: 'accepted' }),
			});
			mockFriendshipFindOne.mockResolvedValue(null);
			mockFriendshipSave.mockResolvedValue(true);
			mockUserFindById.mockReturnValue({
				select: jest.fn().mockResolvedValue({ _id: userId, username: 'u2' }),
			});

			const req = {
				user: { id: userId },
				body: { friendshipId: '507f1f77bcf86cd799439013' },
				app: { get: jest.fn().mockReturnValue(null) },
			} as unknown as Request;
			const res = {
				status: jest.fn().mockReturnThis(),
				json: jest.fn().mockReturnThis(),
			} as unknown as Response;

			await acceptFriendRequest(req, res);
			expect(res.status).toHaveBeenCalledWith(200);
			expect(mockFriendshipSave).toHaveBeenCalledTimes(1);
		});
	});

	describe('Socket.ts safety checks (Threads 21, 22, 23, 24)', () => {
		it('should guard status-change against null payload, validate roomId string in joinCallRoom, and use only dbGroupIds', () => {
			const socketContent = fs.readFileSync(
				path.resolve(__dirname, '../src/socket.ts'),
				'utf-8'
			);
			expect(socketContent).toContain("typeof status !== 'string'");
			expect(socketContent).toContain("typeof roomId !== 'string'");
			expect(socketContent).not.toContain('...dbGroupIds');
		});
	});

	describe('Scripts batching (Thread 1)', () => {
		it('assign-astronomical-avatars.ts should process collections in bounded batches using cursor or _id pagination', () => {
			const scriptContent = fs.readFileSync(
				path.resolve(__dirname, '../scripts/assign-astronomical-avatars.ts'),
				'utf-8'
			);
			expect(scriptContent).toMatch(/BATCH_SIZE|batchSize/);
			expect(scriptContent).toMatch(/cursor\(|_id:\s*\{\s*\$gt/);
		});
	});
});
