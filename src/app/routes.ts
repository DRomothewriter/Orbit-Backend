import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import authRoutes from './auth/auth.routes';
import userRoutes from './users/user.routes';
import groupRoutes from './groups/group.routes';
import communityRoutes from './communities/community.routes';
import messageRoutes from './messages/message.routes';
import taskRoutes from './tasks/task.routes';
import notificationRoutes from './notifications/notification.routes';
import logsRoutes from './logs/logs.routes';

const isTestEnv = () => process.env.NODE_ENV === 'test';

const apiLimiter = rateLimit({
	windowMs: 60 * 1000, // 1 minute
	max: 200,
	standardHeaders: true,
	legacyHeaders: false,
	skip: isTestEnv,
});

const authLimiter = rateLimit({
	windowMs: 15 * 60 * 1000, // 15 minutes
	max: 50,
	standardHeaders: true,
	legacyHeaders: false,
	skip: isTestEnv,
});

const router = Router();

router.use(apiLimiter);
router.use('/auth', authLimiter, authRoutes);
router.use('/users', userRoutes);
router.use('/groups', groupRoutes);
router.use('/communities', communityRoutes);
router.use('/messages', messageRoutes);
router.use('/tasks', taskRoutes);
router.use('/notifications', notificationRoutes);
router.use('/logs', logsRoutes);
export default router;