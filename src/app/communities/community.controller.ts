import { Request, Response } from 'express';
import mongoose from 'mongoose';
import Community from './community.model';
import CommunityMember from './communityMember.model';
import Group from '../groups/group.model';
import GroupMember from '../groups/groupMember.model';
import Message from '../messages/message.model';
import Status from '../interfaces/Status';
import { getRandomAstronomicalAvatar } from '../shared/defaultAvatars';

export const getMyCommunities = async (req: Request, res: Response) => {
	const userId = req.user.id;
	try {
		const communityMembers = await CommunityMember.find({ userId: userId });
		const communityIds = communityMembers.map((t) => t.communityId);
		const myCommunitys = await Community.find({ _id: { $in: communityIds } });
		return res.status(Status.SUCCESS).json(myCommunitys);
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error', e });
	}
};
export const getCommunityMembers = async (req: Request, res: Response) => {
	const communityId = req.params.communityId;
	try{
		const communtiyMembers = await CommunityMember.find({communityId}).populate('userId')
		return res.status(Status.SUCCESS).json(communtiyMembers);
	}catch(e){
		return res.status(Status.INTERNAL_ERROR).json(e);
	}
};
export const getCommunityById = async (req: Request, res: Response) => {
	const communityId = req.params.communityId;
	try {
		const community = await Community.findById(communityId);
		return res.status(Status.SUCCESS).json({ community: community });
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error', e });
	}
};

export const createCommunity = async (req: Request, res: Response) => {
	const { initialMembersIds, community } = req.body;
	const userId = req.user.id;

	// Validation: communityName is required and not empty
	if (
		!community?.communityName ||
		typeof community.communityName !== 'string' ||
		community.communityName.trim().length === 0
	) {
		return res.status(Status.BAD_REQUEST).json({ error: 'Community name is required' });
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

	const safeInitialMembers = Array.isArray(initialMembersIds)
		? Array.from(
				new Set(
					initialMembersIds
						.map((id) => String(id))
						.filter((id) => id !== userId.toString())
				)
			)
		: [];

	try {
		const newCommunity = new Community({
			communityName: community.communityName.trim(),
			...(typeof community.description === 'string'
				? { description: community.description }
				: {}),
			communityImgUrl:
				typeof community.communityImgUrl === 'string' && community.communityImgUrl
					? community.communityImgUrl
					: getRandomAstronomicalAvatar(),
		});
		await newCommunity.save();

		const communityId = newCommunity._id;
		const newCommunityMember = new CommunityMember({
			userId,
			communityId,
			role: 'admin',
		});
		await newCommunityMember.save();

		for (const memberId of safeInitialMembers) {
			const existing = await CommunityMember.findOne({
				userId: memberId,
				communityId,
			});
			if (!existing) {
				const newMember = new CommunityMember({
					userId: memberId,
					communityId,
					role: 'member',
				});
				await newMember.save();
			}
		}
		return res.status(Status.CREATED).json(newCommunity);
	} catch (e) {
		console.error('Error creating community:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const addCommunityMembers = async (req: Request, res: Response) => {
	const { communityId, userIds } = req.body;
	if (
		typeof communityId !== 'string' ||
		!mongoose.isValidObjectId(communityId) ||
		!Array.isArray(userIds) ||
		userIds.some((id) => typeof id !== 'string' || !mongoose.isValidObjectId(id))
	) {
		return res
			.status(Status.BAD_REQUEST)
			.json({ error: 'Valid communityId and userIds ObjectId array are required' });
	}
	const safeCommunityId = new mongoose.Types.ObjectId(communityId).toString();
	try {
		const communityMembers = [];
		for (const rawUserId of userIds) {
			const safeUserId = new mongoose.Types.ObjectId(rawUserId).toString();
			const existing = await CommunityMember.findOne({
				communityId: safeCommunityId,
				userId: safeUserId,
			});
			if (existing) {
				communityMembers.push(existing);
				continue;
			}
			const communityMember = new CommunityMember({
				communityId: safeCommunityId,
				userId: safeUserId,
				role: 'member',
			});
			try {
				await communityMember.save();
				communityMembers.push(communityMember);
			} catch (saveErr: any) {
				if (saveErr?.code === 11000) {
					const conflicted = await CommunityMember.findOne({
						communityId: safeCommunityId,
						userId: safeUserId,
					});
					if (conflicted) {
						communityMembers.push(conflicted);
						continue;
					}
				}
				throw saveErr;
			}
		}
		return res.status(Status.CREATED).json(communityMembers);
	} catch (e) {
		console.error('Error adding community members:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const changeCommunityInfo = async (req: Request, res: Response) => {
	const { communityId, communityName, communityImgUrl } = req.body;

	try {
		const changedCommunity = await Community.findByIdAndUpdate(
			communityId,
			{ communityName, communityImgUrl },
			{ new: true }
		);
		return res
			.status(Status.SUCCESS)
			.json({ changedCommunity: changedCommunity });
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error', e });
	}
};

const performCommunityDelete = async (
	communityId: string,
	session?: mongoose.ClientSession
) => {
	const opts = session ? { session } : undefined;
	const deletedCommunity = await Community.findByIdAndDelete(communityId, opts);
	const deletedCommunityMembers = await CommunityMember.deleteMany(
		{ communityId },
		opts
	);
	const communityGroups = await Group.find({ communityId }, null, opts);
	const groupIds = communityGroups.map((g) => g._id);
	if (groupIds.length > 0) {
		await GroupMember.deleteMany({ groupId: { $in: groupIds } }, opts);
		await Message.deleteMany({ groupId: { $in: groupIds } }, opts);
		await Group.deleteMany({ _id: { $in: groupIds } }, opts);
	}
	return { deletedCommunity, deletedCommunityMembers };
};

export const deleteCommunity = async (req: Request, res: Response) => {
	const { communityId } = req.params;
	if (typeof communityId !== 'string' || !mongoose.isValidObjectId(communityId)) {
		return res.status(Status.BAD_REQUEST).json({ error: 'Valid communityId is required' });
	}
	const safeCommunityId = String(communityId);
	const session = await mongoose.startSession();
	try {
		let result: { deletedCommunity: any; deletedCommunityMembers: any } = {
			deletedCommunity: null,
			deletedCommunityMembers: null,
		};
		try {
			await session.withTransaction(async () => {
				result = await performCommunityDelete(safeCommunityId, session);
			});
		} catch (txErr: any) {
			const msg = txErr instanceof Error ? txErr.message : '';
			if (txErr?.code === 20 || msg.includes('Transaction numbers')) {
				result = await performCommunityDelete(safeCommunityId);
			} else {
				throw txErr;
			}
		}
		return res.status(Status.SUCCESS).json({
			deletedCommunity: result.deletedCommunity,
			deletedCommunityMembers: result.deletedCommunityMembers,
		});
	} catch (e) {
		console.error('Error deleting community:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	} finally {
		await session.endSession();
	}
};

export const deleteCommunityMember = async (req: Request, res: Response) => {
	const { communityId, userId } = req.params;
	try {
		const deletedCommunityMember = await CommunityMember.findOneAndDelete({
			communityId,
			userId,
		});
		if (!deletedCommunityMember) {
			return res.status(Status.NOT_FOUND).json({ error: 'Community member not found' });
		}
		return res
			.status(Status.SUCCESS)
			.json({ deletedCommunityMember: deletedCommunityMember });
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error', e });
	}
};
