/**
 * Regression checks for the things that are tedious to try by hand: where the chat ends up when
 * it opens or reconnects, and which pushes turn into a notification.
 *
 * Uses alice for the scrolling and bob for the pushes, so both run at the same time.
 */
import { messages } from './chat.mjs';
import { assertRunning, openProfile, URL } from './lib.mjs';

await assertRunning();

let failed = 0;
function report(ok, name, detail = '') {
	if (!ok) failed++;
	console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Pixels between the current position and the very bottom of the chat. */
function distanceToBottom(page) {
	return messages(page)
		.first()
		.evaluate((message) => {
			const view = message.closest('[aria-live=polite]');
			return Math.round(view.scrollHeight - view.clientHeight - view.scrollTop);
		});
}

/** The first message on screen, which is what the view is supposed to hold on to. */
function firstVisible(page) {
	return messages(page)
		.first()
		.evaluate((message) => {
			const view = message.closest('[aria-live=polite]');
			const top = view.getBoundingClientRect().top;
			const all = [...view.querySelectorAll('[data-message-id]')];
			return all.find((other) => other.getBoundingClientRect().bottom > top).dataset.messageId;
		});
}

/** Drops the connection like a network change does. Resolves once the chat has been reloaded. */
async function reconnect(page) {
	const joined = page.waitForEvent('console', (message) =>
		message.text().startsWith('Joining chat')
	);
	await page.evaluate(() => window.testSockets.forEach((socket) => socket.close()));
	await joined;
	await pause(1500);
}

async function checkScrolling() {
	for (const [name, viewport] of [
		['desktop', { width: 1200, height: 800 }],
		['phone', { width: 400, height: 800 }]
	]) {
		const context = await openProfile('alice', { viewport });
		const page = context.pages()[0];
		await page.addInitScript(() => {
			window.testSockets = [];
			window.WebSocket = class extends WebSocket {
				constructor(...args) {
					super(...args);
					window.testSockets.push(this);
				}
			};
		});
		let handshakes = 0;
		page.on('request', (request) => {
			if (request.url().includes('/socket.io/') && !request.url().includes('sid=')) handshakes++;
		});

		// More than once, the dropped connection depended on how the handshake was timed.
		const distances = [];
		for (let i = 0; i < 5; i++) {
			await page.goto(`${URL}/chat`);
			await messages(page).last().waitFor();
			await pause(2500);
			distances.push(await distanceToBottom(page));
		}
		report(
			distances.every((distance) => distance <= 10),
			`${name}: stays at the bottom after opening`,
			distances.join(', ')
		);
		report(handshakes === 5, `${name}: connects once per page load`, `${handshakes} for 5 loads`);

		await reconnect(page);
		const after = await distanceToBottom(page);
		report(after <= 10, `${name}: still at the bottom after a reconnect`, `${after}px`);

		await page.mouse.move(viewport.width - 100, 400);
		for (let i = 0; i < 8; i++) {
			await page.mouse.wheel(0, -100);
			await pause(50);
		}
		await pause(500);
		const before = await firstVisible(page);
		await reconnect(page);
		report(
			(await firstVisible(page)) === before && (await distanceToBottom(page)) > 100,
			`${name}: keeps its place after a reconnect when scrolled up`
		);
		await context.close();
	}
}

async function checkPushes() {
	// The first load of a new build only installs its worker, the previous one stays in charge
	// until every window of the app is closed.
	const updating = await openProfile('bob');
	await updating.pages()[0].goto(`${URL}/chat`);
	// Picked by hand and loaded to the end: a window closed halfway through loading its chat does
	// not come back with that chat open.
	await updating.pages()[0].getByText('@alice').click();
	await messages(updating.pages()[0]).last().waitFor();
	await updating.pages()[0].evaluate(async () => {
		const registration = await navigator.serviceWorker.ready;
		await registration.update();
		while (registration.installing) await new Promise((resolve) => setTimeout(resolve, 100));
	});
	await updating.close();

	const context = await openProfile('bob');
	const page = context.pages()[0];
	await page.goto(`${URL}/chat`);
	await messages(page).last().waitFor();

	const cdp = await context.newCDPSession(page);
	const registered = new Promise((resolve) => {
		cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
			const own = registrations.find((one) => one.scopeURL.startsWith(URL) && !one.isDeleted);
			if (own) resolve(own.registrationId);
		});
	});
	await cdp.send('ServiceWorker.enable');
	const registrationId = await registered;

	/** Each push gets a chat of its own, notifications of the same chat replace each other. */
	let pushes = 0;
	const push = async (sentAt) => {
		const chatId = `check-${++pushes}`;
		await cdp.send('ServiceWorker.deliverPushMessage', {
			origin: URL,
			registrationId,
			data: JSON.stringify({
				data: { groupType: 'dm', username: 'alice', chatId, timestamp: sentAt }
			})
		});
		return chatId;
	};
	const shown = (chatId) =>
		page.evaluate(async (tag) => {
			const registration = await navigator.serviceWorker.ready;
			return (await registration.getNotifications({ tag })).length > 0;
		}, chatId);

	const MINUTE = 60_000;

	const whileOpen = await push(Date.now());
	await pause(1000);
	report(await shown(whileOpen), 'push: a new message while the app is open is shown');

	const justAfterOpening = await push(Date.now() - 10 * MINUTE);
	await pause(6000);
	report(!(await shown(justAfterOpening)), 'push: an old message right after opening is not shown');

	await page.goto('about:blank');
	const justBeforeOpening = await push(Date.now() - 10 * MINUTE);
	await pause(1000);
	await page.goto(`${URL}/chat`);
	await pause(6000);
	report(
		!(await shown(justBeforeOpening)),
		'push: an old message right before opening is not shown'
	);

	await page.goto('about:blank');
	const notOpened = await push(Date.now() - 10 * MINUTE);
	const sentWhileClosed = await push(Date.now());
	await pause(6500);
	await page.goto(`${URL}/chat`);
	report(await shown(notOpened), 'push: an old message is shown when the app is not opened');
	report(await shown(sentWhileClosed), 'push: a new message while the app is closed is shown');

	await page.evaluate(async () => {
		const registration = await navigator.serviceWorker.ready;
		for (const one of await registration.getNotifications()) one.close();
	});
	await context.close();
}

await Promise.all([checkScrolling(), checkPushes()]);
console.log(failed ? `${failed} failed` : 'All good.');
process.exit(failed ? 1 : 0);
