/** The parts of the UI the scripts drive, in one place so a markup change is fixed once. */
import { PASSWORD, URL } from './lib.mjs';

export async function register(page, username) {
	await page.goto(`${URL}/register`);
	await page.locator('#username').fill(username);
	await page.locator('#password').fill(PASSWORD);
	await page.locator('#confirmPassword').fill(PASSWORD);
	await page.locator('form button[type=submit]').click();
	await page.waitForURL('**/chat');
	// Connected, so the other account can reach this one for the verification.
	await page.getByText('Offline').waitFor({ state: 'detached' });
}

/** Creates a DM from one account to the other, including the emoji verification on both sides. */
export async function createDm(page, peerPage, peerName) {
	await page.goto(`${URL}/chat/new/dm`);
	await page.getByPlaceholder('Username...').fill(peerName);
	await page.getByText(`@${peerName}`, { exact: true }).click();
	await page.getByRole('button', { name: 'Start Chat' }).click();
	await page.getByRole('button', { name: `Verify @${peerName}` }).click();
	await peerPage.getByRole('button', { name: 'Verify Now' }).click();
	await page.getByRole('button', { name: 'They match' }).click();
	await peerPage.getByRole('button', { name: 'They match' }).click();
	await page.waitForURL('**/chat');
	await composer(page).waitFor();
}

export function composer(page) {
	return page.locator('[contenteditable=true]');
}

export function messages(page) {
	return page.locator('[data-message-id]');
}

export async function send(page, text, files = []) {
	const before = await messages(page)
		.last()
		.getAttribute('data-message-id', { timeout: 500 })
		.catch(() => null);
	if (files.length) {
		await page.locator('input[type=file][multiple]').setInputFiles(files);
		await page.getByTitle(files[0].name, { exact: true }).waitFor();
	}
	await composer(page).fill(text);
	await composer(page).press('Enter');
	await page.waitForFunction((previous) => {
		const all = document.querySelectorAll('[data-message-id]');
		return all.length > 0 && all[all.length - 1].dataset.messageId !== previous;
	}, before);
}
