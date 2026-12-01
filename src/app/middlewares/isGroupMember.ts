import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import Status from '../interfaces/Status';
import GroupMember from '../groups/groupMember.model';
import { deleteImageFromS3, resolveUploadedFileKey } from './s3';

const cleanupUploadedFile = async (req: Request) => {
  if (!req.file) return;
  const key = resolveUploadedFileKey(req.file);
  if (key) {
    await deleteImageFromS3(key).catch(() => {});
  }
};

export const isGroupMember = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const userId = req.user.id;
  const topLevelGroupId = req.body?.groupId;
  const nestedGroupId = req.body?.message?.groupId;

  if (
    !req.params?.groupId &&
    topLevelGroupId !== undefined &&
    nestedGroupId !== undefined &&
    String(topLevelGroupId) !== String(nestedGroupId)
  ) {
    await cleanupUploadedFile(req);
    return res
      .status(Status.BAD_REQUEST)
      .json({ message: 'Conflicting groupId values' });
  }

  const groupId = req.params?.groupId || topLevelGroupId || nestedGroupId;

  if (typeof groupId !== 'string' || !mongoose.isValidObjectId(groupId)) {
    await cleanupUploadedFile(req);
    return res
      .status(Status.BAD_REQUEST)
      .json({ message: 'Valid groupId is required' });
  }

  try {
    const membership = await GroupMember.findOne({
      userId,
      groupId: String(groupId),
    });

    if (!membership) {
      await cleanupUploadedFile(req);
      return res.status(Status.NOT_FOUND).json({ message: 'Group Member not found' });
    }

    return next();
  } catch (error) {
    await cleanupUploadedFile(req);
    console.error(
      'Error in isGroupMember:',
      error instanceof Error ? error.message : 'Unknown error'
    );
    return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
  }
};

export default isGroupMember;
