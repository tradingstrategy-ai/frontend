import { expect, test } from '@playwright/test';

test.describe('home page', () => {
	test.beforeEach(async ({ page }) => {
		await page.goto('/');
	});

	test('should display hero banner', async ({ page }) => {
		await expect(page.getByTestId('home-hero-banner')).toBeVisible();
	});

	test('should include blog roll', async ({ page }) => {
		const blogRoll = page.locator('[data-testid="blog-roll"]:visible');
		await expect(blogRoll.getByRole('link', { name: 'Read post' })).toHaveCount(3);
	});
});
