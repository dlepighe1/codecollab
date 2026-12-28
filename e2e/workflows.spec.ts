import { test, expect, type BrowserContext, type Locator } from '@playwright/test';

async function documentText(editor: Locator) {
    // Remote-cursor names are decorations inside cm-content, not document text.
    return editor.evaluate(element => {
        const copy = element.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('.cm-ySelectionCaret').forEach(caret => caret.remove());
        return copy.textContent?.trim() || '';
    });
}

async function identity(context: BrowserContext, id: string) {
    await context.addInitScript(id => {
        localStorage.setItem('codecollab_auth', JSON.stringify({ id: `dev-${id}`, name: id, username: id, tier: 'Pro', dashboardTheme: 'Light' }));
        localStorage.setItem('codecollab_dev_plan', 'pro');
    }, id);
}

test('template, real typing, file switch, reopen and two-client synchronization', async ({ browser }) => {
    test.setTimeout(120000);
    const first = await browser.newContext();
    const second = await browser.newContext();
    await identity(first, 'editor-a'); await identity(second, 'editor-b');
    const a = await first.newPage(); const b = await second.newPage();
    const errors: string[] = [];
    a.on('pageerror', e => errors.push(e.message)); b.on('pageerror', e => errors.push(e.message));
    const url = `/#/room/collab/e2e-${Date.now()}`;
    await a.goto(url, { waitUntil: 'domcontentloaded' });
    const editorA = a.locator('.cm-content').first();
    await expect(editorA).toContainText('Hello CodeCollab!', { timeout: 30000 });
    await editorA.click(); await a.keyboard.press('ControlOrMeta+End');
    await a.keyboard.type('\n// preserved with real key events');
    await b.goto(url, { waitUntil: 'domcontentloaded' });
    const editorB = b.locator('.cm-content').first();
    await expect(editorB).toContainText('preserved with real key events');
    await editorB.click(); await b.keyboard.press('ControlOrMeta+End');
    await b.keyboard.type('\n// second client');
    await expect(editorA).toContainText('second client');
    await a.getByTitle('New File', { exact: true }).click();
    const rename = a.getByRole('textbox', { name: 'Rename file or folder' });
    await rename.fill('other.js'); await rename.press('Enter');
    await a.getByText('other.js', { exact: true }).last().click();
    const otherEditor = a.locator('.cm-content').first();
    await expect(otherEditor).not.toContainText('preserved with real key events');
    await otherEditor.click(); await a.keyboard.type('// another file');
    await a.getByText('main.js', { exact: true }).last().click();
    await expect(a.locator('.cm-content').first()).toContainText('preserved with real key events');
    await first.setOffline(true);
    await a.locator('.cm-content').first().click(); await a.keyboard.press('ControlOrMeta+End');
    await a.keyboard.type('\n// offline edit');
    await first.setOffline(false);
    await expect(editorB).toContainText('offline edit');
    await a.reload({ waitUntil: 'domcontentloaded' });
    await expect(a.locator('.cm-content').first()).toContainText('second client');
    await a.getByText('other.js', { exact: true }).last().click();
    await expect(a.locator('.cm-content').first()).toContainText('another file');
    await a.getByText('main.js', { exact: true }).last().click();
    await a.locator('.cm-content').first().click();
    await a.keyboard.press('ControlOrMeta+A'); await a.keyboard.press('Backspace');
    await expect.poll(() => documentText(editorB)).toBe('');
    await a.reload({ waitUntil: 'domcontentloaded' }); await expect.poll(() => documentText(a.locator('.cm-content').first())).toBe('');
    expect(errors).toEqual([]);
    await first.close(); await second.close();
});

test('offline readiness disables Run and mobile navigation has names', async ({ page, context }) => {
    await identity(context, 'mobile');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/ready', route => route.fulfill({ status: 503, json: { ok: false, dependencies: { executor: { ok: false } } } }));
    await page.goto(`/#/room/playground/mobile-${Date.now()}`);
    await expect(page.locator('.cm-content')).toContainText('Hello CodeCollab!');
    await expect(page.locator('.focus-run-button').first()).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Go to dashboard' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open workspace account menu' })).toBeVisible();
    const box = await page.locator('.focus-run-button').first().boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: 'test-results/mobile-workspace.png', fullPage: true });
});

test('challenge statement and draft survive reload; mock cannot award a score', async ({ page, context }) => {
    await identity(context, 'challenge');
    await page.goto('/#/challenges');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('region', { name: 'Problem statement' })).toContainText('two distinct');
    await expect(page.locator('.cm-content')).toContainText('function twoSum');
    await page.locator('.cm-content').click(); await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type('\n// saved draft');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Draft saved on server', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.locator('.cm-content')).toContainText('saved draft');
    await expect(page.getByRole('button', { name: 'Submit solution' })).toBeDisabled();
});

test('showcase capabilities are explicit and unavailable tools cannot be used', async ({ page, context }) => {
    test.skip(!process.env.E2E_SHOWCASE, 'Showcase configuration only');
    await identity(context, 'showcase');
    await page.goto(`/#/room/playground/showcase-${Date.now()}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.cm-content')).toContainText('Hello CodeCollab!', { timeout: 30000 });
    await expect(page.locator('.focus-run-button').first()).toBeDisabled();
    await expect(page.getByRole('tab', { name: 'Whiteboard' })).toBeDisabled();
    await expect(page.getByText('Showcase: shared editing is available.', { exact: false })).toBeVisible();
    const response = await page.request.get('http://127.0.0.1:3101/ready');
    expect(response.status()).toBe(200);
    expect((await response.json()).capabilities.execution).toBe('disabled');
    expect(await page.evaluate(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('TldrawBoard')))).toBe(false);
});
