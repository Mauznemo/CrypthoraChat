import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
/** Everything the test instance writes: database, uploads and the browser profiles. */
export const DATA = path.join(HERE, '.data');

export const URL = 'http://localhost:3000';
export const PG_PORT = 54329;
export const DATABASE_URL = `postgresql://test:test@localhost:${PG_PORT}/crypthora_test`;

/** Every test account shares it. Only ever valid against the database in `.data`. */
export const PASSWORD = 'test-password';

/** Generated once and kept, so a restart does not make the stored pictures undecryptable. */
export function serverEnv() {
	mkdirSync(DATA, { recursive: true });
	const file = path.join(DATA, 'keys.json');
	if (!existsSync(file)) {
		const require = createRequire(path.join(ROOT, 'package.json'));
		const vapid = require('web-push').generateVAPIDKeys();
		writeFileSync(
			file,
			JSON.stringify({
				PROFILE_PIC_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),
				PUBLIC_VAPID_KEY: vapid.publicKey,
				VAPID_PRIVATE_KEY: vapid.privateKey,
				VAPID_EMAIL: 'test@example.com'
			})
		);
	}
	return {
		...process.env,
		...JSON.parse(readFileSync(file, 'utf-8')),
		DATABASE_URL,
		CHAT_URL: URL,
		ORIGIN: URL,
		UPLOAD_SIZE_LIMIT: '104857600',
		// Uploads go to ./uploads relative to the working directory, which start.mjs points at .data
		NODE_ENV: 'development'
	};
}

/** npm no longer runs install scripts by default, and this one is what makes the binaries link. */
export function linkPostgresLibraries() {
	const scope = path.join(HERE, 'node_modules', '@embedded-postgres');
	for (const platform of readdirSync(scope)) {
		const script = path.join(scope, platform, 'scripts', 'hydrate-symlinks.js');
		if (existsSync(script)) execFileSync(process.execPath, [script]);
	}
}

/**
 * The browser of one test account.
 *
 * A persistent profile rather than a saved cookie: the master key lives in IndexedDB, so the
 * account is only really logged in together with its profile.
 */
export async function openProfile(username, options = {}) {
	const context = await chromium.launchPersistentContext(path.join(DATA, 'profiles', username), {
		// The full browser also when headless: the headless shell has no notifications.
		channel: 'chromium',
		viewport: { width: 1200, height: 800 },
		locale: 'en-US',
		permissions: ['notifications'],
		...options
	});
	// Everything here is local, so a longer wait only means a selector no longer matches.
	context.setDefaultTimeout(10_000);
	return context;
}

export async function assertRunning() {
	const ok = await fetch(`${URL}/health`).then(
		(response) => response.ok,
		() => false
	);
	if (!ok) throw new Error('The test instance is not running, start it with: npm run test:app');
}
