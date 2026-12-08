const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const path = require('node:path');
const themeRoot = path.resolve(__dirname, '../..');
const labels = ['First client', 'Second client', 'Third client', 'Fourth client'];
const logo = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="120" height="40"%3E%3Crect width="120" height="40" fill="%23a2cbcc"/%3E%3C/svg%3E';

// Mirrors template-parts/builder/tabbed-layout.php with Small-Screen Tabs set to Swipe Cards.
function cardsMarkup() {
	return `<section class="mrn-content-builder__row mrn-content-builder__row--tabbed-layout">
	<div class="mrn-tabbed-layout mrn-tabbed-layout--orientation-horizontal mrn-tabbed-layout--transition-instant has-tab-mobile-cards" data-mrn-tabbed-layout data-mrn-tab-cards="767" data-mrn-equal-panel-heights="false">
		<div class="mrn-tabbed-layout__body">
			<div class="mrn-tabbed-layout__nav-wrap">
				<div class="mrn-tabbed-layout__nav" role="tablist" aria-label="Case studies">
					${labels.map((label, index) => `<button id="cards-tab-${index}" class="mrn-tabbed-layout__tab${index ? '' : ' is-active'}" type="button" role="tab" aria-selected="${index === 0}" aria-controls="cards-panel-${index}" tabindex="${index ? -1 : 0}" data-mrn-tab-button><span class="mrn-tabbed-layout__tab-label">${label}</span></button>`).join('')}
				</div>
			</div>
			<div class="mrn-tabbed-layout__panels">
				${labels.map((label, index) => `<div id="cards-panel-${index}" class="mrn-tabbed-layout__panel${index ? '' : ' is-active'}" role="tabpanel" aria-labelledby="cards-tab-${index}" data-mrn-tab-panel>
					<div class="mrn-tabbed-layout__card-head" aria-hidden="true"><img src='${logo}' alt=""><span class="mrn-tabbed-layout__card-label">${label}</span></div>
					<div class="example-card"><h3>${label} heading</h3><p>${label} result and quote.</p><a href="#case-${index}">View ${label} case study</a></div>
				</div>`).join('')}
			</div>
		</div>
	</div>
</section>`;
}

async function load(page, { script = true } = {}) {
	await page.setContent(`<!doctype html><html lang="en"><head><title>Swipe cards fixture</title></head><body><main><h1>Our work</h1>${cardsMarkup()}</main></body></html>`);
	await page.addStyleTag({ path: path.join(themeRoot, 'style.css') });
	await page.addStyleTag({ content: `body { margin: 0; font: 18px/1.5 sans-serif; color: #071c34; background: #fff; } main { padding: 16px; } .example-card { padding: 24px; background: #f2f3f7; border-radius: 16px; } .example-card a { color: #071c34; }` });
	if (script) {
		await page.addScriptTag({ path: path.join(themeRoot, 'js/front-end-tabs.js') });
	}
}

const track = page => page.locator('.mrn-tabbed-layout__panels');
const dots = page => page.locator('.mrn-tabbed-layout__dot');

test.describe('Tabbed Layout swipe cards', () => {
	test('phones show every panel as a card in one swipe row with dot buttons', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await load(page);
		await expect(page.locator('.mrn-tabbed-layout__nav-wrap')).toBeHidden();
		await expect(page.locator('[data-mrn-tab-panel]:visible')).toHaveCount(4);
		const layout = await track(page).evaluate(el => ({ overflow: getComputedStyle(el).overflowX, snap: getComputedStyle(el).scrollSnapType, wide: el.scrollWidth > el.clientWidth * 3, tops: [...el.children].map(c => c.getBoundingClientRect().top) }));
		expect(layout.overflow).toBe('auto');
		expect(layout.snap).toContain('x');
		expect(layout.wide).toBe(true);
		expect(new Set(layout.tops).size).toBe(1);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
		await expect(track(page)).toHaveAttribute('role', 'region');
		await expect(track(page)).toHaveAttribute('aria-roledescription', 'carousel');
		await expect(track(page)).toHaveAttribute('aria-label', 'Case studies');
		await expect(page.locator('#cards-panel-2')).toHaveAttribute('role', 'group');
		await expect(page.locator('#cards-panel-2')).toHaveAttribute('aria-roledescription', 'slide');
		await expect(page.getByRole('group', { name: 'Third client' })).toBeVisible();
		await expect(page.locator('#cards-panel-0 .mrn-tabbed-layout__card-head')).toBeVisible();
		expect(await page.locator('#cards-panel-0 .mrn-tabbed-layout__card-head img').evaluate(img => Math.round(img.getBoundingClientRect().height))).toBe(32);
		await expect(dots(page)).toHaveCount(4);
		await expect(dots(page).nth(0)).toHaveAttribute('aria-current', 'true');
		await expect(dots(page).nth(1)).toHaveAccessibleName('Show card 2 of 4');
		const box = await dots(page).nth(1).boundingBox();
		expect(box.width).toBeGreaterThanOrEqual(24);
		expect(box.height).toBeGreaterThanOrEqual(24);
		const results = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
		expect(results.violations.map(v => v.id)).toEqual([]);
	});

	test('dots move between cards and follow a swipe', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await load(page);
		await dots(page).nth(2).click();
		await expect.poll(() => track(page).evaluate(el => Math.round(el.scrollLeft / (el.children[1].offsetLeft - el.children[0].offsetLeft)))).toBe(2);
		await expect(dots(page).nth(2)).toHaveAttribute('aria-current', 'true');
		await expect(dots(page).nth(0)).not.toHaveAttribute('aria-current', 'true');
		await track(page).evaluate(el => { el.scrollLeft = (el.children[1].offsetLeft - el.children[0].offsetLeft) * 3; });
		await expect(dots(page).nth(3)).toHaveAttribute('aria-current', 'true');
	});

	test('keyboard focus brings an off-screen card into view', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await load(page);
		await page.locator('a[href="#case-3"]').focus();
		await expect.poll(() => page.locator('#cards-panel-3').evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth + 1; })).toBe(true);
	});

	test('wider screens keep ordinary tabs and open on the card last in view', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await load(page);
		await dots(page).nth(2).click();
		await expect.poll(() => track(page).evaluate(el => el.scrollLeft / (el.children[1].offsetLeft - el.children[0].offsetLeft))).toBe(2);
		await expect(dots(page).nth(2)).toHaveAttribute('aria-current', 'true');
		await page.setViewportSize({ width: 1200, height: 900 });
		await expect(page.locator('.mrn-tabbed-layout__nav-wrap')).toBeVisible();
		await expect(page.locator('.mrn-tabbed-layout__dots')).toBeHidden();
		await expect(page.locator('[data-mrn-tab-panel]:visible')).toHaveCount(1);
		await expect(page.locator('#cards-panel-2 .mrn-tabbed-layout__card-head')).toBeHidden();
		await expect(page.locator('#cards-panel-2')).toBeVisible();
		await expect(page.locator('#cards-tab-2')).toHaveAttribute('aria-selected', 'true');
		await expect(page.locator('#cards-panel-2')).toHaveAttribute('role', 'tabpanel');
		await expect(track(page)).not.toHaveAttribute('role', /.+/);
		await page.locator('#cards-tab-0').click();
		await expect(page.locator('#cards-panel-0')).toBeVisible();
		await page.setViewportSize({ width: 390, height: 844 });
		await expect(dots(page).nth(0)).toHaveAttribute('aria-current', 'true');
		await expect(page.locator('[data-mrn-tab-panel]:visible')).toHaveCount(4);
	});

	test('without JavaScript phones still get the swipe row and wide screens the tab strip', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await load(page, { script: false });
		await expect(page.locator('.mrn-tabbed-layout__nav-wrap')).toBeHidden();
		await expect(page.locator('[data-mrn-tab-panel]:visible')).toHaveCount(4);
		await expect(page.locator('.mrn-tabbed-layout__dots')).toHaveCount(0);
		await page.setViewportSize({ width: 1200, height: 900 });
		await expect(page.locator('.mrn-tabbed-layout__nav-wrap')).toBeVisible();
	});
});
