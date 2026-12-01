import mongoose from 'mongoose';
import User from './user.model';
import Friendship from './friendship.model';
import { Request, Response } from 'express';
import Status from '../interfaces/Status';
import { notifyUser } from '../notifications/notification.service';
import { NotificationType } from '../notifications/notification.model';
import {
	deleteImageFromS3,
	resolveUploadedFileKey,
	resolveUploadedFileUrl,
} from '../middlewares/s3';
import { isDefaultAstronomicalAvatar } from '../shared/defaultAvatars';

export const getAllUsers = async (req: Request, res: Response) => {
	try {
		const users = await User.find().select('_id username');
		return res.status(Status.SUCCESS).json({ users: users });
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const getMyUser = async (req: Request, res: Response) => {
	if (!req.user) {
		return res.status(Status.UNAUTHORIZED).json({ error: 'No autenticado' });
	}
	try {
		const user = await User.findById(req.user.id);
		return res.status(Status.SUCCESS).json(user);
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const getUserById = async (req: Request, res: Response) => {
	const userId = req.params.userId;
	try {
		const user = await User.findById(userId);
		return res.status(Status.SUCCESS).json({ user: user });
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

const escapeRegex = (str: string): string =>
	str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const searchUsers = async (req: Request, res: Response) => {
	const rawUsername = typeof req.query.username === 'string' ? req.query.username : '';
	const username = escapeRegex(rawUsername);
	const userId = req.user.id;
	try {
		const users = await User.find({
			username: { $regex: username, $options: 'i' },
			_id: { $ne: userId}
		}).select('_id username email profileImgUrl');
		return res.status(Status.SUCCESS).json(users);
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const modifyUser = async (req: Request, res: Response) => {
	const authUserId = req.user?.id;
	const { username, profileImgUrl } = req.body;
	if (!authUserId) {
		return res.status(Status.UNAUTHORIZED).json({ error: 'No autenticado' });
	}
	const updates: Record<string, any> = {};
	if (typeof username === 'string' && username.trim()) updates.username = username.trim();
	if (typeof profileImgUrl === 'string') updates.profileImgUrl = profileImgUrl;
	try {
		const user = await User.findByIdAndUpdate(
			authUserId,
			updates,
			{ new: true }
		);
		if (!user)
			return res.status(Status.NOT_FOUND).json({ Message: 'User not found' });
		return res.status(Status.SUCCESS).json({ updatedUser: user });
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const editUsername = async (req: Request, res: Response) => {
	const username = req.body.username;
	const userId = req.user.id;
	try {
		const user = await User.findByIdAndUpdate(
			userId,
			{ username: username },
			{ new: true }
		);
		if (!user)
			return res.status(Status.NOT_FOUND).json({ Message: 'User not found' });
		return res.status(Status.SUCCESS).json(user);
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const deleteUser = async (req: Request, res: Response) => {
	const userId = req.params.userId;
	if (!req.user || req.user.id.toString() !== userId.toString()) {
		return res.status(Status.FORBIDDEN).json({ error: 'Forbidden' });
	}
	try {
		const deletedUser = await User.findByIdAndDelete(userId);
		return res.status(Status.SUCCESS).json({ deletedUser: deletedUser });
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const sendFriendRequest = async (req: Request, res: Response) => {
	const userId = req.user.id;
	const { friendId } = req.body;
	const io = req.app.get('io');
	if (
		typeof friendId !== 'string' ||
		!mongoose.isValidObjectId(friendId) ||
		friendId.toString() === userId.toString()
	) {
		return res
			.status(Status.BAD_REQUEST)
			.json({ error: 'No puedes enviarte solicitud a ti mismo' });
	}
	const safeFriendId = String(friendId);
	try {
		const exists = await Friendship.findOne({
			$or: [
				{ userId, friendId: safeFriendId },
				{ userId: safeFriendId, friendId: userId },
			],
		});
		if (exists)
			return res
				.status(Status.CONFLICT)
				.json({ error: 'Solicitud ya enviada' });
		const friendship = new Friendship({
			userId,
			friendId: safeFriendId,
			status: 'pending',
		});
		await friendship.save();
		const sender = await User.findById(userId).select('_id username profileImgUrl email');
		const friendshipWUser = {
			...(typeof friendship.toObject === 'function' ? friendship.toObject() : friendship),
			userId: sender || req.user,
		};
		//notification
		await notifyUser(safeFriendId as any, NotificationType.FRIEND_REQUEST, friendshipWUser, io).catch(
			(err) => console.error('Error notifying friend request:', err)
		);

		return res.status(Status.CREATED).json({ friendship });
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const acceptFriendRequest = async (req: Request, res: Response) => {
	const userId = req.user.id;
	const { friendshipId } = req.body;
	const io = req.app.get('io');
	if (typeof friendshipId !== 'string' || !mongoose.isValidObjectId(friendshipId)) {
		return res
			.status(Status.BAD_REQUEST)
			.json({ error: 'Valid friendshipId is required' });
	}
	try {
		const existing = await Friendship.findById(String(friendshipId));
		if (!existing)
			return res.status(Status.NOT_FOUND).json({ error: 'Request not found' });
		if (existing.friendId.toString() !== userId.toString()) {
			return res.status(Status.FORBIDDEN).json({ error: 'Forbidden' });
		}
		if (existing.status !== 'pending' && existing.status !== 'accepted') {
			return res.status(Status.BAD_REQUEST).json({ error: 'Request is not pending' });
		}

		if (existing.status === 'pending') {
			existing.status = 'accepted';
			await existing.save();
		}

		const requesterId = String(existing.userId);
		let reverseFriendship = await Friendship.findOne({
			userId: userId,
			friendId: requesterId,
		});
		if (!reverseFriendship) {
			reverseFriendship = new Friendship({
				userId: userId,
				friendId: requesterId,
				status: 'accepted',
			});
			await reverseFriendship.save();
		} else if (
			reverseFriendship.status !== 'blocked' &&
			reverseFriendship.status !== 'muted' &&
			reverseFriendship.status !== 'accepted'
		) {
			reverseFriendship.status = 'accepted';
			await reverseFriendship.save();
		}

		const accepter = await User.findById(userId).select('_id username profileImgUrl');
		const notifPayload = {
			...(typeof existing.toObject === 'function' ? existing.toObject() : existing),
			userId: accepter || { _id: userId },
		};

		await notifyUser(
			existing.userId,
			NotificationType.FRIEND_REQUEST_ACCEPTED,
			notifPayload,
			io
		).catch((err) => console.error('Error notifying friend accepted:', err));

		return res
			.status(Status.SUCCESS)
			.json({ hisFriendship: existing, myFriendship: reverseFriendship });
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const getFriends = async (req: Request, res: Response) => {
	const userId = req.user.id;
	try {
		const friendships = await Friendship.find({
			userId: userId,
			status: 'accepted',
		}).populate('friendId');
		if (!friendships)
			return res
				.status(Status.NO_CONTENT)
				.json({ message: 'You have no friends' });
		return res.status(Status.SUCCESS).json(friendships);
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const getReceivedRequests = async (req: Request, res: Response) => {
	const userId = req.user.id;
	try {
		const friendRequests = await Friendship.find({
			friendId: userId,
			status: 'pending',
		}).populate('userId');
		if (!friendRequests)
			return res
				.status(Status.NO_CONTENT)
				.json({ message: "You don't have friend requests" });
		return res.status(Status.SUCCESS).json(friendRequests);
	} catch (e) {
		return res
			.status(Status.INTERNAL_ERROR)
			.json({ error: `Server error: ${e}` });
	}
};

export const deleteFriendship = async (req: Request, res: Response) => {
	const userId = req.user.id;
	const { friendshipId } = req.body;
	if (typeof friendshipId !== 'string' || !mongoose.isValidObjectId(friendshipId)) {
		return res
			.status(Status.BAD_REQUEST)
			.json({ error: 'Valid friendshipId is required' });
	}
	const safeFriendshipId = new mongoose.Types.ObjectId(friendshipId).toString();
	try {
		const existing = await Friendship.findById(safeFriendshipId);
		if (!existing)
			return res
				.status(Status.NOT_FOUND)
				.json({ error: 'Friendship not found' });
		if (
			existing.userId.toString() !== userId.toString() &&
			existing.friendId.toString() !== userId.toString()
		) {
			return res.status(Status.FORBIDDEN).json({ error: 'Forbidden' });
		}

		const deleted = await Friendship.findByIdAndDelete(safeFriendshipId);
		await Friendship.findOneAndDelete({
			userId: String(existing.friendId),
			friendId: String(existing.userId),
		});
		return res.status(Status.SUCCESS).json({ deleted });
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};
export const blockFriend = async (req: Request, res: Response) => {
	const userId = req.user.id;
	const { friendId } = req.body;
	try {
		const friendship = await Friendship.findOneAndUpdate(
			{ friendId: friendId, userId: userId },
			{ status: 'blocked' },
			{ new: true }
		);
		if (!friendship)
			return res
				.status(Status.NOT_FOUND)
				.json({ error: 'Friendship not found' });
		return res.status(Status.SUCCESS).json({ friendship: friendship });
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};
export const muteFriend = async (req: Request, res: Response) => {
	const userId = req.user.id;
	const { friendId } = req.body;
	try {
		const friendship = await Friendship.findOneAndUpdate(
			{ friendId: friendId, userId: userId },
			{ status: 'muted' },
			{ new: true }
		);
		if (!friendship)
			return res
				.status(Status.NOT_FOUND)
				.json({ error: 'Friendship not found' });
		return res.status(Status.SUCCESS).json({ friendship: friendship });
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};
export const changeUserStatus = async (req: Request, res: Response) => {
	const userId = req.user.id;
	const status = req.params.status;
	if (!['online', 'working', 'offline'].includes(status)) {
		return res.status(Status.BAD_REQUEST).json({ error: 'Invalid status' });
	}
	try {
		const newUser = await User.findByIdAndUpdate(
			userId,
			{ status: status },
			{ new: true, runValidators: true }
		);
		return res.status(Status.SUCCESS).json(newUser);
	} catch (e) {
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};
export const editProfileImg = async (req: Request, res: Response) => {
	const userId = req.user.id;
	if (typeof userId !== 'string' || !mongoose.isValidObjectId(userId)) {
		return res.status(Status.UNAUTHORIZED).json({ error: 'No autenticado' });
	}
	const safeUserId = new mongoose.Types.ObjectId(userId).toString();
	const file = req.file as Express.MulterS3.File;
	if (!file) {
		return res.status(Status.BAD_REQUEST).json({ error: 'No image uploaded' });
	}
	try {
		const imageUrl = String(resolveUploadedFileUrl(req, file));
		const imageKey = String(resolveUploadedFileKey(file));
		const user = await User.findById(safeUserId).select('+profileImgKey');
		if (!user) {
			return res.status(Status.NOT_FOUND).json({ message: 'User not found' });
		}
		const previousKey = user.profileImgKey;
		user.profileImgUrl = imageUrl;
		user.profileImgKey = imageKey;
		await user.save();
		if (previousKey) {
			await deleteImageFromS3(previousKey).catch((err) =>
				console.error('Error deleting previous profile image from S3:', err)
			);
		}
		return res.status(Status.SUCCESS).json(imageUrl);
	} catch (e) {
		console.error('Error updating profile image:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};
