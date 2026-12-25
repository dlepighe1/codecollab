import { test, expect, type BrowserContext, type Page } from '@playwright/test';

async function identity(context: BrowserContext, id: string) {
  await context.addInitScript(id => {
    localStorage.setItem('codecollab_auth', JSON.stringify({ id: `dev-${id}`, name: id, username: id, tier: 'Pro', dashboardTheme: 'Light' }));
    localStorage.setItem('codecollab_dev_plan', 'pro');
  }, id);
}
async function draw(page: Page, offset: number) {
  const canvas = page.locator('.tl-canvas').first();
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Whiteboard has no drawable bounds');
  await canvas.click({ position: { x: 150, y: 150 } });
  await page.keyboard.press('r');
  await page.mouse.move(box.x + 220 + offset, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 320 + offset, box.y + 300, { steps: 8 });
  await page.mouse.up();
}

test('whiteboard drawings reach a late joiner, survive offline edits and reload', async ({ browser }) => {
  test.skip(!!process.env.E2E_SHOWCASE, 'The showcase build has no whiteboard.');
  test.setTimeout(180000);
  const first = await browser.newContext();
  const second = await browser.newContext();
  try {
    await identity(first, `board-a-${Date.now()}`);
    await identity(second, `board-b-${Date.now()}`);
    const a = await first.newPage(), b = await second.newPage();
    const errors: string[] = [];
    a.on('pageerror', e => errors.push(e.message)); b.on('pageerror', e => errors.push(e.message));
    a.on('requestfailed', request => console.log('Whiteboard request failed:', request.url().split('?')[0], request.failure()?.errorText));
    const url = `/#/room/collab/board-${Date.now()}`;
    await a.goto(url);
    await expect(a.locator('.cm-content').first()).toContainText('Hello CodeCollab!', { timeout: 60000 });
    await a.getByRole('tab', { name: 'Whiteboard', exact: true }).click();
    await draw(a, 0);
    await expect(a.locator('.tl-shape')).toHaveCount(1);
    await b.goto(url);
    await expect(b.locator('.cm-content').first()).toContainText('Hello CodeCollab!', { timeout: 60000 });
    await b.getByRole('tab', { name: 'Whiteboard', exact: true }).click();
    await expect(b.locator('.tl-shape')).toHaveCount(1);
    await second.setOffline(true);
    await draw(b, 140);
    await expect(b.locator('.tl-shape')).toHaveCount(2);
    await second.setOffline(false);
    await expect(a.locator('.tl-shape')).toHaveCount(2);
    await a.reload();
    await expect(a.locator('.cm-content').first()).toContainText('Hello CodeCollab!');
    await a.getByRole('tab', { name: 'Whiteboard', exact: true }).click();
    await expect(a.locator('.tl-shape')).toHaveCount(2);
    expect(errors).toEqual([]);
  } finally { await first.close(); await second.close(); }
});
