import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { grantSubscription, markVerified } from './db';
import { canPlaySound, signIn, testEmail } from './helpers';

// The signed-in, age-verified product: library, player, plans and account.

async function verifiedUser(page: Page, email: string) {
	await signIn(page, email);
	await markVerified(email);
}

async function accessible(page: Page) {
	// No fades: a scan in the middle of one measures a colour nobody ever reads.
	await page.emulateMedia({ reducedMotion: 'reduce' });
	const { violations } = await new AxeBuilder({ page }).analyze();
	expect(violations.map((v) => `${page.url()} ${v.id}: ${v.help}`)).toEqual([]);
}

test('new pages have no accessibility violations and fit a small phone', async ({ page }, info) => {
	test.slow(); // nine pages, each with a full accessibility scan
	const email = testEmail(info);
	await signIn(page, email);
	await page.setViewportSize({ width: 320, height: 640 });
	const check = async (path: string) => {
		await page.goto(path);
		await accessible(page);
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
	};
	for (const path of ['/verify-age', '/account/delete', '/offline']) await check(path);
	await markVerified(email);
	for (const path of [
		'/library',
		'/library?tag=Deep%20tones',
		'/library?show=started',
		'/play/demo-free',
		'/play/demo-sub',
		'/checkout?plan=monthly',
		'/pay/return',
		'/account'
	]) {
		await check(path);
	}
});

test('the player pauses, takes a choice and resumes after a reload', async ({ page }, info) => {
	await verifiedUser(page, testEmail(info));
	await page.goto('/play/demo-free');
	test.skip(!(await canPlaySound(page)), 'this browser build cannot play sound');

	const player = page.locator('[data-player-state]');
	await page.getByRole('button', { name: 'Begin' }).click();
	await expect(player).toHaveAttribute('data-node-type', 'choice', { timeout: 30_000 });
	await accessible(page);

	await page.getByRole('button', { name: 'Pause' }).click();
	await expect(player).toHaveAttribute('data-player-state', 'paused');
	await expect(page.getByRole('button', { name: 'Follow the raven' })).toBeDisabled();
	await page.getByRole('button', { name: 'Resume' }).click();

	await page.getByRole('button', { name: 'Dim screen' }).click();
	await accessible(page);

	const saved = page.waitForResponse(
		(r) => r.url().endsWith('/progress') && r.request().postData()!.includes('b-loop')
	);
	await page.getByRole('button', { name: 'Stay by the fire' }).click();
	await expect(page.getByRole('log')).toContainText('You Stay by the fire');
	await expect(player).toHaveAttribute('data-node-id', 'b-loop');
	expect((await saved).status()).toBe(200);

	await page.reload();
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(player).toHaveAttribute('data-node-id', 'b-loop');
	await expect(player).toHaveAttribute('data-player-state', 'playing');
	await page.getByRole('button', { name: 'Move on' }).click();
	await expect(player).not.toHaveAttribute('data-node-id', 'b-loop');
});

test('two answers on the home page open a realm', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByText('Two answers, and a door opens.')).toBeVisible();
	await page.getByRole('radio', { name: 'Moonlight' }).check();
	await page.getByRole('radio', { name: 'They do' }).check();
	await expect(page.locator('.answer')).toContainText('The Raven Wood');
	await accessible(page);
	await page.getByRole('link', { name: 'Go in' }).click();
	await expect(page).toHaveURL(/\/verify-age\?next=%2Flibrary%3Frealm%3Dwood$/);
});

test('an ending, once found, is remembered', async ({ page }, info) => {
	await verifiedUser(page, testEmail(info));
	await page.goto('/play/demo-free');
	test.skip(!(await canPlaySound(page)), 'this browser build cannot play sound');

	const saved = page.waitForResponse(
		(r) => r.url().endsWith('/progress') && r.request().postData()!.includes('"done":true')
	);
	await page.getByRole('button', { name: 'Begin' }).click();
	await page.getByRole('button', { name: 'Turn back' }).click({ timeout: 30_000 });
	await expect(page.getByText('1 of 2 endings found')).toBeVisible({ timeout: 30_000 });
	await expect(page.getByText('One is still hidden.')).toBeVisible();
	await accessible(page);
	expect((await saved).status()).toBe(200);

	await page.goto('/library?realm=wood');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('The Raven Wood');
	await expect(page.getByText('1 of 2 endings found')).toBeVisible();
});

test('rooms can be filtered from the side menu, and empty filters say so', async ({
	page
}, info) => {
	await verifiedUser(page, testEmail(info));
	await page.goto('/library');
	const rooms = page.locator('main li');
	const all = await rooms.count();
	const menu = page.getByRole('navigation', { name: 'Filter rooms' });

	await menu.getByRole('link', { name: 'Free rooms' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Free rooms' })).toBeVisible();
	await expect(rooms).toHaveCount(1);

	await menu.getByRole('link', { name: 'Fast pace' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Fast pace' })).toBeVisible();
	expect(await rooms.count()).toBeLessThan(all);

	await menu.getByRole('link', { name: 'In progress' }).click();
	await expect(page.getByRole('heading', { name: 'Nothing here yet' })).toBeVisible();
	await page.getByRole('link', { name: 'Show all rooms' }).click();
	await expect(rooms).toHaveCount(all);
});

test('where the law wants a real check, a declined one says so and lets nothing through', async ({
	page
}, info) => {
	await signIn(page, testEmail(info));
	test.skip(!!process.env.E2E_BASE_URL, 'Caddy strips the country header this needs');
	// Their own word is enough at home, but not in a country that wants a real check.
	await page.goto('/verify-age');
	await page.getByRole('button', { name: "I'm 18 or older" }).click();
	await expect(page).toHaveURL(/\/library/);
	await page.setExtraHTTPHeaders({ 'X-Country-Code': 'GB' });
	await page.goto('/library');
	await expect(page).toHaveURL(/\/verify-age/);
	await page.getByRole('button', { name: 'Confirm my age' }).click();
	await page.getByRole('button', { name: 'Decline' }).click();
	await expect(page.getByRole('alert')).toContainText("couldn't confirm your age");
	await page.goto('/library');
	await expect(page).toHaveURL(/\/verify-age/);
});

test('subscribe from the plans page, cancel in one click, then delete the account', async ({
	page
}, info) => {
	await verifiedUser(page, testEmail(info));
	await page.goto('/pricing');
	await page.getByRole('link', { name: 'Choose Monthly' }).click();
	await page.getByRole('button', { name: 'Continue to payment' }).click();
	await page.getByRole('button', { name: /^Pay/ }).click();
	await expect(page.getByRole('heading', { name: 'Payment received' })).toBeVisible();

	await page.goto('/account');
	await expect(page.getByText(/Renews on/)).toBeVisible();
	// While it would still renew, the account can't be deleted.
	await page.getByRole('link', { name: 'Delete account' }).click();
	await page.getByRole('checkbox').check();
	await page.getByRole('button', { name: 'Delete account' }).click();
	await expect(page.getByRole('alert')).toContainText('Cancel your subscription first');

	await page.goto('/account');
	await page.getByRole('link', { name: 'Cancel subscription' }).click();
	await page.getByRole('button', { name: 'Cancel subscription' }).click();
	await page.getByRole('link', { name: 'Back to your account' }).click();
	await expect(page.getByText(/you keep access until/)).toBeVisible();

	await page.getByRole('link', { name: 'Delete account' }).click();
	await page.getByRole('checkbox').check();
	await page.getByRole('button', { name: 'Delete account' }).click();
	await expect(page).toHaveURL(/\/$/);
	await expect(page.getByRole('heading', { level: 1, name: /A voice in the dark/ })).toBeVisible();
	await page.goto('/account');
	await expect(page).toHaveURL(/\/login/);
});

test('paid media is out of reach without a plan, and the data export is complete', async ({
	page
}, info) => {
	const email = testEmail(info);
	await verifiedUser(page, email);
	const clips = '/api/play/demo-sub/clips?node=intro';
	expect((await page.request.get(clips)).status()).toBe(402);
	await grantSubscription(email);
	const res = await page.request.get(clips);
	expect(res.status()).toBe(200);
	const url: string = (await res.json()).clips['demo-sub-intro'].m4a;
	expect((await page.request.get(url)).status()).toBe(200);
	expect((await page.request.get(url.replace('demo-sub-intro', 'demo-sub-a'))).status()).toBe(403);

	const data = await (await page.request.get('/account/export')).json();
	expect(data.account.email).toBe(email);
	expect(data.plans).toHaveLength(1);
});

test('offline, a visitor gets a friendly page', async ({ page, context, browserName }) => {
	test.skip(browserName !== 'chromium', 'only Chromium can simulate offline service workers');
	await page.goto('/');
	await page.evaluate(async () => void (await navigator.serviceWorker.ready));
	await page.reload();
	await context.setOffline(true);
	await page.goto('/pricing');
	await expect(page.getByRole('heading', { name: "You're offline" })).toBeVisible();
	// Nothing but the app shell is ever stored on the device.
	const stored = await page.evaluate(async () => {
		const urls: string[] = [];
		for (const key of await caches.keys()) {
			for (const r of await (await caches.open(key)).keys()) urls.push(new URL(r.url).pathname);
		}
		return urls.filter((u) => !/^\/(_app|icons)\//.test(u)).sort();
	});
	expect(stored).toEqual(['/favicon.svg', '/manifest.webmanifest', '/offline', '/robots.txt']);
});
