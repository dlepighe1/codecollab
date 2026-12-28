import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import Redis from 'ioredis';

// Run with `npm run test:e2e:execution`: real Piston behind the Redis queue and worker.
// The other browser tests use a mock engine or turn execution off.
async function identity(context: BrowserContext, id: string) {
    await context.addInitScript(id => {
        localStorage.setItem('codecollab_auth', JSON.stringify({ id: `dev-${id}`, name: id, username: id, tier: 'Pro', dashboardTheme: 'Light' }));
        localStorage.setItem('codecollab_dev_plan', 'pro');
    }, id);
}

async function runProgram(page: Page, code: string) {
    await page.locator('.cm-content').first().click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.insertText(code);
    const run = page.locator('.focus-run-button').first();
    await expect(run).toBeEnabled(); // stays disabled until the edit has reached the server
    await run.click();
}

test('Run executes real code through the Redis queue and shows it to everyone', async ({ browser }) => {
    test.setTimeout(120000);
    const stamp = Date.now();
    const first = await browser.newContext();
    const second = await browser.newContext();
    await identity(first, `runner-${stamp}`); await identity(second, `watcher-${stamp}`);
    const a = await first.newPage(); const b = await second.newPage();
    const errors: string[] = [];
    a.on('pageerror', e => errors.push(e.message)); b.on('pageerror', e => errors.push(e.message));
    const url = `/#/room/collab/run-${stamp}`;
    await a.goto(url, { waitUntil: 'domcontentloaded' });
    await expect(a.locator('.cm-content').first()).toContainText('Hello CodeCollab!', { timeout: 30000 });
    await b.goto(url, { waitUntil: 'domcontentloaded' });
    await expect(b.locator('.cm-content').first()).toContainText('Hello CodeCollab!', { timeout: 30000 });

    // The sum has to be computed, and the version is the sandbox's Node, not this machine's.
    await runProgram(a, `console.log("run-${stamp}", 1234 + 4321, process.version)`);
    const output = `run-${stamp} 5555 v20.11.1`;
    await expect(a.locator('.focus-terminal-line.stdout')).toContainText(output, { timeout: 50000 });
    await expect(b.locator('.focus-terminal-line.stdout')).toContainText(output);

    // Workers park each result in Redis for two minutes. In-process runs never do.
    const redis = new Redis(process.env.E2E_REDIS_URL!);
    try {
        const keys = await redis.keys('exec:result:*');
        const parked = (await Promise.all(keys.map(key => redis.lrange(key, 0, -1)))).flat();
        expect(parked.filter(raw => raw.includes(output))).toHaveLength(1);
    } finally { await redis.quit(); }

    // A crash is reported as an error, and the first run's output is gone.
    await runProgram(a, `throw new Error("boom-${stamp}")`);
    await expect(a.locator('.focus-terminal-line.stderr')).toContainText(`Error: boom-${stamp}`, { timeout: 50000 });
    await expect(a.locator('.focus-terminal-line.stdout')).toHaveCount(0);
    await expect(a.locator('.focus-run-button').first()).toBeEnabled();

    expect(errors).toEqual([]);
    await first.close(); await second.close();
});
