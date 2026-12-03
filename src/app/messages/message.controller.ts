import mongoose from 'mongoose';
import Message from './message.model';
import Reaction from './reaction.model';
import User from '../users/user.model';

import { Request, Response } from 'express';
import Status from '../interfaces/Status';
import { notifyUser } from '../notifications/notification.service';
import { getGroupMembers } from '../groups/group.service';
import GroupMember, { IGroupMember } from '../groups/groupMember.model';
import Group from '../groups/group.model';
import { NotificationType } from '../notifications/notification.model';
import {
	deleteImageFromS3,
	resolveUploadedFileKey,
	resolveUploadedFileUrl,
} from '../middlewares/s3';
import { logUserAction } from '../../services/activityLogger.service';

async function resolveSenderUsername(
	userId: string,
	fallbackEmail?: string
): Promise<string> {
	try {
		const sender = await Promise.resolve(User.findById(userId, 'username'));
		if (sender?.username) {
			return String(sender.username);
		}
	} catch {
		// Fall back to authenticated email/userId if lookup fails
	}
	return String(fallbackEmail || userId);
}

export const getGroupMessages = async (req: Request, res: Response) => {
	const { groupId } = req.params;
	if (typeof groupId !== 'string' || !mongoose.isValidObjectId(groupId)) {
		return res.status(Status.BAD_REQUEST).json({ error: 'Valid groupId is required' });
	}
	const safeGroupId = String(groupId);
	const userId = req.user?.id;
	const page: number = Math.max(1, Number.parseInt(req.query.page as string, 10) || 1);
	const pageSize = 100;
	try {
		const latestMessages = await Message.find({ groupId: safeGroupId })
			.sort({ createdAt: -1 })
			.skip((page - 1) * pageSize)
			.limit(pageSize)
			.lean();
		if (userId && page === 1) {
			await GroupMember.findOneAndUpdate(
				{ groupId: safeGroupId, userId },
				{ lastReadAt: new Date() }
			);
		}
		const groupMessages = latestMessages.reverse();
		return res.status(Status.SUCCESS).json(groupMessages);
	} catch (e) {
		console.error('Error in getGroupMessages:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const getMessageById = async (req: Request, res: Response) => {
	const messageId = req.params.messageId;
	const userId = req.user.id;
	if (typeof messageId !== 'string' || !mongoose.isValidObjectId(messageId)) {
		return res.status(Status.BAD_REQUEST).json({ error: 'Valid messageId is required' });
	}
	try {
		const message = await Message.findById(String(messageId));
		if (!message)
			return res.status(Status.NOT_FOUND).json({ error: 'Message not found' });
		const membership = await GroupMember.findOne({
			userId,
			groupId: String(message.groupId),
		});
		if (!membership) {
			return res.status(Status.FORBIDDEN).json({ error: 'Forbidden' });
		}
		return res.status(Status.SUCCESS).json({ message: message });
	} catch (e) {
		console.error('Error in getMessageById:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const createMessage = async (req: Request, res: Response) => {
	const userId = req.user.id;
	const authenticatedActor = String(req.user?.email || userId);
	const incomingMessage = req.body.message ?? req.body ?? {};
	const { type, text, eventData } = incomingMessage;
	const groupId =
		req.params?.groupId || req.body?.message?.groupId || req.body?.groupId;
	if (!groupId || typeof groupId !== 'string') {
		return res.status(Status.BAD_REQUEST).json({ error: 'Valid groupId is required' });
	}
	const io = req.app.get('io');
	try {
		const senderUsername = await resolveSenderUsername(userId, req.user?.email);
		const newMessage = new Message({
			type,
			text,
			groupId,
			userId,
			username: senderUsername,
			...(eventData ? { eventData } : {}),
		});
		await newMessage.save();
		const messageId = newMessage._id;
		await Group.findByIdAndUpdate(groupId, { lastMessage: messageId });

		//socket
		io.to(`${groupId}`).emit('message', newMessage);
		const receivers: IGroupMember[] = (await getGroupMembers(groupId as any)).filter(
			(r) => r.userId.toString() !== userId.toString()
		);

		Promise.all(
			receivers.map(async (receiver) => {
				await notifyUser(
					receiver.userId,
					NotificationType.MESSAGE,
					newMessage,
					io
				);
			})
		).catch((err) => console.error('Error notifying group members:', err));

		const msgActor = authenticatedActor;
		void logUserAction({
			action: 'message_sent',
			actor: msgActor,
			target: String(groupId),
			message: `usuario "${msgActor}" mandó mensaje en grupo "${groupId}"`,
			metadata: { groupId: String(groupId), messageId: String(messageId) },
		});

		return res
			.status(Status.CREATED)
			.json({ newMessage: newMessage, messageId: messageId });
	} catch (e) {
		console.error('Error in createMessage:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const createImageMessage = async (req: Request, res: Response) => {
	const userId = req.user.id;
	const authenticatedActor = String(req.user?.email || userId);
	const { text } = req.body;
	const groupId = req.params?.groupId || req.body?.groupId || req.body?.message?.groupId;
	const file = req.file as Express.MulterS3.File;
	const io = req.app.get('io');

	if (!file) {
		return res.status(Status.BAD_REQUEST).json({ error: 'No image uploaded' });
	}

	if (typeof groupId !== 'string' || !mongoose.isValidObjectId(groupId)) {
		const key = resolveUploadedFileKey(file);
		if (key) await deleteImageFromS3(key).catch(() => {});
		return res.status(Status.BAD_REQUEST).json({ error: 'Valid groupId is required' });
	}
	const safeGroupId = String(groupId);

	try {
		const senderUsername = await resolveSenderUsername(userId, req.user?.email);
		const imageUrl = resolveUploadedFileUrl(req, file);
		const newMessage = new Message({
			type: 'image',
			text: typeof text === 'string' ? text : '',
			imageUrl,
			groupId: safeGroupId,
			userId,
			username: senderUsername,
		});

		await newMessage.save();
		const messageId = newMessage._id;
		await Group.findByIdAndUpdate(safeGroupId, { lastMessage: messageId });

		// Socket
		io.to(safeGroupId).emit('message', newMessage);
		const receivers: IGroupMember[] = (await getGroupMembers(safeGroupId as any)).filter(
			(r) => r.userId.toString() !== userId.toString()
		);

		Promise.all(
			receivers.map(async (receiver) => {
				await notifyUser(
					receiver.userId,
					NotificationType.MESSAGE,
					newMessage,
					io
				);
			})
		).catch((err) => console.error('Error notifying image message:', err));

		const imgActor = authenticatedActor;
		void logUserAction({
			action: 'image_sent',
			actor: imgActor,
			target: safeGroupId,
			message: `usuario "${imgActor}" mandó imagen en grupo "${safeGroupId}"`,
			metadata: { groupId: safeGroupId, messageId: String(messageId) },
		});

		return res
			.status(Status.CREATED)
			.json({ newMessage: newMessage, messageId: messageId });
	} catch (e) {
		const key = resolveUploadedFileKey(file);
		if (key) await deleteImageFromS3(key).catch(() => {});
		console.error(
			'Error in createImageMessage:',
			e instanceof Error ? e.message : 'Unknown error'
		);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const createReaction = async (req: Request, res: Response) => {
	const userId = req.user.id;
	const { messageId, emojiCode } = req.body;
	try {
		const updatedMessage = await Message.findByIdAndUpdate(
			messageId,
			{
				$inc: { reactionCount: 1 },
			},
			{ new: true }
		);
		if (!updatedMessage)
			return res.status(Status.NOT_FOUND).json({ error: 'Message not found' });
		const newReaction = new Reaction({ messageId, emojiCode, userId });
		await newReaction.save();

		return res
			.status(Status.SUCCESS)
			.json({ newReaction: newReaction, updatedMessage: updatedMessage });
	} catch (e) {
		console.error('Error in createReaction:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const updateMessage = async (req: Request, res: Response) => {
	const messageId = req.params.messageId;
	const userId = req.user.id;
	const { text } = req.body;
	if (typeof text !== 'string' || text.trim().length === 0) {
		return res
			.status(Status.BAD_REQUEST)
			.json({ error: 'Non-empty text string is required' });
	}
	try {
		const existing = await Message.findById(messageId);
		if (!existing)
			return res.status(Status.NOT_FOUND).json({ error: 'Message not found' });
		if (existing.userId.toString() !== userId.toString())
			return res.status(Status.FORBIDDEN).json({ error: 'Forbidden' });
		if (existing.type !== 'text' && existing.type !== 'emoji')
			return res
				.status(Status.BAD_REQUEST)
				.json({ error: 'Only text or emoji messages can be edited' });
		const updatedMessage = await Message.findByIdAndUpdate(
			messageId,
			{ text },
			{ new: true }
		);
		return res.status(Status.SUCCESS).json({ updatedMessage: updatedMessage });
	} catch (e) {
		console.error('Error in updateMessage:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const deleteMessage = async (req: Request, res: Response) => {
	const messageId = req.params.messageId;
	const userId = req.user.id;
	try {
		const existing = await Message.findById(messageId);
		if (!existing)
			return res.status(Status.NOT_FOUND).json({ error: 'Message not found' });
		if (existing.userId.toString() !== userId.toString())
			return res.status(Status.FORBIDDEN).json({ error: 'Forbidden' });
		const deletedMessage = await Message.findByIdAndDelete(messageId);
		return res.status(Status.SUCCESS).json({ deletedMessage: deletedMessage });
	} catch (e) {
		console.error('Error in deleteMessage:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};

export const deleteReaction = async (req: Request, res: Response) => {
	const reactionId = req.params.reactionId;
	const userId = req.user.id;
	if (typeof reactionId !== 'string' || !mongoose.isValidObjectId(reactionId)) {
		return res.status(Status.BAD_REQUEST).json({ error: 'Valid reactionId is required' });
	}
	try {
		const existing = await Reaction.findById(String(reactionId));
		if (!existing)
			return res.status(Status.NOT_FOUND).json({ error: 'Reaction not found' });
		if (existing.userId.toString() !== userId.toString())
			return res.status(Status.FORBIDDEN).json({ error: 'Forbidden' });
		const deletedReaction = await Reaction.findByIdAndDelete(String(reactionId));
		if (!deletedReaction) {
			return res.status(Status.NOT_FOUND).json({ error: 'Reaction not found' });
		}
		const updatedMessage = await Message.findByIdAndUpdate(
			existing.messageId,
			{ $inc: { reactionCount: -1 } },
			{ new: true }
		);
		return res.status(Status.SUCCESS).json({
			deletedReaction: deletedReaction,
			updatedMessage: updatedMessage,
		});
	} catch (e) {
		console.error('Error in deleteReaction:', e);
		return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
	}
};
