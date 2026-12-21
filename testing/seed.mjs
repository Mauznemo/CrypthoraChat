/** Replaces whatever the test database holds with two accounts, alice and bob, that share a DM with enough in it to scroll. */
import { createRequire } from 'node:module';
import { rmSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { createDm, register, send } from './chat.mjs';
import { assertRunning, DATA, DATABASE_URL, openProfile, ROOT, URL } from './lib.mjs';

await assertRunning();

const sharp = createRequire(path.join(ROOT, 'package.json'))('sharp');

async function picture(index) {
	const [width, height] = [
		[1600, 900],
		[700, 1400],
		[900, 900]
	][index % 3];
	return {
		name: `picture-${index}.png`,
		mimeType: 'image/png',
		buffer: await sharp({
			create: {
				width,
				height,
				channels: 3,
				background: { r: (index * 67) % 256, g: 120, b: (index * 131) % 256 }
			}
		})
			.png()
			.toBuffer()
	};
}

const SENTENCE = 'The quick brown fox jumps over the lazy dog while nobody is looking. ';

const db = new pg.Client(DATABASE_URL);
await db.connect();
// Always from scratch, so running it again is how a used up test chat is replaced.
await db.query('TRUNCATE "User", "Chat", "ServerSettings", "NotificationSubscription" CASCADE');
rmSync(path.join(DATA, 'profiles'), { recursive: true, force: true });

const alice = await openProfile('alice');
const bob = await openProfile('bob');
const a = alice.pages()[0];
const b = bob.pages()[0];

// The first account on a server may always register, everyone after it has to be allowed.
await register(a, 'alice');
await db.query(`UPDATE "ServerSettings" SET "allowedUsernames" = '{bob}'`);
await db.end();
await register(b, 'bob');

await createDm(a, b, 'bob');
await b.goto(`${URL}/chat`);
await b
	.getByText('@alice')
	.or(b.getByText('alice', { exact: true }))
	.first()
	.click();

for (let i = 1; i <= 80; i++) {
	const page = i % 5 < 3 ? a : b;
	const text = `Message ${i}. ` + SENTENCE.repeat(i % 7 === 0 ? 14 : i % 3);
	await send(page, text, i % 9 === 0 ? [await picture(i)] : []);
}

await alice.close();
await bob.close();
console.log('Seeded alice and bob.');
