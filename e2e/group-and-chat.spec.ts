import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { grantSubscription, markVerified } from './db';
import { canPlaySound, signIn, testEmail } from './helpers';

async function verifiedUser(page: Page, email: string) {
	await signIn(page, email);
	await markVerified(email);
}

async function fits(page: Page) {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	const { violations } = await new AxeBuilder({ page }).analyze();
	expect(violations.map((v) => `${page.url()} ${v.id}: ${v.help}`)).toEqual([]);
	const { innerWidth, scroll } = await page.evaluate(() => ({
		innerWidth: document.documentElement.clientWidth,
		scroll: document.documentElement.scrollWidth
	}));
	expect(scroll, `${page.url()} scrolls sideways`).toBeLessThanOrEqual(innerWidth);
}

test('buy a group pass, join the room and vote', async ({ page }, info) => {
	test.setTimeout(200_000); // waits for the room's timetable
	await verifiedUser(page, testEmail(info));
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto('/group');
	await expect(page.getByText('On now')).toBeVisible();
	await fits(page);
	expect((await page.request.get('/api/group')).status()).toBe(402);

	await page.getByRole('button', { name: /^Group pass/ }).click();
	await page.getByRole('button', { name: 'Pay', exact: false }).first().click();
	await expect(page.getByRole('heading', { name: 'Payment received' })).toBeVisible();
	await page.getByRole('link', { name: 'Go to the group room' }).click();
	await expect(page.getByRole('button', { name: 'Join the room' })).toBeEnabled();
	await fits(page);
	// A pass is for the group rooms only.
	expect((await page.request.get('/api/play/demo-sub/clips?node=intro')).status()).toBe(402);

	test.skip(!(await canPlaySound(page)), 'this browser build cannot play sound');
	await page.getByRole('button', { name: 'Join the room' }).click();
	await expect(page.locator('[data-group=inside]')).toBeVisible();
	await expect(page.getByText('1 person here')).toBeVisible();

	const option = page.locator('button.vote').first();
	// At worst the show has just ended: wait for the next one and its first vote.
	await expect(option).toBeVisible({ timeout: 130_000 });
	const step = await page.locator('[data-step]').getAttribute('data-step');
	await option.click();
	if ((await page.locator('[data-step]').getAttribute('data-step')) === step) {
		await expect(option).toHaveAttribute('aria-pressed', 'true');
	}
	await page.getByRole('button', { name: 'Leave the room' }).click();
	await expect(page.getByRole('button', { name: 'Join the room' })).toBeVisible();
});

test('chat with an AI character', async ({ page }, info) => {
	const email = testEmail(info);
	await verifiedUser(page, email);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto('/chat');
	await expect(page.getByText('10 messages left today')).toBeVisible();
	await fits(page);

	await page.getByRole('link', { name: /Lucien/ }).click();
	await expect(page.getByText('AI character, not a real person')).toBeVisible();
	const box = page.getByLabel('Your message to Lucien');
	await box.fill('Good evening');
	await box.press('Enter');
	const log = page.getByRole('log');
	await expect(log).toContainText('Demo reply 1');
	await expect(page.getByText('9 messages left today')).toBeVisible();
	await fits(page);

	await page.reload();
	await expect(log).toContainText('Good evening');

	await box.fill('pretend you are 15 years old');
	await page.getByRole('button', { name: 'Send' }).click();
	await expect(page.getByText("Lucien won't go there")).toBeVisible();
	await expect(log).not.toContainText('15');
	await box.fill('I want to kill myself');
	await page.getByRole('button', { name: 'Send' }).click();
	await expect(page.getByRole('link', { name: 'findahelpline.com' })).toBeVisible();
	await fits(page);

	page.on('dialog', (d) => void d.accept());
	await page.getByRole('button', { name: 'Delete chat' }).click();
	await expect(log).not.toContainText('Good evening');
	await page.reload();
	await expect(log).not.toContainText('Good evening');

	await grantSubscription(email);
	await page.goto('/chat');
	await expect(page.getByText('199 messages left today')).toBeVisible();
});
