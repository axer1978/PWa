import { expect, test, type Page } from '@playwright/test';
import { canPlaySound } from './helpers';

// The whole listener journey from the spec, end to end, on mobile Safari and
// mobile Chrome emulation:
//   landing → 18+ → free session → paywall → mock checkout → paid session →
//   back in with the access code after the browser forgot everything

test.setTimeout(180_000);

/** Waits until the player has reached a node of the given type (or any node). */
async function playerAt(page: Page, type?: string) {
	const root = page.locator('[data-player-state]');
	await expect(root).toBeVisible();
	if (type) await expect(root).toHaveAttribute('data-node-type', type, { timeout: 30_000 });
	return root;
}

test('landing → 18+ → free session → paywall → checkout → paid session → access code', async ({
	page
}) => {
	// 1. Landing (SFW) → start the free session → one tap. No email, no documents.
	await page.goto('/');
	await page.getByRole('link', { name: 'Enter the free room' }).click();
	await expect(page).toHaveURL(/\/verify-age/);
	await page.getByRole('button', { name: "I'm 18 or older" }).click();
	await expect(page).toHaveURL(/\/library/);
	// The address changes before the page is there; going on too early cuts it off.
	await expect(page.getByRole('heading', { level: 1, name: 'Rooms' })).toBeVisible();

	// 2. The free session plays.
	await page.goto('/play/demo-free');
	await page.getByRole('button', { name: /tap to begin|begin|start/i }).click();
	const player = await playerAt(page);
	await expect(player).toHaveAttribute('data-node-id', /.+/);
	// The first choice node appears after the intro clip.
	const sound = await canPlaySound(page);
	if (sound) {
		await playerAt(page, 'choice');
		await expect(page.getByRole('button', { name: /Follow the raven/ })).toBeVisible();
	}

	// 3. A paid session shows the paywall.
	await page.goto('/play/demo-sub');
	await expect(page.locator('[data-player-state]')).toHaveCount(0);
	const choose = page.getByRole('button', { name: /monthly/i }).first();
	await expect(choose).toBeVisible();

	// 4. Mock checkout on the simulated hosted page.
	await choose.click();
	await expect(page).toHaveURL(/\/pay\/mock\//);
	await page.getByRole('button', { name: /pay/i }).click();
	await expect(page).toHaveURL(/\/pay\/return/);
	await expect(page.getByText(/payment received|unlocked|you're in/i)).toBeVisible({
		timeout: 60_000
	});

	const code = (await page.locator('code').textContent())!;
	expect(code).toMatch(/^(\w{4}-){3}\w{4}$/);

	// 5. The paid session now plays.
	await page.goto('/play/demo-sub');
	await page.getByRole('button', { name: /tap to begin|begin|start/i }).click();
	await playerAt(page);
	if (sound) {
		await playerAt(page, 'choice');
		await expect(page.getByRole('button', { name: /Wait and listen/ })).toBeVisible();
	}

	// 6. A new device: nothing opens until the code is typed in.
	await page.context().clearCookies();
	await page.goto('/play/demo-sub');
	await expect(page).toHaveURL(/\/verify-age/);
	await page.getByRole('link', { name: 'Enter your access code' }).click();
	await page.getByLabel('Access code').fill('0000-0000-0000-0000');
	await page.getByRole('button', { name: 'Open my account' }).click();
	await expect(page.getByText("That code doesn't open anything")).toBeVisible();
	await page.getByLabel('Access code').fill(code.toLowerCase());
	await page.getByRole('button', { name: 'Open my account' }).click();
	await expect(page).toHaveURL(/\/play\/demo-sub/);
	// Where they had got to comes back with the account.
	await expect(
		page.getByRole('button', { name: sound ? 'Continue' : /^(begin|continue)$/i })
	).toBeVisible();
});
