import { test, expect, type Browser } from '@playwright/test';

async function person(browser: Browser, id: string) {
    const context = await browser.newContext();
    await context.addInitScript(id => {
        localStorage.setItem('codecollab_auth', JSON.stringify({ id: `dev-${id}`, name: id, username: id, tier: 'Pro', dashboardTheme: 'Light' }));
        localStorage.setItem('codecollab_dev_plan', 'pro');
    }, id);
    return context.newPage();
}

test('a removed person can only return with the host\'s approval', async ({ browser }) => {
    test.setTimeout(120000);
    const host = await person(browser, 'kick-host');
    const guest = await person(browser, 'kick-guest');
    const url = `/#/room/collab/kick-${Date.now()}`;
    await host.goto(url, { waitUntil: 'domcontentloaded' });
    await expect(host.locator('.cm-content').first()).toContainText('Hello CodeCollab!', { timeout: 30000 });
    await guest.goto(url, { waitUntil: 'domcontentloaded' });
    await expect(guest.locator('.cm-content').first()).toContainText('Hello CodeCollab!', { timeout: 30000 });

    guest.on('dialog', dialog => { void dialog.accept(); });
    await host.getByRole('button', { name: 'Show 2 room participants' }).click();
    await host.getByRole('button', { name: 'Remove kick-guest' }).click();
    await expect(guest).toHaveURL(/dashboard/);
    await expect(guest.locator('.cm-content')).toHaveCount(0); // the workspace has really closed

    await guest.goto(url, { waitUntil: 'domcontentloaded' });
    await expect(guest.getByText('Waiting for the host to let you in')).toBeVisible();
    await expect(host.getByText('Someone wants to join this room')).toBeVisible();
    await host.getByRole('button', { name: 'Let them in' }).click();
    await expect(guest.locator('.cm-content').first()).toContainText('Hello CodeCollab!');
});
