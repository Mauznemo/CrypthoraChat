/**
 * Starts the throwaway instance: its own Postgres, its own uploads folder and the production
 * build of the app on port 3000. Ctrl+C stops all of it.
 *
 * --no-build reuses the last build, --reset throws the old test data away first.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import { DATA, linkPostgresLibraries, PG_PORT, ROOT, serverEnv, URL } from './lib.mjs';

const args = process.argv.slice(2);

const portTaken = await fetch(URL).then(
	() => true,
	() => false
);
if (portTaken) throw new Error('Port 3000 is already in use, stop that server first.');

if (args.includes('--reset')) rmSync(DATA, { recursive: true, force: true });

const env = serverEnv();
const run = (command, commandArgs) =>
	execFileSync(command, commandArgs, { cwd: ROOT, env, stdio: 'inherit' });

linkPostgresLibraries();
const databaseDir = path.join(DATA, 'postgres');
const isNew = !existsSync(databaseDir);
const postgres = new EmbeddedPostgres({
	databaseDir,
	port: PG_PORT,
	user: 'test',
	password: 'test',
	persistent: true,
	initdbFlags: ['--encoding=UTF8', '--locale=C'],
	onLog: () => {}
});
if (isNew) await postgres.initialise();
await postgres.start();
if (isNew) await postgres.createDatabase('crypthora_test');

run('npx', ['prisma', 'migrate', 'deploy']);
if (!args.includes('--no-build')) {
	run('npx', ['prisma', 'generate']);
	// A build made with NODE_ENV=development would ship the development version of Svelte.
	execFileSync('npx', ['vite', 'build'], {
		cwd: ROOT,
		env: { ...env, NODE_ENV: 'production' },
		stdio: 'inherit'
	});
}

const tsx = pathToFileURL(path.join(ROOT, 'node_modules/tsx/dist/loader.mjs')).href;
const server = spawn(process.execPath, ['--import', tsx, path.join(ROOT, 'server/index.ts')], {
	// Not the project root, so neither the real .env nor the real uploads folder is picked up.
	cwd: DATA,
	env,
	stdio: 'inherit'
});

let stopping = false;
async function stop() {
	if (stopping) return;
	stopping = true;
	server.kill();
	await postgres.stop();
	process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
server.on('exit', stop);
