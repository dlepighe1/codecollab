import { test, expect } from '@playwright/test';
import { io } from 'socket.io-client';

test('a burst of new files is stopped, explained and undone; leaving and returning still works', async ({ browser }) => {
    test.setTimeout(120000);
    const context = await browser.newContext();
    await context.addInitScript(() => {
        localStorage.setItem('codecollab_auth', JSON.stringify({ id: 'dev-limits', name: 'limits', username: 'limits', tier: 'Pro', dashboardTheme: 'Light' }));
        localStorage.setItem('codecollab_dev_plan', 'pro');
    });
    const page = await context.newPage();
    const roomId = `limits-${Date.now()}`;
    const url = `/#/room/collab/${roomId}`;
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.cm-content').first()).toContainText('Hello CodeCollab!', { timeout: 30000 });

    // A second connection for the same person keeps the shared allowance used up, so the
    // clicks below are refused however fast or slow this machine is.
    const script = io('http://127.0.0.1:3101', { transports: ['websocket'], auth: { devUser: { id: 'dev-limits', name: 'limits', plan: 'pro' } } });
    script.emit('join-room', { roomId });
    await new Promise((resolve) => { script.once('room-state', resolve); });
    let n = 0;
    const flood = setInterval(() => {
        for (let i = 0; i < 10; i++) script.emit('file:create', { roomId, file: { id: `script-${n++}`, name: 'script.js', type: 'file' }, parentId: null });
    }, 100);
    await expect.poll(() => n).toBeGreaterThan(100);
    const newFile = page.getByTitle('New File', { exact: true });
    for (let i = 0; i < 3; i++) await newFile.click();
    await expect(page.getByText('Too many changes at once').first()).toBeVisible();
    clearInterval(flood);
    script.close();
    await page.waitForTimeout(1500); // the correction for the last refused file
    const shown = await page.getByRole('button', { name: /^Open file / }).count();
    expect(shown).toBeLessThan(n);

    await page.getByRole('button', { name: 'Go to dashboard' }).click();
    await expect(page.locator('.cm-content')).toHaveCount(0);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.cm-content').first()).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole('button', { name: /^Open file / })).toHaveCount(shown); // the screen matched the server
    await expect(page.getByRole('button', { name: 'Show 1 room participant' })).toBeVisible();
});
