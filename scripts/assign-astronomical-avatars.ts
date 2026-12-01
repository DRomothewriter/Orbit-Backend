import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import User from '../src/app/users/user.model';
import Group from '../src/app/groups/group.model';
import Community from '../src/app/communities/community.model';
import { getShuffledAstronomicalAvatars } from '../src/app/shared/defaultAvatars';

export function createDeckPicker() {
	let deck = getShuffledAstronomicalAvatars();
	let cursor = 0;
	return (): string => {
		if (cursor >= deck.length) {
			deck = getShuffledAstronomicalAvatars();
			cursor = 0;
		}
		return deck[cursor++];
	};
}

const BATCH_SIZE = 500;

export async function processInBatches(
	model: typeof User | typeof Group | typeof Community,
	field: 'profileImgUrl' | 'groupImgUrl' | 'communityImgUrl',
	pickAvatar: () => string
): Promise<number> {
	let lastId: mongoose.Types.ObjectId | null = null;
	let totalUpdated = 0;

	while (true) {
		const eligibilityFilter = {
			$or: [
				{ [field]: { $exists: false } },
				{ [field]: null },
				{ [field]: '' },
				{ [field]: /^https:\/\/([a-z0-9-]+\.)*googleusercontent\.com\//i },
			],
		};
		const query: Record<string, any> = lastId
			? { $and: [{ _id: { $gt: lastId } }, eligibilityFilter] }
			: eligibilityFilter;
		const docs = await (model as any)
			.find(query, '_id')
			.sort({ _id: 1 })
			.limit(BATCH_SIZE)
			.lean();

		if (docs.length === 0) break;

		await (model as any).bulkWrite(
			docs.map((doc: { _id: mongoose.Types.ObjectId }) => ({
				updateOne: {
					filter: { _id: doc._id },
					update: { $set: { [field]: pickAvatar() } },
				},
			}))
		);

		totalUpdated += docs.length;
		lastId = docs[docs.length - 1]._id;
	}

	return totalUpdated;
}

export async function assignAstronomicalAvatars() {
	const mongoUri = process.env.MONGO_URI;
	if (!mongoUri) {
		throw new Error('MONGO_URI is not defined in .env');
	}

	await mongoose.connect(mongoUri);
	const dbName = mongoose.connection.db?.databaseName;
	console.log(`Connected to MongoDB database: ${dbName}`);

	// Baraja independiente por colección para garantizar 0 repeticiones dentro de cada lista
	const pickUserAvatar = createDeckPicker();
	const pickGroupAvatar = createDeckPicker();
	const pickCommunityAvatar = createDeckPicker();

	const updatedUsers = await processInBatches(User, 'profileImgUrl', pickUserAvatar);
	const updatedGroups = await processInBatches(Group, 'groupImgUrl', pickGroupAvatar);
	const updatedCommunities = await processInBatches(
		Community,
		'communityImgUrl',
		pickCommunityAvatar
	);

	console.log(
		JSON.stringify({
			database: dbName,
			bankSize: 24,
			updatedUsers,
			updatedGroups,
			updatedCommunities,
		})
	);

	await mongoose.disconnect();
}

if (require.main === module) {
	assignAstronomicalAvatars().catch(async (err) => {
		console.error('Migration failed:', err);
		await mongoose.disconnect().catch(() => {});
		process.exit(1);
	});
}
