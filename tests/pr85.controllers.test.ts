import { Request, Response } from 'express';
import mongoose from 'mongoose';

// Auth mocks
const mockVerifyIdToken = jest.fn();
jest.mock('google-auth-library', () => ({
	OAuth2Client: jest.fn().mockImplementation(() => ({
		verifyIdToken: mockVerifyIdToken,
	})),
}));

jest.mock('bcrypt', () => ({
	__esModule: true,
	default: {
		compare: jest.fn(),
		hash: jest.fn(),
	},
	compare: jest.fn(),
	hash: jest.fn(),
}));

jest.mock('jsonwebtoken', () => ({
	__esModule: true,
	default: {
		sign: jest.fn().mockReturnValue('mock-jwt-token'),
	},
	sign: jest.fn().mockReturnValue('mock-jwt-token'),
}));

const mockUserSave = jest.fn().mockResolvedValue(true);
const mockUserFindOne = jest.fn();
const mockUserFindById = jest.fn();
const mockUserFindByIdAndUpdate = jest.fn();
const mockUserFindByIdAndDelete = jest.fn();
const mockUserCreate = jest.fn();
const MockUser: any = jest.fn().mockImplementation((data: any) => ({
	...data,
	_id: '507f1f77bcf86cd799439001',
	save: mockUserSave,
}));
MockUser.findOne = mockUserFindOne;
MockUser.findById = mockUserFindById;
MockUser.findByIdAndUpdate = mockUserFindByIdAndUpdate;
MockUser.findByIdAndDelete = mockUserFindByIdAndDelete;
MockUser.create = mockUserCreate;
jest.mock('../src/app/users/user.model', () => ({
	__esModule: true,
	default: MockUser,
}));

jest.mock('../src/app/middlewares/mail', () => ({
	sendAuthEmail: jest.fn().mockResolvedValue(undefined),
	generateVerificationCode: jest.fn().mockReturnValue('654321'),
	generateResetToken: jest.fn().mockReturnValue('reset-tok-123'),
}));

const mockFriendshipSave = jest.fn();
const MockFriendship: any = jest.fn().mockImplementation((data: any) => ({
	...data,
	_id: '507f1f77bcf86cd799439088',
	save: mockFriendshipSave,
}));
MockFriendship.findOne = jest.fn();
MockFriendship.findById = jest.fn();
MockFriendship.find = jest.fn();
MockFriendship.findOneAndDelete = jest.fn();
MockFriendship.findOneAndUpdate = jest.fn();
MockFriendship.findByIdAndDelete = jest.fn();
jest.mock('../src/app/users/friendship.model', () => ({
	__esModule: true,
	default: MockFriendship,
}));

const mockCommunitySave = jest.fn();
const MockCommunity: any = jest.fn().mockImplementation((data: any) => ({
	...data,
	_id: '507f1f77bcf86cd799439051',
	save: mockCommunitySave,
}));
MockCommunity.find = jest.fn();
MockCommunity.findById = jest.fn();
MockCommunity.findByIdAndUpdate = jest.fn();
MockCommunity.findByIdAndDelete = jest.fn();
jest.mock('../src/app/communities/community.model', () => ({
	__esModule: true,
	default: MockCommunity,
}));

const mockCommunityMemberSave = jest.fn();
const MockCommunityMember: any = jest.fn().mockImplementation((data: any) => ({
	...data,
	_id: '507f1f77bcf86cd799439052',
	save: mockCommunityMemberSave,
}));
MockCommunityMember.find = jest.fn();
MockCommunityMember.findOne = jest.fn();
MockCommunityMember.deleteMany = jest.fn();
MockCommunityMember.findOneAndDelete = jest.fn();
jest.mock('../src/app/communities/communityMember.model', () => ({
	__esModule: true,
	default: MockCommunityMember,
}));

const mockGroupSave = jest.fn();
const MockGroup: any = jest.fn().mockImplementation((data: any) => ({
	...data,
	_id: '507f1f77bcf86cd799439061',
	save: mockGroupSave,
}));
MockGroup.find = jest.fn();
MockGroup.findById = jest.fn();
MockGroup.findByIdAndUpdate = jest.fn();
MockGroup.findByIdAndDelete = jest.fn();
MockGroup.deleteMany = jest.fn();
jest.mock('../src/app/groups/group.model', () => ({
	__esModule: true,
	default: MockGroup,
}));

const mockGroupMemberSave = jest.fn();
const MockGroupMember: any = jest.fn().mockImplementation((data: any) => ({
	...data,
	_id: '507f1f77bcf86cd799439062',
	save: mockGroupMemberSave,
}));
MockGroupMember.find = jest.fn();
MockGroupMember.findOne = jest.fn();
MockGroupMember.findByIdAndUpdate = jest.fn();
MockGroupMember.findByIdAndDelete = jest.fn();
MockGroupMember.findOneAndDelete = jest.fn();
MockGroupMember.deleteMany = jest.fn();
jest.mock('../src/app/groups/groupMember.model', () => ({
	__esModule: true,
	default: MockGroupMember,
}));

const mockMessageSave = jest.fn();
const MockMessage: any = jest.fn().mockImplementation((data: any) => ({
	...data,
	_id: '507f1f77bcf86cd799439071',
	save: mockMessageSave,
}));
MockMessage.find = jest.fn();
MockMessage.findById = jest.fn();
MockMessage.findByIdAndUpdate = jest.fn();
MockMessage.findByIdAndDelete = jest.fn();
MockMessage.deleteMany = jest.fn();
MockMessage.aggregate = jest.fn();
MockMessage.countDocuments = jest.fn();
jest.mock('../src/app/messages/message.model', () => ({
	__esModule: true,
	default: MockMessage,
}));

const mockReactionSave = jest.fn();
const MockReaction: any = jest.fn().mockImplementation((data: any) => ({
	...data,
	_id: '507f1f77bcf86cd799439072',
	save: mockReactionSave,
}));
MockReaction.findById = jest.fn();
MockReaction.findByIdAndDelete = jest.fn();
jest.mock('../src/app/messages/reaction.model', () => ({
	__esModule: true,
	default: MockReaction,
}));

jest.mock('../src/app/notifications/notification.service', () => ({
	notifyUser: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../src/app/groups/group.service', () => ({
	getGroupMembers: jest.fn().mockResolvedValue([]),
}));

const mockDeleteImageFromS3 = jest.fn().mockResolvedValue(undefined);
jest.mock('../src/app/middlewares/s3', () => ({
	deleteImageFromS3: mockDeleteImageFromS3,
	resolveUploadedFileKey: jest.fn((f: any) => f?.key || f?.filename || 'mock-key.png'),
	resolveUploadedFileUrl: jest.fn(() => 'https://cdn.orbit/mock.png'),
}));

jest.mock('../src/socket', () => ({
	connectedSockets: [],
}));

import bcrypt from 'bcrypt';
import {
	google,
	login,
	signup,
	verifyEmail,
	forgotPassword,
	resetPassword,
	resendVerificationCode,
} from '../src/app/auth/auth.controller';
import {
	getMyCommunities,
	getCommunityMembers,
	getCommunityById,
	createCommunity,
	changeCommunityInfo,
	deleteCommunity,
} from '../src/app/communities/community.controller';
import {
	getMessageById,
	createImageMessage,
	createReaction,
	updateMessage,
	deleteMessage,
	deleteReaction,
} from '../src/app/messages/message.controller';
import {
	getAllMyGroups,
	getMyCommunityGroups,
	getGroupById,
	getMyGroupMember,
	getGroupMembers,
	addMembers,
	changeGroupInfo,
	editTopic,
	editGroupImg,
	makeGroupAdmin,
	deleteGroup,
	deleteGroupMember,
	leaveGroup,
} from '../src/app/groups/group.controller';
import {
	getMyUser,
	getUserById,
	editUsername,
	deleteUser,
	sendFriendRequest,
	acceptFriendRequest,
	getFriends,
	getReceivedRequests,
	deleteFriendship,
	blockFriend,
	muteFriend,
	changeUserStatus,
	editProfileImg,
	modifyUser,
} from '../src/app/users/user.controller';

const createMockRes = () =>
	({
		status: jest.fn().mockReturnThis(),
		json: jest.fn().mockReturnThis(),
	} as unknown as Response);

const createMockIo = () => ({
	to: jest.fn().mockReturnValue({ emit: jest.fn() }),
	in: jest.fn().mockReturnValue({ socketsLeave: jest.fn() }),
});

describe('PR #85 - Controllers Coverage & Security Fixes', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	describe('auth.controller - login & google pre-hijacking', () => {
		it('login should return 403 when user is not verified and 200 when verified', async () => {
			(bcrypt.compare as jest.Mock).mockResolvedValue(true);
			mockUserFindOne.mockReturnValueOnce({
				select: jest.fn().mockResolvedValue({
					_id: 'u1',
					email: 'u@test.com',
					password: 'hash',
					isVerified: false,
				}),
			});
			const res403 = createMockRes();
			await login({ body: { email: 'u@test.com', password: 'pw' } } as Request, res403);
			expect(res403.status).toHaveBeenCalledWith(403);

			mockUserFindOne.mockReturnValueOnce({
				select: jest.fn().mockResolvedValue({
					_id: 'u1',
					email: 'u@test.com',
					password: 'hash',
					isVerified: true,
					toObject: () => ({ _id: 'u1', email: 'u@test.com', password: 'hash' }),
				}),
			});
			const res200 = createMockRes();
			await login({ body: { email: 'u@test.com', password: 'pw' } } as Request, res200);
			expect(res200.status).toHaveBeenCalledWith(200);
		});

		it('google should clear password and verificationCode on unverified existing account', async () => {
			mockVerifyIdToken.mockResolvedValue({
				getPayload: () => ({ email: 'victim@test.com', name: 'Victim' }),
			});
			const existingUser: any = {
				_id: 'u1',
				email: 'victim@test.com',
				isVerified: false,
				password: 'attacker-password-hash',
				verificationCode: '123456',
				profileImgUrl: 'https://lh3.googleusercontent.com/a/old',
				save: jest.fn().mockResolvedValue(true),
			};
			mockUserFindOne.mockResolvedValueOnce(existingUser);

			const res = createMockRes();
			await google({ body: { idToken: 'valid-token' } } as Request, res);

			expect(existingUser.isVerified).toBe(true);
			expect(existingUser.password).toBeUndefined();
			expect(existingUser.verificationCode).toBeUndefined();
			expect(existingUser.profileImgUrl).toMatch(/^assets\/avatars\//);
			expect(existingUser.save).toHaveBeenCalled();
			expect(res.status).toHaveBeenCalledWith(200);
		});

		it('google should create a new user with astronomical avatar when not found', async () => {
			mockVerifyIdToken.mockResolvedValue({
				getPayload: () => ({ email: 'new@test.com', name: 'NewUser' }),
			});
			mockUserFindOne.mockResolvedValueOnce(null);
			mockUserCreate.mockResolvedValueOnce({
				_id: 'u-new',
				email: 'new@test.com',
				username: 'NewUser',
			});

			const res = createMockRes();
			await google({ body: { idToken: 'valid-token' } } as Request, res);
			expect(mockUserCreate).toHaveBeenCalledWith(
				expect.objectContaining({
					email: 'new@test.com',
					isVerified: true,
					profileImgUrl: expect.stringMatching(/^assets\/avatars\//),
				})
			);
			expect(res.status).toHaveBeenCalledWith(200);
		});
	});

	describe('community.controller', () => {
		it('getMyCommunities, getCommunityMembers, getCommunityById, changeCommunityInfo', async () => {
			MockCommunityMember.find.mockResolvedValueOnce([{ communityId: 'c1' }]);
			MockCommunity.find.mockResolvedValueOnce([{ _id: 'c1', communityName: 'C1' }]);
			const resMy = createMockRes();
			await getMyCommunities({ user: { id: 'u1' } } as any, resMy);
			expect(resMy.status).toHaveBeenCalledWith(200);

			MockCommunityMember.find.mockReturnValueOnce({
				populate: jest.fn().mockResolvedValueOnce([{ userId: 'u1' }]),
			});
			const resMembers = createMockRes();
			await getCommunityMembers({ params: { communityId: 'c1' } } as any, resMembers);
			expect(resMembers.status).toHaveBeenCalledWith(200);

			MockCommunity.findById.mockResolvedValueOnce({ _id: 'c1' });
			const resById = createMockRes();
			await getCommunityById({ params: { communityId: 'c1' } } as any, resById);
			expect(resById.status).toHaveBeenCalledWith(200);

			MockCommunity.findByIdAndUpdate.mockResolvedValueOnce({ _id: 'c1', communityName: 'New' });
			const resChange = createMockRes();
			await changeCommunityInfo(
				{ body: { communityId: 'c1', communityName: 'New', communityImgUrl: 'x' } } as any,
				resChange
			);
			expect(resChange.status).toHaveBeenCalledWith(200);
		});

		it('createCommunity should reject invalid initialMembersIds and avoid mass assignment', async () => {
			const resBad = createMockRes();
			await createCommunity(
				{
					user: { id: '507f1f77bcf86cd799439001' },
					body: {
						community: { communityName: 'Orbit' },
						initialMembersIds: [{}],
					},
				} as any,
				resBad
			);
			expect(resBad.status).toHaveBeenCalledWith(400);
			expect(mockCommunitySave).not.toHaveBeenCalled();

			mockCommunitySave.mockResolvedValueOnce(true);
			mockCommunityMemberSave.mockResolvedValue(true);
			MockCommunityMember.findOne.mockResolvedValue(null);
			const resOk = createMockRes();
			await createCommunity(
				{
					user: { id: '507f1f77bcf86cd799439001' },
					body: {
						community: { communityName: '  Orbit  ', extraAdminFlag: true },
						initialMembersIds: ['507f1f77bcf86cd799439002', '507f1f77bcf86cd799439002'],
					},
				} as any,
				resOk
			);
			expect(MockCommunity).toHaveBeenCalledWith(
				expect.not.objectContaining({ extraAdminFlag: true })
			);
			expect(resOk.status).toHaveBeenCalledWith(201);
		});

		it('deleteCommunity should fallback to sequential deletes on standalone MongoDB', async () => {
			const endSession = jest.fn().mockResolvedValue(undefined);
			const withTransaction = jest
				.fn()
				.mockRejectedValue(Object.assign(new Error('Transaction numbers are only allowed on a replica set'), { code: 20 }));
			const origStartSession = (mongoose as any).startSession;
			(mongoose as any).startSession = jest
				.fn()
				.mockResolvedValue({ withTransaction, endSession });

			MockCommunity.findByIdAndDelete.mockResolvedValueOnce({ _id: '507f1f77bcf86cd799439051' });
			MockCommunityMember.deleteMany.mockResolvedValueOnce({ deletedCount: 1 });
			MockGroup.find.mockResolvedValueOnce([{ _id: 'g1' }]);
			MockGroupMember.deleteMany.mockResolvedValueOnce({ deletedCount: 1 });
			MockMessage.deleteMany.mockResolvedValueOnce({ deletedCount: 2 });
			MockGroup.deleteMany.mockResolvedValueOnce({ deletedCount: 1 });

			const res = createMockRes();
			try {
				await deleteCommunity(
					{ params: { communityId: '507f1f77bcf86cd799439051' } } as any,
					res
				);
			} finally {
				(mongoose as any).startSession = origStartSession;
			}

			expect(res.status).toHaveBeenCalledWith(200);
			expect(endSession).toHaveBeenCalled();
		});
	});

	describe('message.controller', () => {
		it('getMessageById should enforce membership and handle 400/404/403/200', async () => {
			const res400 = createMockRes();
			await getMessageById({ user: { id: 'u1' }, params: { messageId: 'bad' } } as any, res400);
			expect(res400.status).toHaveBeenCalledWith(400);

			MockMessage.findById.mockResolvedValueOnce(null);
			const res404 = createMockRes();
			await getMessageById(
				{ user: { id: 'u1' }, params: { messageId: '507f1f77bcf86cd799439071' } } as any,
				res404
			);
			expect(res404.status).toHaveBeenCalledWith(404);

			MockMessage.findById.mockResolvedValueOnce({
				_id: '507f1f77bcf86cd799439071',
				groupId: '507f1f77bcf86cd799439011',
			});
			MockGroupMember.findOne.mockResolvedValueOnce(null);
			const res403 = createMockRes();
			await getMessageById(
				{ user: { id: 'u1' }, params: { messageId: '507f1f77bcf86cd799439071' } } as any,
				res403
			);
			expect(res403.status).toHaveBeenCalledWith(403);

			MockMessage.findById.mockResolvedValueOnce({
				_id: '507f1f77bcf86cd799439071',
				groupId: '507f1f77bcf86cd799439011',
			});
			MockGroupMember.findOne.mockResolvedValueOnce({ _id: 'gm1' });
			const res200 = createMockRes();
			await getMessageById(
				{ user: { id: 'u1' }, params: { messageId: '507f1f77bcf86cd799439071' } } as any,
				res200
			);
			expect(res200.status).toHaveBeenCalledWith(200);
		});

		it('createImageMessage should save message or cleanup file on failure', async () => {
			const io = createMockIo();
			const resNoFile = createMockRes();
			await createImageMessage(
				{ user: { id: 'u1' }, body: { groupId: '507f1f77bcf86cd799439011' }, app: { get: () => io } } as any,
				resNoFile
			);
			expect(resNoFile.status).toHaveBeenCalledWith(400);

			mockMessageSave.mockResolvedValueOnce(true);
			MockGroup.findByIdAndUpdate.mockResolvedValueOnce({});
			const res201 = createMockRes();
			await createImageMessage(
				{
					user: { id: 'u1' },
					body: { groupId: '507f1f77bcf86cd799439011', username: 'diego', text: 'pic' },
					file: { filename: 'img.png' },
					app: { get: () => io },
				} as any,
				res201
			);
			expect(res201.status).toHaveBeenCalledWith(201);

			mockMessageSave.mockRejectedValueOnce(new Error('save fail'));
			const res500 = createMockRes();
			await createImageMessage(
				{
					user: { id: 'u1' },
					body: { groupId: '507f1f77bcf86cd799439011', username: 'diego' },
					file: { filename: 'img.png' },
					app: { get: () => io },
				} as any,
				res500
			);
			expect(mockDeleteImageFromS3).toHaveBeenCalled();
			expect(res500.status).toHaveBeenCalledWith(500);
		});

		it('createReaction, deleteMessage, and deleteReaction should work and prevent double decrement', async () => {
			MockMessage.findByIdAndUpdate.mockResolvedValueOnce({ _id: 'm1', reactionCount: 1 });
			mockReactionSave.mockResolvedValueOnce(true);
			const resReact = createMockRes();
			await createReaction({ user: { id: 'u1' }, body: { messageId: 'm1', emojiCode: '👍' } } as any, resReact);
			expect(resReact.status).toHaveBeenCalledWith(200);

			MockMessage.findById.mockResolvedValueOnce({ _id: 'm1', userId: 'u1' });
			MockMessage.findByIdAndDelete.mockResolvedValueOnce({ _id: 'm1' });
			const resDelMsg = createMockRes();
			await deleteMessage({ user: { id: 'u1' }, params: { messageId: 'm1' } } as any, resDelMsg);
			expect(resDelMsg.status).toHaveBeenCalledWith(200);

			// Concurrent deleteReaction where findByIdAndDelete returns null
			MockReaction.findById.mockResolvedValueOnce({
				_id: '507f1f77bcf86cd799439072',
				userId: 'u1',
				messageId: 'm1',
			});
			MockReaction.findByIdAndDelete.mockResolvedValueOnce(null);
			const resDelReact404 = createMockRes();
			await deleteReaction(
				{ user: { id: 'u1' }, params: { reactionId: '507f1f77bcf86cd799439072' } } as any,
				resDelReact404
			);
			expect(resDelReact404.status).toHaveBeenCalledWith(404);
			expect(MockMessage.findByIdAndUpdate).toHaveBeenCalledTimes(1); // Only from createReaction
		});
	});

	describe('group.controller remaining endpoints', () => {
		it('should handle getAllMyGroups, getGroupById, getMyGroupMember, getGroupMembers, changeGroupInfo, editTopic, editGroupImg, makeGroupAdmin, deleteGroup, deleteGroupMember, leaveGroup', async () => {
			const io = createMockIo();
			const gid = '507f1f77bcf86cd799439011';
			const gmid = '507f1f77bcf86cd799439012';

			MockGroupMember.find.mockResolvedValueOnce([{ groupId: gid }]);
			MockGroup.find.mockResolvedValueOnce([{ _id: gid }]);
			const resAll = createMockRes();
			await getAllMyGroups({ user: { id: 'u1' } } as any, resAll);
			expect(resAll.status).toHaveBeenCalledWith(200);

			MockGroup.findById.mockResolvedValueOnce({ _id: gid });
			const resOne = createMockRes();
			await getGroupById({ params: { groupId: gid } } as any, resOne);
			expect(resOne.status).toHaveBeenCalledWith(200);

			MockGroupMember.findOne.mockResolvedValueOnce({ _id: gmid });
			const resMyMem = createMockRes();
			await getMyGroupMember({ user: { id: 'u1' }, params: { groupId: gid } } as any, resMyMem);
			expect(resMyMem.status).toHaveBeenCalledWith(200);

			MockGroupMember.find.mockReturnValueOnce({
				populate: jest.fn().mockResolvedValueOnce([{ _id: gmid }]),
			});
			const resMems = createMockRes();
			await getGroupMembers({ params: { groupId: gid } } as any, resMems);
			expect(resMems.status).toHaveBeenCalledWith(200);

			MockGroup.findByIdAndUpdate.mockResolvedValueOnce({ _id: gid, topic: 'Updated' });
			const resInfo = createMockRes();
			await changeGroupInfo({ body: { groupId: gid, topic: 'Updated' } } as any, resInfo);
			expect(resInfo.status).toHaveBeenCalledWith(200);

			MockGroup.findByIdAndUpdate.mockResolvedValueOnce({ _id: gid, topic: 'Topic 2' });
			const resTopic = createMockRes();
			await editTopic({ params: { groupId: gid }, body: { topic: 'Topic 2' } } as any, resTopic);
			expect(resTopic.status).toHaveBeenCalledWith(200);

			const mockGroupDoc = {
				_id: gid,
				groupImgKey: 'old.png',
				groupImgUrl: '',
				save: jest.fn().mockResolvedValueOnce(true),
			};
			MockGroup.findById.mockReturnValueOnce({
				select: jest.fn().mockResolvedValueOnce(mockGroupDoc),
			});
			const resImg = createMockRes();
			await editGroupImg(
				{ params: { groupId: gid }, file: { filename: 'new.png' } } as any,
				resImg
			);
			expect(mockGroupDoc.save).toHaveBeenCalled();
			expect(mockDeleteImageFromS3).toHaveBeenCalledWith('old.png');
			expect(resImg.status).toHaveBeenCalledWith(200);

			MockGroupMember.findByIdAndUpdate.mockResolvedValueOnce({ _id: gmid, role: 'admin' });
			const resAdmin = createMockRes();
			await makeGroupAdmin({ params: { groupMemberId: gmid } } as any, resAdmin);
			expect(resAdmin.status).toHaveBeenCalledWith(200);

			MockGroup.findByIdAndDelete.mockResolvedValueOnce({ _id: gid });
			MockGroupMember.deleteMany.mockResolvedValueOnce({ deletedCount: 1 });
			MockMessage.deleteMany.mockResolvedValueOnce({ deletedCount: 0 });
			const resDelGrp = createMockRes();
			await deleteGroup({ params: { groupId: gid } } as any, resDelGrp);
			expect(resDelGrp.status).toHaveBeenCalledWith(200);

			MockGroupMember.findByIdAndDelete.mockResolvedValueOnce({
				_id: gmid,
				userId: 'u2',
				groupId: gid,
			});
			const resDelMem = createMockRes();
			await deleteGroupMember(
				{ params: { groupMemberId: gmid }, app: { get: () => io } } as any,
				resDelMem
			);
			expect(io.in).toHaveBeenCalledWith('u2');
			expect(resDelMem.status).toHaveBeenCalledWith(200);

			MockGroupMember.findOneAndDelete.mockResolvedValueOnce({ _id: gmid });
			const resLeave = createMockRes();
			await leaveGroup(
				{ user: { id: 'u1' }, params: { groupId: gid }, app: { get: () => io } } as any,
				resLeave
			);
			expect(resLeave.status).toHaveBeenCalledWith(200);
		});
	});

	describe('user.controller remaining endpoints', () => {
		it('should handle sendFriendRequest, acceptFriendRequest (preserving blocked), changeUserStatus, modifyUser, editProfileImg', async () => {
			const io = createMockIo();
			const uid1 = '507f1f77bcf86cd799439001';
			const uid2 = '507f1f77bcf86cd799439002';
			const fid = '507f1f77bcf86cd799439088';

			MockFriendship.findOne.mockResolvedValueOnce(null);
			mockFriendshipSave.mockResolvedValueOnce(true);
			mockUserFindById.mockReturnValueOnce({
				select: jest.fn().mockResolvedValueOnce({ _id: uid1, username: 'u1' }),
			});
			const resSend = createMockRes();
			await sendFriendRequest(
				{ user: { id: uid1 }, body: { friendId: uid2 }, app: { get: () => io } } as any,
				resSend
			);
			expect(resSend.status).toHaveBeenCalledWith(201);

			// acceptFriendRequest should NOT overwrite reverse 'blocked' status
			const reverseBlocked = { userId: uid1, friendId: uid2, status: 'blocked', save: jest.fn() };
			MockFriendship.findById.mockResolvedValueOnce({
				_id: fid,
				userId: uid2,
				friendId: uid1,
				status: 'accepted',
			});
			MockFriendship.findOne.mockResolvedValueOnce(reverseBlocked);
			mockUserFindById.mockReturnValueOnce({
				select: jest.fn().mockResolvedValueOnce({ _id: uid1, username: 'u1' }),
			});
			const resAccept = createMockRes();
			await acceptFriendRequest(
				{ user: { id: uid1 }, body: { friendshipId: fid }, app: { get: () => io } } as any,
				resAccept
			);
			expect(reverseBlocked.status).toBe('blocked');
			expect(reverseBlocked.save).not.toHaveBeenCalled();
			expect(resAccept.status).toHaveBeenCalledWith(200);

			mockUserFindByIdAndUpdate.mockResolvedValueOnce({ _id: uid1, status: 'working' });
			const resStatus = createMockRes();
			await changeUserStatus({ user: { id: uid1 }, params: { status: 'working' } } as any, resStatus);
			expect(resStatus.status).toHaveBeenCalledWith(200);

			mockUserFindByIdAndUpdate.mockResolvedValueOnce({ _id: uid1, username: 'NewName' });
			const resModify = createMockRes();
			await modifyUser({ user: { id: uid1 }, body: { username: 'NewName' } } as any, resModify);
			expect(resModify.status).toHaveBeenCalledWith(200);

			const mockUserDoc = {
				_id: uid1,
				profileImgKey: 'old-avatar.png',
				profileImgUrl: '',
				save: jest.fn().mockResolvedValueOnce(true),
			};
			mockUserFindById.mockReturnValueOnce({
				select: jest.fn().mockResolvedValueOnce(mockUserDoc),
			});
			const resPic = createMockRes();
			await editProfileImg(
				{ user: { id: uid1 }, file: { filename: 'new-avatar.png' } } as any,
				resPic
			);
			expect(mockUserDoc.save).toHaveBeenCalled();
			expect(mockDeleteImageFromS3).toHaveBeenCalledWith('old-avatar.png');
			expect(resPic.status).toHaveBeenCalledWith(200);
		});

		it('should handle getMyUser, getUserById, editUsername, deleteUser, getFriends, getReceivedRequests, deleteFriendship, blockFriend, muteFriend', async () => {
			const uid1 = '507f1f77bcf86cd799439001';
			const uid2 = '507f1f77bcf86cd799439002';

			mockUserFindById.mockResolvedValueOnce({ _id: uid1, username: 'u1' });
			const resMy = createMockRes();
			await getMyUser({ user: { id: uid1 } } as any, resMy);
			expect(resMy.status).toHaveBeenCalledWith(200);

			mockUserFindById.mockResolvedValueOnce({ _id: uid2, username: 'u2' });
			const resById = createMockRes();
			await getUserById({ params: { userId: uid2 } } as any, resById);
			expect(resById.status).toHaveBeenCalledWith(200);

			mockUserFindByIdAndUpdate.mockResolvedValueOnce({ _id: uid1, username: 'Updated' });
			const resEditUser = createMockRes();
			await editUsername({ user: { id: uid1 }, body: { username: 'Updated' } } as any, resEditUser);
			expect(resEditUser.status).toHaveBeenCalledWith(200);

			mockUserFindByIdAndDelete.mockResolvedValueOnce({ _id: uid1 });
			const resDelUser = createMockRes();
			await deleteUser({ user: { id: uid1 }, params: { userId: uid1 } } as any, resDelUser);
			expect(resDelUser.status).toHaveBeenCalledWith(200);

			MockFriendship.find.mockReturnValueOnce({
				populate: jest.fn().mockResolvedValueOnce([{ friendId: { _id: uid2 } }]),
			});
			const resFriends = createMockRes();
			await getFriends({ user: { id: uid1 } } as any, resFriends);
			expect(resFriends.status).toHaveBeenCalledWith(200);

			MockFriendship.find.mockReturnValueOnce({
				populate: jest.fn().mockResolvedValueOnce([{ userId: { _id: uid2 } }]),
			});
			const resReq = createMockRes();
			await getReceivedRequests({ user: { id: uid1 } } as any, resReq);
			expect(resReq.status).toHaveBeenCalledWith(200);

			const fid = '507f1f77bcf86cd799439088';
			MockFriendship.findById.mockResolvedValueOnce({ _id: fid, userId: uid1, friendId: uid2 });
			MockFriendship.findByIdAndDelete.mockResolvedValueOnce({ _id: fid });
			MockFriendship.findOneAndDelete.mockResolvedValueOnce({ _id: 'f2' });
			const resDelF = createMockRes();
			await deleteFriendship({ user: { id: uid1 }, body: { friendshipId: fid } } as any, resDelF);
			expect(resDelF.status).toHaveBeenCalledWith(200);

			MockFriendship.findOneAndUpdate.mockResolvedValueOnce({ _id: 'f1', status: 'blocked' });
			const resBlock = createMockRes();
			await blockFriend({ user: { id: uid1 }, body: { friendId: uid2 } } as any, resBlock);
			expect(resBlock.status).toHaveBeenCalledWith(200);

			MockFriendship.findOneAndUpdate.mockResolvedValueOnce({ _id: 'f1', status: 'muted' });
			const resMute = createMockRes();
			await muteFriend({ user: { id: uid1 }, body: { friendId: uid2 } } as any, resMute);
			expect(resMute.status).toHaveBeenCalledWith(200);
		});
	});

	describe('auth.controller - signup, verifyEmail, forgotPassword, resetPassword, resendVerificationCode', () => {
		it('should handle signup, verifyEmail, forgotPassword, resetPassword, resendVerificationCode', async () => {
			(bcrypt.hash as jest.Mock).mockResolvedValue('hashed-pw');

			mockUserFindOne.mockResolvedValueOnce({ _id: 'existing' });
			const resDup = createMockRes();
			await signup({ body: { name: 'A', email: 'a@test.com', password: 'pw' } } as any, resDup);
			expect(resDup.status).toHaveBeenCalledWith(409);

			mockUserFindOne.mockResolvedValueOnce(null);
			mockUserCreate.mockResolvedValueOnce({ _id: 'u1', email: 'a@test.com', username: 'A' });
			const resSignup = createMockRes();
			await signup({ body: { name: 'A', email: 'a@test.com', password: 'pw' } } as any, resSignup);
			expect(resSignup.status).toHaveBeenCalledWith(201);

			const userToVerify: any = {
				_id: 'u1',
				email: 'a@test.com',
				isVerified: false,
				verificationCode: '654321',
				save: jest.fn().mockResolvedValue(true),
			};
			mockUserFindOne.mockResolvedValueOnce(userToVerify);
			const resVerify = createMockRes();
			await verifyEmail({ body: { email: 'a@test.com', code: '654321' } } as any, resVerify);
			expect(userToVerify.isVerified).toBe(true);
			expect(resVerify.status).toHaveBeenCalledWith(200);

			const userForReset: any = {
				_id: 'u1',
				email: 'a@test.com',
				save: jest.fn().mockResolvedValue(true),
			};
			mockUserFindOne.mockResolvedValueOnce(userForReset);
			const resForgot = createMockRes();
			await forgotPassword({ body: { email: 'a@test.com' } } as any, resForgot);
			expect(resForgot.status).toHaveBeenCalledWith(200);

			mockUserFindOne.mockResolvedValueOnce(userForReset);
			const resReset = createMockRes();
			await resetPassword({ body: { token: 'reset-tok-123', newPassword: 'NewPassword1!' } } as any, resReset);
			expect(resReset.status).toHaveBeenCalledWith(200);

			const unverifiedUser: any = {
				_id: 'u1',
				email: 'a@test.com',
				isVerified: false,
				save: jest.fn().mockResolvedValue(true),
			};
			mockUserFindOne.mockResolvedValueOnce(unverifiedUser);
			const resResend = createMockRes();
			await resendVerificationCode({ body: { email: 'a@test.com' } } as any, resResend);
			expect(resResend.status).toHaveBeenCalledWith(200);
		});
	});

	describe('group.controller - getMyCommunityGroups & addMembers', () => {
		it('should return enriched community groups', async () => {
			const cid = '507f1f77bcf86cd799439051';
			const gid = '507f1f77bcf86cd799439011';
			MockGroupMember.find.mockResolvedValueOnce([{ groupId: gid, userId: 'u1' }]);
			MockGroup.find.mockReturnValueOnce({
				populate: jest.fn().mockReturnValueOnce({
					lean: jest.fn().mockResolvedValueOnce([{ _id: gid, communityId: cid, topic: 'General' }]),
				}),
			});
			MockMessage.aggregate.mockResolvedValueOnce([]);
			MockMessage.countDocuments = jest.fn().mockResolvedValueOnce(0);

			const res = createMockRes();
			await getMyCommunityGroups({ user: { id: 'u1' }, params: { communityId: cid } } as any, res);
			expect(res.status).toHaveBeenCalledWith(200);
		});

		it('addMembers should handle existing, new, and E11000 duplicate race', async () => {
			const gid = '507f1f77bcf86cd799439011';
			const u1 = '507f1f77bcf86cd799439001';
			const u2 = '507f1f77bcf86cd799439002';
			const io = createMockIo();

			MockGroup.findById.mockResolvedValueOnce({ _id: gid, topic: 'Team' });
			MockGroupMember.findOne
				.mockResolvedValueOnce({ _id: 'gm-existing', userId: u1 }) // u1 already exists
				.mockResolvedValueOnce(null) // u2 not found initially
				.mockResolvedValueOnce({ _id: 'gm-race', userId: u2 }); // u2 found after E11000
			mockGroupMemberSave.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 11000 }));

			const res = createMockRes();
			await addMembers(
				{ body: { groupId: gid, userIds: [u1, u2] }, app: { get: () => io } } as any,
				res
			);
			expect(res.status).toHaveBeenCalledWith(201);
		});
	});

	describe('message.controller - updateMessage & deleteReaction success', () => {
		it('should update text message and delete reaction with decrement', async () => {
			const mid = '507f1f77bcf86cd799439071';
			const rid = '507f1f77bcf86cd799439072';

			MockMessage.findById.mockResolvedValueOnce({ _id: mid, userId: 'u1', type: 'text' });
			MockMessage.findByIdAndUpdate.mockResolvedValueOnce({ _id: mid, text: 'edited' });
			const resUpd = createMockRes();
			await updateMessage({ user: { id: 'u1' }, params: { messageId: mid }, body: { text: 'edited' } } as any, resUpd);
			expect(resUpd.status).toHaveBeenCalledWith(200);

			MockReaction.findById.mockResolvedValueOnce({ _id: rid, userId: 'u1', messageId: mid });
			MockReaction.findByIdAndDelete.mockResolvedValueOnce({ _id: rid });
			MockMessage.findByIdAndUpdate.mockResolvedValueOnce({ _id: mid, reactionCount: 0 });
			const resDel = createMockRes();
			await deleteReaction({ user: { id: 'u1' }, params: { reactionId: rid } } as any, resDel);
			expect(resDel.status).toHaveBeenCalledWith(200);
		});
	});
});
