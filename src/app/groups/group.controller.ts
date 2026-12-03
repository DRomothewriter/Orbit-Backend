import mongoose from 'mongoose';
import Group from './group.model';
import GroupMember from './groupMember.model';
import CommunityMember from '../communities/communityMember.model';

import { Request, Response } from 'express';
import Status from '../interfaces/Status';
import Message from '../messages/message.model';
import {
	deleteImageFromS3,
	resolveUploadedFileKey,
	resolveUploadedFileUrl,
} from '../middlewares/s3';
import { notifyUser } from '../notifications/notification.service';
import { NotificationType } from '../notifications/notification.model';
import { connectedSockets } from '../../socket';
import { getRandomAstronomicalAvatar } from '../shared/defaultAvatars';
import { logUserAction } from '../../services/activityLogger.service';

const joinUserSocketsToGroup = (io: any, userId: string | number, groupId: string) => {
	if (!io?.sockets?.sockets) return;
	const matchingSockets = connectedSockets.filter(
		(cS) => cS.userId?.toString() === userId.toString()
	);
	for (const entry of matchingSockets) {
		const sock = io.sockets.sockets.get(entry.socketId);
		if (sock) {
			sock.join(groupId);
		}
	}
};

export const getAllMyGroups = async (req: Request, res: Response) => {
	const userId = req.user.id;
	try {
		const groupMembers = await GroupMember.find({ userId: userId });
		const groupIds = groupMembers.map((gM) => gM.groupId);

		const myGroups = await Group.find({ _id: { $in: groupIds } });

		return res.status(Status.SUCCESS).json(myGroups);
	} catch (e) {
		console.error('Error in getAllMyGroups:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

const enrichGroupsForUser = async (
	groups: any[],
	memberships: any[],
	userId: string | number
) => {
	const lastReadByGroupId = new Map<string, Date | undefined>();
	for (const membership of memberships) {
		lastReadByGroupId.set(
			membership.groupId.toString(),
			membership.lastReadAt ?? membership.createdAt
		);
	}

	const nonCommunityGroupIds = groups
		.filter((g) => !g.communityId)
		.map((g) => g._id);

	const dmAvatarByGroupId = new Map<string, string>();
	const directGroupIds = new Set<string>();
	if (nonCommunityGroupIds.length > 0) {
		const dmMembers = await GroupMember.find({
			groupId: { $in: nonCommunityGroupIds },
		})
			.populate('userId', 'username profileImgUrl')
			.lean();

		const membersByGroup = new Map<string, any[]>();
		for (const member of dmMembers) {
			const gId = member.groupId.toString();
			const list = membersByGroup.get(gId) ?? [];
			list.push(member);
			membersByGroup.set(gId, list);
		}

		for (const [gId, members] of membersByGroup.entries()) {
			if (members.length === 2) {
				directGroupIds.add(gId);
				const other = members.find(
					(m) => m.userId?._id?.toString() !== userId.toString()
				);
				if (other?.userId?.profileImgUrl) {
					dmAvatarByGroupId.set(gId, other.userId.profileImgUrl);
				}
			}
		}
	}

	const groupIds = groups.map((g) => g._id);
	const latestByGroupId = new Map<string, any>();
	const unreadCountByGroupId = new Map<string, number>();
	if (groupIds.length > 0) {
		const latestStats = await Message.aggregate([
			{ $match: { groupId: { $in: groupIds } } },
			{ $sort: { createdAt: -1 } },
			{
				$group: {
					_id: '$groupId',
					latestMessage: { $first: '$$ROOT' },
				},
			},
		]);
		for (const row of latestStats) {
			latestByGroupId.set(row._id.toString(), row.latestMessage ?? null);
		}

		await Promise.all(
			groups.map(async (group) => {
				const gId = group._id.toString();
				const lastReadAt = lastReadByGroupId.get(gId);
				const filter: Record<string, any> = {
					groupId: group._id,
					userId: { $ne: userId },
				};
				if (lastReadAt) {
					filter.createdAt = { $gt: new Date(lastReadAt) };
				}
				const count = await Message.countDocuments(filter);
				unreadCountByGroupId.set(gId, count);
			})
		);
	}

	const enriched = groups.map((group) => {
		const gId = group._id.toString();
		const populatedLastMessage =
			group.lastMessage &&
			group.lastMessage.groupId?.toString() === gId
				? group.lastMessage
				: null;
		const lastMessage = populatedLastMessage ?? latestByGroupId.get(gId) ?? null;
		const unreadCount = unreadCountByGroupId.get(gId) ?? 0;

		const resolvedImgUrl =
			group.groupImgUrl || dmAvatarByGroupId.get(gId) || '';

		return {
			...group,
			groupImgUrl: resolvedImgUrl,
			lastMessage,
			unreadCount,
			isDirect: directGroupIds.has(gId),
		};
	});

	return enriched.sort((a, b) => {
		const timeA = new Date(
			a.lastMessage?.createdAt || a.updatedAt || a.createdAt || 0
		).getTime();
		const timeB = new Date(
			b.lastMessage?.createdAt || b.updatedAt || b.createdAt || 0
		).getTime();
		return timeB - timeA;
	});
};

//DMs
export const getMyGroups = async (req: Request, res: Response) => {
	const userId = req.user.id;
	try {
		const groupMembers = await GroupMember.find({ userId: userId });
		const groupIds = groupMembers.map((gM) => gM.groupId);

		const myGroups = await Group.find({
			_id: { $in: groupIds },
			communityId: { $exists: false },
		})
			.populate('lastMessage')
			.lean();

		const enriched = await enrichGroupsForUser(myGroups, groupMembers, userId);
		return res.status(Status.SUCCESS).json(enriched);
	} catch (e) {
		console.error('Error in getMyGroups:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const getMyCommunityGroups = async (req: Request, res: Response) => {
	const userId = req.user.id;
	const communityId = req.params.communityId;
	try {
		const groupMembers = await GroupMember.find({ userId: userId });
		const groupIds = groupMembers.map((gM) => gM.groupId);

		const myCommunityGroups = await Group.find({
			_id: { $in: groupIds },
			communityId: communityId,
		})
			.populate('lastMessage')
			.lean();

		const enriched = await enrichGroupsForUser(
			myCommunityGroups,
			groupMembers,
			userId
		);
		return res.status(Status.SUCCESS).json(enriched);
	} catch (e) {
		console.error('Error in getMyCommunityGroups:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const markGroupAsRead = async (req: Request, res: Response) => {
	const userId = req.user.id;
	const { groupId } = req.params;
	if (typeof groupId !== 'string' || !mongoose.isValidObjectId(groupId)) {
		return res
			.status(Status.BAD_REQUEST)
			.json({ error: 'Valid groupId is required' });
	}
	try {
		const updated = await GroupMember.findOneAndUpdate(
			{ groupId: String(groupId), userId },
			{ lastReadAt: new Date() },
			{ new: true }
		);
		if (!updated) {
			return res
				.status(Status.NOT_FOUND)
				.json({ error: 'groupMember not found' });
		}
		return res.status(Status.SUCCESS).json(updated);
	} catch (e) {
		console.error('Error in markGroupAsRead:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const getGroupById = async (req: Request, res: Response) => {
	const groupId = req.params.groupId;
	try {
		const group = await Group.findById(groupId);
		if (!group)
			return res.status(Status.NOT_FOUND).json({ message: 'Group not found' });
		return res.status(Status.SUCCESS).json(group);
	} catch (e) {
		console.error('Error in getGroupById:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const getMyGroupMember = async (req: Request, res: Response) => {
	const groupId = req.params.groupId;
	const userId = req.user.id;
	try {
		const myGroupMember = await GroupMember.findOne({ groupId, userId });
		if (!myGroupMember)
			return res
				.status(Status.NOT_FOUND)
				.json({ error: 'groupMember not found' });
		return res.status(Status.SUCCESS).json(myGroupMember);
	} catch (e) {
		console.error('Error in getMyGroupMember:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const getGroupMembers = async (req: Request, res: Response) => {
	const groupId = req.params.groupId;
	try {
		const groupMembers = await GroupMember.find({ groupId: groupId }).populate(
			'userId'
		);
		if (!groupMembers || !groupMembers.length)
			return res
				.status(Status.NOT_FOUND)
				.json({ message: 'No group members found' });
		return res.status(Status.SUCCESS).json(groupMembers);
	} catch (e) {
		console.error('Error in getGroupMembers:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const createGroup = async (req: Request, res: Response) => {
	const userId = req.user.id;
	const { initialMembersIds, group } = req.body;
	const io = req.app.get('io');

	// Validation: topic is required and not empty
	if (!group?.topic || typeof group.topic !== 'string' || group.topic.trim().length === 0) {
		return res.status(Status.BAD_REQUEST).json({ error: 'Group topic is required' });
	}

	if (initialMembersIds !== undefined) {
		if (
			!Array.isArray(initialMembersIds) ||
			initialMembersIds.some((id) => typeof id !== 'string' || !mongoose.isValidObjectId(id))
		) {
			return res
				.status(Status.BAD_REQUEST)
				.json({ error: 'initialMembersIds must be an array of valid ObjectIds' });
		}
	}

	if (group.communityId !== undefined && group.communityId !== null && group.communityId !== '') {
		if (typeof group.communityId !== 'string' || !mongoose.isValidObjectId(group.communityId)) {
			return res.status(Status.BAD_REQUEST).json({ error: 'Invalid communityId' });
		}
	}

	try {
		if (group.communityId) {
			const communityMembership = await CommunityMember.findOne({
				communityId: String(group.communityId),
				userId,
			});
			if (!communityMembership) {
				return res
					.status(Status.FORBIDDEN)
					.json({ error: 'You must be a member of this community' });
			}
		}

		const safeInitialMembers = Array.isArray(initialMembersIds)
			? Array.from(
					new Set(
						initialMembersIds
							.map((id) => String(id))
							.filter((id) => id !== userId.toString())
					)
				)
			: [];

		const isDirectChat = !group?.communityId && safeInitialMembers.length === 1;
		if (isDirectChat) {
			const friendId = safeInitialMembers[0];
			const currentUserMemberships = await GroupMember.find({ userId });
			const friendMemberships = await GroupMember.find({ userId: friendId });

			const currentUserGroupIds = new Set(
				currentUserMemberships.map((member) => member.groupId.toString())
			);
			const sharedGroupIds = friendMemberships
				.map((member) => member.groupId.toString())
				.filter((groupId) => currentUserGroupIds.has(groupId));

			for (const candidateGroupId of sharedGroupIds) {
				const existingDirectChat = await Group.findOne({
					_id: candidateGroupId,
					communityId: { $exists: false },
				});

				if (!existingDirectChat) {
					continue;
				}

				const members = await GroupMember.find({ groupId: candidateGroupId });
				const memberIds = members.map((member) => member.userId.toString());

				if (
					members.length === 2 &&
					memberIds.includes(userId.toString()) &&
					memberIds.includes(friendId.toString())
				) {
					const payload =
						typeof existingDirectChat.toObject === 'function'
							? existingDirectChat.toObject()
							: existingDirectChat;
					return res.status(Status.CONFLICT).json({
						error: 'Ya existe un chat individual con este usuario. No se pueden crear chats individuales duplicados.',
						code: 'DUPLICATE_DIRECT_CHAT',
						existingGroup: { ...payload, isDirect: true },
					});
				}
			}
		}

		const newGroup = new Group({
			topic: group.topic.trim(),
			...(typeof group.description === 'string' ? { description: group.description } : {}),
			...(group.communityId ? { communityId: String(group.communityId) } : {}),
			...(isDirectChat ? {} : { groupImgUrl: getRandomAstronomicalAvatar() }),
		});
		await newGroup.save();

		const groupId = newGroup._id.toString();
		const newMember = new GroupMember({ userId, groupId, role: 'admin' });
		try {
			await newMember.save();
		} catch (saveErr: any) {
			if (saveErr?.code !== 11000) throw saveErr;
		}

		joinUserSocketsToGroup(io, userId, groupId);

		// Agregar los miembros iniciales (excluyendo al creador para evitar duplicados o auto-notificaciones)
		for (const memberId of safeInitialMembers) {
			const existing = await GroupMember.findOne({ userId: memberId, groupId });
			if (!existing) {
				const memberDoc = new GroupMember({
					userId: memberId,
					groupId,
					role: 'member',
				});
				try {
					await memberDoc.save();
				} catch (saveErr: any) {
					if (saveErr?.code !== 11000) throw saveErr;
				}
			}
			joinUserSocketsToGroup(io, memberId, groupId);
		}

		const createdPayload =
			typeof newGroup.toObject === 'function' ? newGroup.toObject() : newGroup;
		const createdGroupResponse = {
			...createdPayload,
			isDirect: isDirectChat,
		};

		Promise.all(
			safeInitialMembers.map(async (receiverId) => {
				await notifyUser(
					receiverId as any,
					NotificationType.ADDED_TO_GROUP,
					createdGroupResponse,
					io
				);
			})
		).catch((err) => console.error('Error notifying group members:', err));

		const groupActor = String(req.user?.email || userId);
		void logUserAction({
			action: 'group_created',
			actor: groupActor,
			target: newGroup.topic,
			message: `usuario "${groupActor}" creó grupo "${newGroup.topic}"`,
			metadata: { groupId, isDirect: isDirectChat },
		});

		return res.status(Status.CREATED).json(createdGroupResponse);
	} catch (e) {
		console.error('Error in createGroup:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const addMembers = async (req: Request, res: Response) => {
	const { groupId, userIds } = req.body;
	const io = req.app.get('io');
	if (
		typeof groupId !== 'string' ||
		!mongoose.isValidObjectId(groupId) ||
		!Array.isArray(userIds) ||
		userIds.some((id) => typeof id !== 'string' || !mongoose.isValidObjectId(id))
	) {
		return res
			.status(Status.BAD_REQUEST)
			.json({ error: 'Valid groupId and userIds ObjectId array are required' });
	}
	const safeGroupId = new mongoose.Types.ObjectId(groupId).toString();
	try {
		const members = [];
		const group = await Group.findById(safeGroupId);
		for (const rawUserId of userIds) {
			const safeTargetUserId = new mongoose.Types.ObjectId(rawUserId).toString();
			const existing = await GroupMember.findOne({
				groupId: safeGroupId,
				userId: safeTargetUserId,
			});
			if (existing) {
				members.push(existing);
				continue;
			}
			const member = new GroupMember({
				groupId: safeGroupId,
				userId: safeTargetUserId,
				role: 'member',
			});
			try {
				await member.save();
				members.push(member);
			} catch (saveErr: any) {
				if (saveErr?.code === 11000) {
					const conflicted = await GroupMember.findOne({
						groupId: safeGroupId,
						userId: safeTargetUserId,
					});
					if (conflicted) {
						members.push(conflicted);
						continue;
					}
				}
				throw saveErr;
			}

			joinUserSocketsToGroup(io, safeTargetUserId, safeGroupId);
			if (group && io) {
				await notifyUser(
					safeTargetUserId as any,
					NotificationType.ADDED_TO_GROUP,
					group,
					io
				).catch((err) => console.error('Error notifying added member:', err));
			}
		}
		return res.status(Status.CREATED).json(members);
	} catch (e) {
		console.error('Error in addMembers:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const changeGroupInfo = async (req: Request, res: Response) => {
	const { groupId, topic } = req.body;
	if (typeof groupId !== 'string' || !mongoose.isValidObjectId(groupId)) {
		return res
			.status(Status.BAD_REQUEST)
			.json({ error: 'Valid groupId is required' });
	}
	if (typeof topic !== 'string' || topic.trim().length === 0) {
		return res
			.status(Status.BAD_REQUEST)
			.json({ error: 'Group topic is required' });
	}
	try {
		const changedGroup = await Group.findByIdAndUpdate(
			String(groupId),
			{ topic: topic.trim() },
			{ new: true }
		);
		return res.status(Status.SUCCESS).json({ changedGroup: changedGroup });
	} catch (e) {
		console.error('Error in changeGroupInfo:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const editTopic = async (req: Request, res: Response) => {
	const groupId = req.params.groupId;
	const topic = req.body.topic;
	try {
		const newGroup = await Group.findByIdAndUpdate(
			groupId,
			{ topic },
			{ new: true }
		);
		if (!newGroup)
			return res.status(Status.NOT_FOUND).json({ message: 'Group not found' });
		return res.status(Status.SUCCESS).json(newGroup.topic);
	} catch (e) {
		console.error('Error in editTopic:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const editGroupImg = async (req: Request, res: Response) => {
	const file = req.file as Express.MulterS3.File;
	const groupId = req.params.groupId;
	if (typeof groupId !== 'string' || !mongoose.isValidObjectId(groupId)) {
		return res.status(Status.BAD_REQUEST).json({ error: 'Valid groupId is required' });
	}
	const safeGroupId = new mongoose.Types.ObjectId(groupId).toString();
	if (!file) {
		return res.status(Status.BAD_REQUEST).json({ error: 'No image uploaded' });
	}
	try {
		const imageUrl = String(resolveUploadedFileUrl(req, file));
		const imageKey = String(resolveUploadedFileKey(file));
		const group = await Group.findById(safeGroupId).select('+groupImgKey');
		if (!group)
			return res.status(Status.NOT_FOUND).json({ message: 'Group not found' });
		const previousKey = group.groupImgKey;
		group.groupImgUrl = imageUrl;
		group.groupImgKey = imageKey;
		await group.save();
		if (previousKey) {
			await deleteImageFromS3(previousKey).catch((err) =>
				console.error('Error deleting old group image:', err)
			);
		}
		return res.status(Status.SUCCESS).json(imageUrl);
	} catch (e) {
		console.error('Error in editGroupImg:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const makeGroupAdmin = async (req: Request, res: Response) => {
	const { groupMemberId } = req.params;
	try {
		const newAdmin = await GroupMember.findByIdAndUpdate(
			groupMemberId,
			{ role: 'admin' },
			{ new: true }
		);
		if (!newAdmin)
			return res
				.status(Status.NOT_FOUND)
				.json({ message: 'Group Member not found' });
		return res.status(Status.SUCCESS).json(newAdmin);
	} catch (e) {
		console.error('Error in makeGroupAdmin:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const deleteGroup = async (req: Request, res: Response) => {
	const { groupId } = req.params;
	try {
		const deletedGroup = await Group.findByIdAndDelete(groupId);
		const deletedMembers = await GroupMember.deleteMany({ groupId: groupId });
		await Message.deleteMany({ groupId: groupId });
		return res
			.status(Status.SUCCESS)
			.json({ deletedGroup: deletedGroup, deletedMembers: deletedMembers });
	} catch (e) {
		console.error('Error in deleteGroup:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const deleteGroupMember = async (req: Request, res: Response) => {
	const { groupMemberId } = req.params;
	if (typeof groupMemberId !== 'string' || !mongoose.isValidObjectId(groupMemberId)) {
		return res
			.status(Status.BAD_REQUEST)
			.json({ error: 'Valid groupMemberId is required' });
	}
	try {
		const io = req.app.get('io');
		const deletedMember = await GroupMember.findByIdAndDelete(String(groupMemberId));
		if (deletedMember && io) {
			io.in(deletedMember.userId.toString()).socketsLeave(
				deletedMember.groupId.toString()
			);
		}
		//Mandar notificación
		return res.status(Status.SUCCESS).json({ deletedMember: deletedMember });
	} catch (e) {
		console.error('Error in deleteGroupMember:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const leaveGroup = async (req: Request, res: Response) => {
	const { groupId } = req.params;
	const userId = req.user.id;
	try {
		const io = req.app.get('io');
		const deletedMember = await GroupMember.findOneAndDelete({
			groupId,
			userId,
		});
		if (deletedMember && io) {
			io.in(userId.toString()).socketsLeave(groupId.toString());
		}
		return res.status(Status.SUCCESS).json(deletedMember);
	} catch (e) {
		console.error('Error in leaveGroup:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};
