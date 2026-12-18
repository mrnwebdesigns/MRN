const { test, expect } = require('@playwright/test');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');

async function example(page, runtime = 'motion') {
	await page.setContent(`
		<div style="height:150vh"></div>
		<div class="mrn-compare" data-demo="1" style="width:320px;--comparison-ratio:4/3">
			<div class="mrn-compare__pane"><img alt="Cloudy glass"><span>Before</span></div>
			<div class="mrn-compare__pane"><img alt="Clear glass"><span>After</span></div>
			<input hidden type="range" min="0" max="100" value="42" aria-label="Compare Before and After">
			<span class="mrn-compare__handle" aria-hidden="true"></span>
		</div>`);
	await page.addStyleTag({ path: path.join(root, 'css/layouts/before-after.css') });
	await page.addScriptTag({ path: path.join(root, 'js/vendor', runtime + '.js') });
	await page.addScriptTag({ path: path.join(root, 'js/before-after.js') });
	return page.getByRole('slider');
}

for (const runtime of ['motion', 'motion-core']) {
	test(runtime + ' animates only on first entry and restores the initial position', async ({ page }) => {
		const slider = await example(page, runtime);
		await expect(slider).toHaveValue('42');
		await slider.scrollIntoViewIfNeeded();
		await expect(slider).not.toHaveValue('42');
		await page.waitForTimeout(2300);
		await expect(slider).toHaveValue('42');
		await page.evaluate(() => scrollTo(0, 0));
		await expect(slider).not.toBeInViewport();
		await slider.scrollIntoViewIfNeeded();
		await page.waitForTimeout(400);
		await expect(slider).toHaveValue('42');
	});
}

test('keyboard input cancels the demo and announces both percentages', async ({ page }) => {
	const slider = await example(page);
	await slider.scrollIntoViewIfNeeded();
	await expect(slider).not.toHaveValue('42');
	await slider.press('Home');
	await slider.press('ArrowRight');
	await page.waitForTimeout(500);
	await expect(slider).toHaveAttribute('aria-valuetext', 'Before 1%, After 99%');
	await slider.press('End');
	await expect(slider).toHaveValue('100');
});

test('reduced motion keeps the initial value until a pointer moves it', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	const slider = await example(page);
	await slider.scrollIntoViewIfNeeded();
	await page.waitForTimeout(500);
	await expect(slider).toHaveValue('42');
	await slider.click({ position: { x: 75, y: 80 } });
	expect(Number(await slider.inputValue())).toBeLessThan(30);
});
