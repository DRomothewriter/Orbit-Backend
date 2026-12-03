const mockMessageSave = jest.fn().mockResolvedValue(true);
const MockMessage: any = jest.fn().mockImplementation((data: any) => ({
	_id: 'msg-1',
	...data,
	save: mockMessageSave,
}));

const mockUserFindById = jest.fn();

jest.mock('../src/app/messages/message.model', () => ({
	__esModule: true,
	default: MockMessage,
}));

jest.mock('../src/app/messages/reaction.model', () => ({
	__esModule: true,
	default: {},
}));

jest.mock('../src/app/users/user.model', () => ({
	__esModule: true,
	default: {
		findById: mockUserFindById,
	},
}));

jest.mock('../src/app/groups/group.model', () => ({
	__esModule: true,
	default: {
		findByIdAndUpdate: jest.fn().mockResolvedValue({}),
	},
}));

jest.mock('../src/app/groups/groupMember.model', () => ({
	__esModule: true,
	default: {},
}));

jest.mock('../src/app/groups/group.service', () => ({
	getGroupMembers: jest.fn().mockResolvedValue([]),
}));

jest.mock('../src/app/notifications/notification.service', () => ({
	notifyUser: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../src/app/middlewares/s3', () => ({
	deleteImageFromS3: jest.fn().mockResolvedValue(undefined),
	resolveUploadedFileKey: jest.fn().mockReturnValue('img-key'),
	resolveUploadedFileUrl: jest.fn().mockReturnValue('https://cdn.example.com/img.png'),
}));

jest.mock('../src/services/activityLogger.service', () => ({
	logUserAction: jest.fn(),
}));

import { createMessage, createImageMessage } from '../src/app/messages/message.controller';

function createMockRes() {
	const res: any = {};
	res.status = jest.fn().mockReturnValue(res);
	res.json = jest.fn().mockReturnValue(res);
	return res;
}

describe('message.controller sender username resolution', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('createMessage uses User.findById username instead of req.user.email or req.body.username', async () => {
		mockUserFindById.mockResolvedValueOnce({ _id: 'u1', username: 'Diego Romo' });
		const emit = jest.fn();
		const io = { to: jest.fn().mockReturnValue({ emit }) };
		const res = createMockRes();

		await createMessage(
			{
				user: { id: 'u1', email: 'romod7011@gmail.com' },
				params: { groupId: '507f1f77bcf86cd799439011' },
				body: { type: 'text', text: 'Hola', username: 'SpoofedUser' },
				app: { get: () => io },
			} as any,
			res
		);

		expect(mockUserFindById).toHaveBeenCalledWith('u1', 'username');
		expect(MockMessage).toHaveBeenCalledWith(
			expect.objectContaining({
				userId: 'u1',
				username: 'Diego Romo',
			})
		);
		expect(emit).toHaveBeenCalledWith(
			'message',
			expect.objectContaining({ username: 'Diego Romo' })
		);
		expect(res.status).toHaveBeenCalledWith(201);
	});

	it('createImageMessage uses User.findById username instead of req.user.email or req.body.username', async () => {
		mockUserFindById.mockResolvedValueOnce({ _id: 'u1', username: 'Diego Romo' });
		const emit = jest.fn();
		const io = { to: jest.fn().mockReturnValue({ emit }) };
		const res = createMockRes();

		await createImageMessage(
			{
				user: { id: 'u1', email: 'romod7011@gmail.com' },
				params: { groupId: '507f1f77bcf86cd799439011' },
				body: { text: 'Foto', username: 'SpoofedUser' },
				file: { key: 'k1', location: 'https://cdn.example.com/img.png' },
				app: { get: () => io },
			} as any,
			res
		);

		expect(mockUserFindById).toHaveBeenCalledWith('u1', 'username');
		expect(MockMessage).toHaveBeenCalledWith(
			expect.objectContaining({
				userId: 'u1',
				username: 'Diego Romo',
			})
		);
		expect(res.status).toHaveBeenCalledWith(201);
	});
});
