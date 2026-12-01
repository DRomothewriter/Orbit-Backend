import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import Status from '../interfaces/Status';
import GroupMember from '../groups/groupMember.model';

export const isGroupMember = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const userId = req.user.id;
  const groupId =
    req.params?.groupId || req.body?.message?.groupId || req.body?.groupId;

  if (typeof groupId !== 'string' || !mongoose.isValidObjectId(groupId)) {
    return res
      .status(Status.BAD_REQUEST)
      .json({ message: 'Valid groupId is required' });
  }

  try {
    const membership = await GroupMember.findOne({ userId, groupId });

    if (!membership) {
      return res.status(Status.NOT_FOUND).json({ message: 'Group Member not found' });
    }

    return next();
  } catch (error) {
    console.error('Error in isGroupMember:', error);
    return res.status(Status.INTERNAL_ERROR).json({ error: 'Server error' });
  }
};

export default isGroupMember;
