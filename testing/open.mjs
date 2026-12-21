/** Opens a window that is logged in as a test account: node open.mjs [alice|bob] */
import { assertRunning, openProfile, URL } from './lib.mjs';

await assertRunning();

const context = await openProfile(process.argv[2] ?? 'alice', { headless: false, viewport: null });
await context.pages()[0].goto(`${URL}/chat`);
// Keeps running until the window is closed, the browser goes away with this process.
await new Promise((resolve) => context.on('close', resolve));
