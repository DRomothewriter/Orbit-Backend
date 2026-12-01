import { Response } from 'express';
import mongoose from 'mongoose';

const mockNotificationUpdateMany = jest.fn();
const mockNotificationFindOneAndDelete = jest.fn();
jest.mock('../src/app/notifications/notification.model', () => ({
	__esModule: true,
	NotificationType: {
		ADDED_TO_GROUP: 'ADDED_TO_GROUP',
		FRIEND_REQUEST: 'FRIEND_REQUEST',
		FRIEND_REQUEST_ACCEPTED: 'FRIEND_REQUEST_ACCEPTED',
	},
	default: {
		updateMany: (...args: any[]) => mockNotificationUpdateMany(...args),
		findOneAndDelete: (...args: any[]) => mockNotificationFindOneAndDelete(...args),
	},
}));

const mockNotifyUser = jest.fn();
jest.mock('../src/app/notifications/notification.service', () => ({
	notifyUser: (...args: any[]) => mockNotifyUser(...args),
}));

const mockDeleteImageFromS3 = jest.fn();
jest.mock('../src/app/middlewares/s3', () => ({
	deleteImageFromS3: (...args: any[]) => mockDeleteImageFromS3(...args),
	resolveUploadedFileKey: jest.fn(() => 'k.png'),
	resolveUploadedFileUrl: jest.fn(() => 'https://cdn.orbit/k.png'),
}));

const mockCommunitySave = jest.fn();
const MockCommunity: any = jest.fn().mockImplementation((data) => ({
	...data,
	_id: '507f1f77bcf86cd799439011',
	save: mockCommunitySave,
}));
MockCommunity.findByIdAndDelete = jest.fn();
jest.mock('../src/app/communities/community.model', () => ({
	__esModule: true,
	default: MockCommunity,
}));

const mockCommunityMemberSave = jest.fn();
const MockCommunityMember: any = jest.fn().mockImplementation((data) => ({
	...data,
	save: mockCommunityMemberSave,
}));
MockCommunityMember.findOne = jest.fn();
MockCommunityMember.deleteMany = jest.fn();
jest.mock('../src/app/communities/communityMember.model', () => ({
	__esModule: true,
	default: MockCommunityMember,
}));

const mockGroupSave = jest.fn();
const MockGroup: any = jest.fn().mockImplementation((data) => ({
	...data,
	_id: '507f1f77bcf86cd799439012',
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
const MockGroupMember: any = jest.fn().mockImplementation((data) => ({
	...data,
	save: mockGroupMemberSave,
}));
MockGroupMember.find = jest.fn();
MockGroupMember.findOne = jest.fn();
MockGroupMember.findOneAndUpdate = jest.fn();
MockGroupMember.findByIdAndUpdate = jest.fn();
MockGroupMember.findByIdAndDelete = jest.fn();
MockGroupMember.findOneAndDelete = jest.fn();
MockGroupMember.deleteMany = jest.fn();
jest.mock('../src/app/groups/groupMember.model', () => ({
	__esModule: true,
	default: MockGroupMember,
}));

const MockMessage: any = {
	deleteMany: jest.fn(),
};
jest.mock('../src/app/messages/message.model', () => ({
	__esModule: true,
	default: MockMessage,
}));

const MockUser: any = {
	findById: jest.fn(),
	findByIdAndUpdate: jest.fn(),
};
jest.mock('../src/app/users/user.model', () => ({
	__esModule: true,
	default: MockUser,
}));

const mockFriendshipSave = jest.fn();
const MockFriendship: any = jest.fn().mockImplementation((data) => ({
	...data,
	save: mockFriendshipSave,
}));
MockFriendship.findById = jest.fn();
MockFriendship.findOne = jest.fn();
jest.mock('../src/app/users/friendship.model', () => ({
	__esModule: true,
	default: MockFriendship,
}));

import { updateToSeen, deleteNotification } from '../src/app/notifications/notification.controller';
import {
	createCommunity,
	addCommunityMembers,
	deleteCommunity,
} from '../src/app/communities/community.controller';
import {
	changeUserStatus,
	editProfileImg,
	acceptFriendRequest,
	sendFriendRequest,
} from '../src/app/users/user.controller';
import {
	getMyGroups,
	getMyCommunityGroups,
	markGroupAsRead,
	getGroupById,
	getMyGroupMember,
	getGroupMembers,
	createGroup,
	addMembers,
	changeGroupInfo,
	editTopic,
	editGroupImg,
	makeGroupAdmin,
	deleteGroup,
	deleteGroupMember,
	leaveGroup,
} from '../src/app/groups/group.controller';

const createRes = () =>
	({
		status: jest.fn().mockReturnThis(),
		json: jest.fn().mockReturnThis(),
	} as unknown as Response);

describe('PR #85 - Controller error and edge-case branch coverage', () => {
	const validId1 = '507f1f77bcf86cd799439001';
	const validId2 = '507f1f77bcf86cd799439002';
	const validId3 = '507f1f77bcf86cd799439003';

	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('covers notification.controller empty body, notificationIds alias, and catch blocks', async () => {
		const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

		const resEmpty = createRes();
		await updateToSeen({ user: { id: validId1 }, body: {} } as any, resEmpty);
		expect(resEmpty.status).toHaveBeenCalledWith(200);
		expect(resEmpty.json).toHaveBeenCalledWith({ modifiedCount: 0 });

		mockNotificationUpdateMany.mockRejectedValueOnce(new Error('db fail'));
		const resSeenErr = createRes();
		await updateToSeen(
			{ user: { id: validId1 }, body: { notificationIds: [validId2] } } as any,
			resSeenErr
		);
		expect(resSeenErr.status).toHaveBeenCalledWith(500);

		mockNotificationFindOneAndDelete.mockRejectedValueOnce('non-error');
		const resDelErr = createRes();
		await deleteNotification(
			{ user: { id: validId1 }, params: { notificationId: validId2 } } as any,
			resDelErr
		);
		expect(resDelErr.status).toHaveBeenCalledWith(500);

		consoleSpy.mockRestore();
	});

	it('covers community.controller error paths, duplicate member conflict, and transaction paths', async () => {
		const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

		// createCommunity catch block
		mockCommunitySave.mockRejectedValueOnce(new Error('save failed'));
		const resCreateErr = createRes();
		await createCommunity(
			{ user: { id: validId1 }, body: { community: { communityName: 'Test' } } } as any,
			resCreateErr
		);
		expect(resCreateErr.status).toHaveBeenCalledWith(500);

		// addCommunityMembers: existing member + 11000 conflict resolution
		MockCommunityMember.findOne
			.mockResolvedValueOnce({ _id: 'existing-cm', userId: validId2 })
			.mockResolvedValueOnce(null)
			.mockResolvedValueOnce({ _id: 'conflicted-cm', userId: validId3 });
		mockCommunityMemberSave.mockRejectedValueOnce({ code: 11000 });
		const resAddOk = createRes();
		await addCommunityMembers(
			{ body: { communityId: validId1, userIds: [validId2, validId3] } } as any,
			resAddOk
		);
		expect(resAddOk.status).toHaveBeenCalledWith(201);

		// addCommunityMembers: non-11000 error -> 500
		MockCommunityMember.findOne.mockResolvedValueOnce(null);
		mockCommunityMemberSave.mockRejectedValueOnce(new Error('boom'));
		const resAddErr = createRes();
		await addCommunityMembers(
			{ body: { communityId: validId1, userIds: [validId2] } } as any,
			resAddErr
		);
		expect(resAddErr.status).toHaveBeenCalledWith(500);

		// deleteCommunity: transactional success path (with groups)
		const endSession = jest.fn().mockResolvedValue(undefined);
		(mongoose as any).startSession = jest.fn().mockResolvedValueOnce({
			withTransaction: jest.fn().mockImplementation(async (fn: any) => fn()),
			endSession,
		});
		MockCommunity.findByIdAndDelete.mockResolvedValueOnce({ _id: validId1 });
		MockCommunityMember.deleteMany.mockResolvedValueOnce({ deletedCount: 2 });
		MockGroup.find.mockResolvedValueOnce([{ _id: validId2 }]);
		MockGroupMember.deleteMany.mockResolvedValueOnce({ deletedCount: 1 });
		MockMessage.deleteMany.mockResolvedValueOnce({ deletedCount: 3 });
		MockGroup.deleteMany.mockResolvedValueOnce({ deletedCount: 1 });

		const resDelTx = createRes();
		await deleteCommunity({ params: { communityId: validId1 } } as any, resDelTx);
		expect(resDelTx.status).toHaveBeenCalledWith(200);
		expect(endSession).toHaveBeenCalled();

		// deleteCommunity: non-tx error rethrow -> 500
		const endSession2 = jest.fn().mockResolvedValue(undefined);
		(mongoose as any).startSession = jest.fn().mockResolvedValueOnce({
			withTransaction: jest.fn().mockRejectedValueOnce(new Error('unexpected failure')),
			endSession: endSession2,
		});
		const resDelErr = createRes();
		await deleteCommunity({ params: { communityId: validId1 } } as any, resDelErr);
		expect(resDelErr.status).toHaveBeenCalledWith(500);
		expect(endSession2).toHaveBeenCalled();

		consoleSpy.mockRestore();
	});

	it('covers user.controller validation, 404, forbidden, reverse pending and error branches', async () => {
		const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

		// changeUserStatus invalid status
		const resBadStatus = createRes();
		await changeUserStatus({ user: { id: validId1 }, params: { status: 'invalid' } } as any, resBadStatus);
		expect(resBadStatus.status).toHaveBeenCalledWith(400);

		// editProfileImg invalid userId
		const resBadUid = createRes();
		await editProfileImg({ user: { id: 'not-an-object-id' } } as any, resBadUid);
		expect(resBadUid.status).toHaveBeenCalledWith(401);

		// editProfileImg user not found (404)
		MockUser.findById.mockReturnValueOnce({
			select: jest.fn().mockResolvedValueOnce(null),
		});
		const resNotFound = createRes();
		await editProfileImg(
			{ user: { id: validId1 }, file: { filename: 'p.png' } } as any,
			resNotFound
		);
		expect(resNotFound.status).toHaveBeenCalledWith(404);

		// editProfileImg deleteImageFromS3 error caught gracefully
		const userDoc = {
			_id: validId1,
			profileImgKey: 'old.png',
			profileImgUrl: '',
			save: jest.fn().mockResolvedValueOnce(true),
		};
		MockUser.findById.mockReturnValueOnce({
			select: jest.fn().mockResolvedValueOnce(userDoc),
		});
		mockDeleteImageFromS3.mockRejectedValueOnce(new Error('s3 err'));
		const resDelFail = createRes();
		await editProfileImg(
			{ user: { id: validId1 }, file: { filename: 'new.png' } } as any,
			resDelFail
		);
		expect(resDelFail.status).toHaveBeenCalledWith(200);

		// editProfileImg DB error -> 500
		MockUser.findById.mockReturnValueOnce({
			select: jest.fn().mockRejectedValueOnce(new Error('db err')),
		});
		const resSaveErr = createRes();
		await editProfileImg(
			{ user: { id: validId1 }, file: { filename: 'new.png' } } as any,
			resSaveErr
		);
		expect(resSaveErr.status).toHaveBeenCalledWith(500);

		// acceptFriendRequest forbidden
		MockFriendship.findById.mockResolvedValueOnce({
			_id: validId3,
			userId: validId2,
			friendId: validId2,
			status: 'pending',
		});
		const resForb = createRes();
		await acceptFriendRequest(
			{ user: { id: validId1 }, body: { friendshipId: validId3 }, app: { get: () => null } } as any,
			resForb
		);
		expect(resForb.status).toHaveBeenCalledWith(403);

		// acceptFriendRequest status not pending/accepted (e.g. blocked)
		MockFriendship.findById.mockResolvedValueOnce({
			_id: validId3,
			userId: validId2,
			friendId: validId1,
			status: 'blocked',
		});
		const resNotPending = createRes();
		await acceptFriendRequest(
			{ user: { id: validId1 }, body: { friendshipId: validId3 }, app: { get: () => null } } as any,
			resNotPending
		);
		expect(resNotPending.status).toHaveBeenCalledWith(400);

		// acceptFriendRequest pending -> accepted + reverse pending -> accepted + notifyUser rejection
		const pendingReq = {
			_id: validId3,
			userId: validId2,
			friendId: validId1,
			status: 'pending',
			save: jest.fn().mockResolvedValueOnce(true),
		};
		const reversePending = {
			userId: validId1,
			friendId: validId2,
			status: 'pending',
			save: jest.fn().mockResolvedValueOnce(true),
		};
		MockFriendship.findById.mockResolvedValueOnce(pendingReq);
		MockFriendship.findOne.mockResolvedValueOnce(reversePending);
		MockUser.findById.mockReturnValueOnce({
			select: jest.fn().mockResolvedValueOnce(null),
		});
		mockNotifyUser.mockRejectedValueOnce(new Error('notif err'));
		const resAccOk = createRes();
		await acceptFriendRequest(
			{ user: { id: validId1 }, body: { friendshipId: validId3 }, app: { get: () => null } } as any,
			resAccOk
		);
		expect(pendingReq.status).toBe('accepted');
		expect(reversePending.status).toBe('accepted');
		expect(resAccOk.status).toHaveBeenCalledWith(200);

		// sendFriendRequest notifyUser rejection handled
		MockFriendship.findOne.mockResolvedValueOnce(null);
		mockFriendshipSave.mockResolvedValueOnce(true);
		MockUser.findById.mockReturnValueOnce({
			select: jest.fn().mockResolvedValueOnce(null),
		});
		mockNotifyUser.mockRejectedValueOnce(new Error('notif fail'));
		const resSendOk = createRes();
		await sendFriendRequest(
			{ user: { id: validId1 }, body: { friendId: validId2 }, app: { get: () => null } } as any,
			resSendOk
		);
		expect(resSendOk.status).toHaveBeenCalledWith(201);

		consoleSpy.mockRestore();
	});

	it('covers group.controller catch blocks, validation branches, and editGroupImg error handling', async () => {
		const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

		MockGroupMember.find.mockRejectedValueOnce(new Error('err'));
		const r1 = createRes();
		await getMyGroups({ user: { id: validId1 } } as any, r1);
		expect(r1.status).toHaveBeenCalledWith(500);

		MockGroupMember.find.mockRejectedValueOnce(new Error('err'));
		const r2 = createRes();
		await getMyCommunityGroups({ user: { id: validId1 }, params: { communityId: validId2 } } as any, r2);
		expect(r2.status).toHaveBeenCalledWith(500);

		MockGroupMember.findOneAndUpdate.mockRejectedValueOnce(new Error('err'));
		const r3 = createRes();
		await markGroupAsRead({ user: { id: validId1 }, params: { groupId: validId2 } } as any, r3);
		expect(r3.status).toHaveBeenCalledWith(500);

		MockGroup.findById.mockRejectedValueOnce(new Error('err'));
		const r4 = createRes();
		await getGroupById({ params: { groupId: validId2 } } as any, r4);
		expect(r4.status).toHaveBeenCalledWith(500);

		MockGroupMember.findOne.mockRejectedValueOnce(new Error('err'));
		const r5 = createRes();
		await getMyGroupMember({ user: { id: validId1 }, params: { groupId: validId2 } } as any, r5);
		expect(r5.status).toHaveBeenCalledWith(500);

		MockGroupMember.find.mockReturnValueOnce({
			populate: jest.fn().mockRejectedValueOnce(new Error('err')),
		});
		const r6 = createRes();
		await getGroupMembers({ params: { groupId: validId2 } } as any, r6);
		expect(r6.status).toHaveBeenCalledWith(500);

		// createGroup invalid initialMembersIds
		const r7 = createRes();
		await createGroup(
			{
				user: { id: validId1 },
				body: { group: { topic: 'Valid' }, initialMembersIds: ['bad-id'] },
				app: { get: () => null },
			} as any,
			r7
		);
		expect(r7.status).toHaveBeenCalledWith(400);

		// createGroup catch
		mockGroupSave.mockRejectedValueOnce(new Error('save err'));
		const r8 = createRes();
		await createGroup(
			{
				user: { id: validId1 },
				body: { group: { topic: 'Valid' }, initialMembersIds: [] },
				app: { get: () => null },
			} as any,
			r8
		);
		expect(r8.status).toHaveBeenCalledWith(500);

		// addMembers invalid body
		const r9 = createRes();
		await addMembers({ body: { groupId: 'bad', userIds: [] }, app: { get: () => null } } as any, r9);
		expect(r9.status).toHaveBeenCalledWith(400);

		// addMembers notifyUser rejection + non-11000 save error
		const mockIo = {
			in: jest.fn().mockReturnValue({ socketsJoin: jest.fn(), emit: jest.fn() }),
			to: jest.fn().mockReturnValue({ emit: jest.fn() }),
		};
		MockGroup.findById.mockResolvedValueOnce({ _id: validId1, topic: 'G' });
		MockGroupMember.findOne.mockResolvedValueOnce(null);
		mockGroupMemberSave.mockResolvedValueOnce(true);
		mockNotifyUser.mockRejectedValueOnce(new Error('notif err'));
		const r10 = createRes();
		await addMembers(
			{ body: { groupId: validId1, userIds: [validId2] }, app: { get: () => mockIo } } as any,
			r10
		);
		expect(r10.status).toHaveBeenCalledWith(201);

		MockGroup.findById.mockResolvedValueOnce({ _id: validId1 });
		MockGroupMember.findOne.mockResolvedValueOnce(null);
		mockGroupMemberSave.mockRejectedValueOnce(new Error('fatal'));
		const r11 = createRes();
		await addMembers(
			{ body: { groupId: validId1, userIds: [validId2] }, app: { get: () => mockIo } } as any,
			r11
		);
		expect(r11.status).toHaveBeenCalledWith(500);

		// changeGroupInfo catch
		MockGroup.findByIdAndUpdate.mockRejectedValueOnce(new Error('err'));
		const r12 = createRes();
		await changeGroupInfo({ body: { groupId: validId1, topic: 'Ok' } } as any, r12);
		expect(r12.status).toHaveBeenCalledWith(500);

		// editTopic catch
		MockGroup.findByIdAndUpdate.mockRejectedValueOnce(new Error('err'));
		const r13 = createRes();
		await editTopic({ params: { groupId: validId1 }, body: { topic: 'Ok' } } as any, r13);
		expect(r13.status).toHaveBeenCalledWith(500);

		// editGroupImg 404, deleteImageFromS3 error, catch
		MockGroup.findById.mockReturnValueOnce({
			select: jest.fn().mockResolvedValueOnce(null),
		});
		const r14 = createRes();
		await editGroupImg({ params: { groupId: validId1 }, file: { filename: 'g.png' } } as any, r14);
		expect(r14.status).toHaveBeenCalledWith(404);

		const grpDoc = {
			_id: validId1,
			groupImgKey: 'old.png',
			groupImgUrl: '',
			save: jest.fn().mockResolvedValueOnce(true),
		};
		MockGroup.findById.mockReturnValueOnce({
			select: jest.fn().mockResolvedValueOnce(grpDoc),
		});
		mockDeleteImageFromS3.mockRejectedValueOnce(new Error('s3 err'));
		const r15 = createRes();
		await editGroupImg({ params: { groupId: validId1 }, file: { filename: 'g2.png' } } as any, r15);
		expect(r15.status).toHaveBeenCalledWith(200);

		MockGroup.findById.mockReturnValueOnce({
			select: jest.fn().mockRejectedValueOnce(new Error('db err')),
		});
		const r16 = createRes();
		await editGroupImg({ params: { groupId: validId1 }, file: { filename: 'g3.png' } } as any, r16);
		expect(r16.status).toHaveBeenCalledWith(500);

		// makeGroupAdmin, deleteGroup, deleteGroupMember, leaveGroup catch blocks
		MockGroupMember.findByIdAndUpdate.mockRejectedValueOnce(new Error('err'));
		const r17 = createRes();
		await makeGroupAdmin({ params: { groupMemberId: validId1 } } as any, r17);
		expect(r17.status).toHaveBeenCalledWith(500);

		MockGroup.findByIdAndDelete.mockRejectedValueOnce(new Error('err'));
		const r18 = createRes();
		await deleteGroup({ params: { groupId: validId1 } } as any, r18);
		expect(r18.status).toHaveBeenCalledWith(500);

		MockGroupMember.findByIdAndDelete.mockRejectedValueOnce(new Error('err'));
		const r19 = createRes();
		await deleteGroupMember({ params: { groupMemberId: validId1 }, app: { get: () => null } } as any, r19);
		expect(r19.status).toHaveBeenCalledWith(500);

		MockGroupMember.findOneAndDelete.mockRejectedValueOnce(new Error('err'));
		const r20 = createRes();
		await leaveGroup({ user: { id: validId1 }, params: { groupId: validId2 }, app: { get: () => null } } as any, r20);
		expect(r20.status).toHaveBeenCalledWith(500);

		consoleSpy.mockRestore();
	});
});
