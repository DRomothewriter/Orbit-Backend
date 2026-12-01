import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';

// --- Mocks for assign-astronomical-avatars ---
const mockConnect = jest.fn().mockResolvedValue(undefined);
const mockDisconnect = jest.fn().mockResolvedValue(undefined);

const makeBatchModel = () => ({
	find: jest.fn(),
	bulkWrite: jest.fn().mockResolvedValue({ ok: 1 }),
});
const MockUserScript = makeBatchModel();
const MockGroupScript = makeBatchModel();
const MockCommunityScript = makeBatchModel();

jest.mock('../src/app/users/user.model', () => ({
	__esModule: true,
	default: Object.assign(jest.fn(), MockUserScript, {
		findById: jest.fn(),
		findByIdAndUpdate: jest.fn(),
	}),
}));

jest.mock('../src/app/groups/group.model', () => ({
	__esModule: true,
	default: Object.assign(jest.fn(), MockGroupScript, {
		findById: jest.fn(),
		findByIdAndUpdate: jest.fn(),
		findByIdAndDelete: jest.fn(),
	}),
}));

jest.mock('../src/app/communities/community.model', () => ({
	__esModule: true,
	default: Object.assign(jest.fn(), MockCommunityScript, {
		findById: jest.fn(),
		findByIdAndUpdate: jest.fn(),
		findByIdAndDelete: jest.fn(),
	}),
}));

jest.mock('../src/app/groups/groupMember.model', () => ({
	__esModule: true,
	default: {
		find: jest.fn(),
		findOne: jest.fn(),
		findOneAndUpdate: jest.fn(),
		findByIdAndDelete: jest.fn(),
		deleteMany: jest.fn(),
	},
}));

jest.mock('../src/app/communities/communityMember.model', () => ({
	__esModule: true,
	default: {
		find: jest.fn(),
		findOne: jest.fn(),
		findOneAndDelete: jest.fn(),
		deleteMany: jest.fn(),
	},
}));

jest.mock('../src/app/messages/message.model', () => ({
	__esModule: true,
	default: {
		find: jest.fn(),
		findById: jest.fn(),
		findByIdAndUpdate: jest.fn(),
		findByIdAndDelete: jest.fn(),
	},
}));

jest.mock('../src/app/messages/reaction.model', () => ({
	__esModule: true,
	default: {
		findById: jest.fn(),
		findByIdAndDelete: jest.fn(),
	},
}));

jest.mock('../src/app/users/friendship.model', () => ({
	__esModule: true,
	default: {
		findById: jest.fn(),
		findByIdAndDelete: jest.fn(),
		findOne: jest.fn(),
		findOneAndDelete: jest.fn(),
	},
}));

jest.mock('../src/app/middlewares/s3', () => ({
	deleteImageFromS3: jest.fn().mockResolvedValue(undefined),
	resolveUploadedFileKey: jest.fn(() => 'k.png'),
	resolveUploadedFileUrl: jest.fn(() => 'https://cdn.orbit/k.png'),
}));

jest.mock('../src/socket', () => ({
	connectedSockets: [],
}));

import { authMiddleware } from '../src/app/middlewares/auth';
import {
	createDeckPicker,
	processInBatches,
	assignAstronomicalAvatars,
} from '../scripts/assign-astronomical-avatars';
import {
	getAllMyGroups,
	markGroupAsRead,
	changeGroupInfo,
	editGroupImg,
	deleteGroupMember,
	createGroup,
} from '../src/app/groups/group.controller';
import {
	getGroupMessages,
	createImageMessage,
	updateMessage,
	deleteMessage,
	deleteReaction,
} from '../src/app/messages/message.controller';
import {
	createCommunity,
	addCommunityMembers,
	deleteCommunity,
	deleteCommunityMember,
} from '../src/app/communities/community.controller';
import {
	deleteFriendship,
	editProfileImg,
	sendFriendRequest,
	acceptFriendRequest,
} from '../src/app/users/user.controller';
import User from '../src/app/users/user.model';
import Group from '../src/app/groups/group.model';
import Community from '../src/app/communities/community.model';
import GroupMember from '../src/app/groups/groupMember.model';
import CommunityMember from '../src/app/communities/communityMember.model';
import Message from '../src/app/messages/message.model';
import Reaction from '../src/app/messages/reaction.model';
import Friendship from '../src/app/users/friendship.model';

const createMockRes = () =>
	({
		status: jest.fn().mockReturnThis(),
		json: jest.fn().mockReturnThis(),
	} as unknown as Response);

describe('PR #85 - Extra Coverage (authMiddleware, script, error branches)', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	describe('authMiddleware', () => {
		it('should validate JWT, reject invalid payload/token, and attach normalized user', () => {
			process.env.JWT_SECRET = 'test-secret';
			const next = jest.fn() as NextFunction;
			const uid = '507f1f77bcf86cd799439001';

			// Missing token after Bearer
			const resNoTok = createMockRes();
			authMiddleware({ headers: { authorization: 'Bearer' } } as any, resNoTok, next);
			expect(resNoTok.status).toHaveBeenCalledWith(401);

			// Invalid token
			const resBadJwt = createMockRes();
			authMiddleware({ headers: { authorization: 'Bearer invalid.jwt.token' } } as any, resBadJwt, next);
			expect(resBadJwt.status).toHaveBeenCalledWith(401);

			// Invalid ObjectId in payload
			const badPayloadToken = jwt.sign({ id: 'not-an-objectid', email: 'a@b.com' }, 'test-secret');
			const resBadId = createMockRes();
			authMiddleware({ headers: { authorization: `Bearer ${badPayloadToken}` } } as any, resBadId, next);
			expect(resBadId.status).toHaveBeenCalledWith(401);

			// Valid payload
			const validToken = jwt.sign({ id: uid, email: 'a@b.com' }, 'test-secret');
			const reqValid: any = { headers: { authorization: `Bearer ${validToken}` } };
			authMiddleware(reqValid, createMockRes(), next);
			expect(reqValid.user).toEqual({ id: uid, email: 'a@b.com' });
			expect(next).toHaveBeenCalledTimes(1);
		});
	});

	describe('assign-astronomical-avatars script', () => {
		it('createDeckPicker, processInBatches and assignAstronomicalAvatars should update eligible docs in batches', async () => {
			const pick = createDeckPicker();
			const picked = new Set<string>();
			for (let i = 0; i < 25; i++) picked.add(pick());
			expect(picked.size).toBe(24);

			const id1 = '507f1f77bcf86cd799439099';
			const mockModel: any = {
				find: jest
					.fn()
					.mockReturnValueOnce({
						sort: jest.fn().mockReturnValue({
							limit: jest.fn().mockReturnValue({
								lean: jest.fn().mockResolvedValue([{ _id: id1 }]),
							}),
						}),
					})
					.mockReturnValueOnce({
						sort: jest.fn().mockReturnValue({
							limit: jest.fn().mockReturnValue({
								lean: jest.fn().mockResolvedValue([]),
							}),
						}),
					}),
				bulkWrite: jest.fn().mockResolvedValue({ ok: 1 }),
			};

			const count = await processInBatches(mockModel, 'profileImgUrl', pick);
			expect(count).toBe(1);
			expect(mockModel.bulkWrite).toHaveBeenCalledTimes(1);

			// Test assignAstronomicalAvatars end-to-end with mocked mongoose.connect
			const origConnect = (mongoose as any).connect;
			const origDisconnect = (mongoose as any).disconnect;
			(mongoose as any).connect = mockConnect;
			(mongoose as any).disconnect = mockDisconnect;
			process.env.MONGO_URI = 'mongodb://localhost:27017/orbit';

			const emptyChain = {
				sort: jest.fn().mockReturnValue({
					limit: jest.fn().mockReturnValue({
						lean: jest.fn().mockResolvedValue([]),
					}),
				}),
			};
			(User.find as jest.Mock).mockReturnValue(emptyChain);
			(Group.find as jest.Mock).mockReturnValue(emptyChain);
			(Community.find as jest.Mock).mockReturnValue(emptyChain);

			try {
				await assignAstronomicalAvatars();
				expect(mockConnect).toHaveBeenCalled();
				expect(mockDisconnect).toHaveBeenCalled();
			} finally {
				(mongoose as any).connect = origConnect;
				(mongoose as any).disconnect = origDisconnect;
			}
		});
	});

	describe('Error & validation branches across controllers', () => {
		const uid = '507f1f77bcf86cd799439001';
		const gid = '507f1f77bcf86cd799439011';
		const cid = '507f1f77bcf86cd799439021';

		it('group.controller validation and error branches', async () => {
			(GroupMember.find as jest.Mock).mockRejectedValueOnce(new Error('DB'));
			const resMy = createMockRes();
			await getAllMyGroups({ user: { id: uid } } as any, resMy);
			expect(resMy.status).toHaveBeenCalledWith(500);

			const resReadBad = createMockRes();
			await markGroupAsRead({ user: { id: uid }, params: { groupId: 'bad' } } as any, resReadBad);
			expect(resReadBad.status).toHaveBeenCalledWith(400);

			(GroupMember.findOneAndUpdate as jest.Mock).mockResolvedValueOnce(null);
			const resRead404 = createMockRes();
			await markGroupAsRead({ user: { id: uid }, params: { groupId: gid } } as any, resRead404);
			expect(resRead404.status).toHaveBeenCalledWith(404);

			const resInfoBadId = createMockRes();
			await changeGroupInfo({ body: { groupId: 'bad', topic: 'T' } } as any, resInfoBadId);
			expect(resInfoBadId.status).toHaveBeenCalledWith(400);

			const resInfoBadTopic = createMockRes();
			await changeGroupInfo({ body: { groupId: gid, topic: '   ' } } as any, resInfoBadTopic);
			expect(resInfoBadTopic.status).toHaveBeenCalledWith(400);

			const resImgBad = createMockRes();
			await editGroupImg({ params: { groupId: 'bad' } } as any, resImgBad);
			expect(resImgBad.status).toHaveBeenCalledWith(400);

			const resImgNoFile = createMockRes();
			await editGroupImg({ params: { groupId: gid } } as any, resImgNoFile);
			expect(resImgNoFile.status).toHaveBeenCalledWith(400);

			const resDelMemBad = createMockRes();
			await deleteGroupMember({ params: { groupMemberId: 'bad' } } as any, resDelMemBad);
			expect(resDelMemBad.status).toHaveBeenCalledWith(400);

			// createGroup invalid communityId & non-member 403
			const resGrpBadCid = createMockRes();
			await createGroup(
				{ user: { id: uid }, body: { group: { topic: 'T', communityId: 'bad' } }, app: { get: () => null } } as any,
				resGrpBadCid
			);
			expect(resGrpBadCid.status).toHaveBeenCalledWith(400);

			(CommunityMember.findOne as jest.Mock).mockResolvedValueOnce(null);
			const resGrp403 = createMockRes();
			await createGroup(
				{ user: { id: uid }, body: { group: { topic: 'T', communityId: cid } }, app: { get: () => null } } as any,
				resGrp403
			);
			expect(resGrp403.status).toHaveBeenCalledWith(403);
		});

		it('message.controller validation and error branches', async () => {
			const resMsgsBad = createMockRes();
			await getGroupMessages({ user: { id: uid }, params: { groupId: 'bad' }, query: {} } as any, resMsgsBad);
			expect(resMsgsBad.status).toHaveBeenCalledWith(400);

			const resImgBad = createMockRes();
			await createImageMessage(
				{ user: { id: uid }, body: { groupId: 'bad' }, file: { filename: 'a.png' }, app: { get: () => null } } as any,
				resImgBad
			);
			expect(resImgBad.status).toHaveBeenCalledWith(400);

			(Message.findById as jest.Mock).mockResolvedValueOnce(null);
			const resUpd404 = createMockRes();
			await updateMessage({ user: { id: uid }, params: { messageId: gid }, body: { text: 'hi' } } as any, resUpd404);
			expect(resUpd404.status).toHaveBeenCalledWith(404);

			(Message.findById as jest.Mock).mockResolvedValueOnce({ userId: 'other', type: 'text' });
			const resUpd403 = createMockRes();
			await updateMessage({ user: { id: uid }, params: { messageId: gid }, body: { text: 'hi' } } as any, resUpd403);
			expect(resUpd403.status).toHaveBeenCalledWith(403);

			(Message.findById as jest.Mock).mockResolvedValueOnce(null);
			const resDel404 = createMockRes();
			await deleteMessage({ user: { id: uid }, params: { messageId: gid } } as any, resDel404);
			expect(resDel404.status).toHaveBeenCalledWith(404);

			(Message.findById as jest.Mock).mockResolvedValueOnce({ userId: 'other' });
			const resDel403 = createMockRes();
			await deleteMessage({ user: { id: uid }, params: { messageId: gid } } as any, resDel403);
			expect(resDel403.status).toHaveBeenCalledWith(403);

			const resReactBad = createMockRes();
			await deleteReaction({ user: { id: uid }, params: { reactionId: 'bad' } } as any, resReactBad);
			expect(resReactBad.status).toHaveBeenCalledWith(400);

			(Reaction.findById as jest.Mock).mockResolvedValueOnce(null);
			const resReact404 = createMockRes();
			await deleteReaction({ user: { id: uid }, params: { reactionId: gid } } as any, resReact404);
			expect(resReact404.status).toHaveBeenCalledWith(404);

			(Reaction.findById as jest.Mock).mockResolvedValueOnce({ userId: 'other' });
			const resReact403 = createMockRes();
			await deleteReaction({ user: { id: uid }, params: { reactionId: gid } } as any, resReact403);
			expect(resReact403.status).toHaveBeenCalledWith(403);
		});

		it('community.controller and user.controller validation and error branches', async () => {
			const resCommBad = createMockRes();
			await createCommunity({ user: { id: uid }, body: { community: { communityName: '   ' } } } as any, resCommBad);
			expect(resCommBad.status).toHaveBeenCalledWith(400);

			const resAddBad = createMockRes();
			await addCommunityMembers({ body: { communityId: 'bad', userIds: [] } } as any, resAddBad);
			expect(resAddBad.status).toHaveBeenCalledWith(400);

			const resDelCommBad = createMockRes();
			await deleteCommunity({ params: { communityId: 'bad' } } as any, resDelCommBad);
			expect(resDelCommBad.status).toHaveBeenCalledWith(400);

			(CommunityMember.findOneAndDelete as jest.Mock).mockResolvedValueOnce(null);
			const resDelCM404 = createMockRes();
			await deleteCommunityMember({ params: { communityId: cid, userId: uid } } as any, resDelCM404);
			expect(resDelCM404.status).toHaveBeenCalledWith(404);

			const resDelFrBad = createMockRes();
			await deleteFriendship({ user: { id: uid }, body: { friendshipId: 'bad' } } as any, resDelFrBad);
			expect(resDelFrBad.status).toHaveBeenCalledWith(400);

			(Friendship.findById as jest.Mock).mockResolvedValueOnce(null);
			const resDelFr404 = createMockRes();
			await deleteFriendship({ user: { id: uid }, body: { friendshipId: gid } } as any, resDelFr404);
			expect(resDelFr404.status).toHaveBeenCalledWith(404);

			(Friendship.findById as jest.Mock).mockResolvedValueOnce({ userId: 'other1', friendId: 'other2' });
			const resDelFr403 = createMockRes();
			await deleteFriendship({ user: { id: uid }, body: { friendshipId: gid } } as any, resDelFr403);
			expect(resDelFr403.status).toHaveBeenCalledWith(403);

			const resSendBad = createMockRes();
			await sendFriendRequest({ user: { id: uid }, body: { friendId: uid }, app: { get: () => null } } as any, resSendBad);
			expect(resSendBad.status).toHaveBeenCalledWith(400);

			const resAccBad = createMockRes();
			await acceptFriendRequest({ user: { id: uid }, body: { friendshipId: 'bad' }, app: { get: () => null } } as any, resAccBad);
			expect(resAccBad.status).toHaveBeenCalledWith(400);

			const resProfNoFile = createMockRes();
			await editProfileImg({ user: { id: uid } } as any, resProfNoFile);
			expect(resProfNoFile.status).toHaveBeenCalledWith(400);
		});
	});
});
