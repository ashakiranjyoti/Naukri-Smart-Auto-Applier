const { test } = require('@playwright/test');

test('Debug - Find login form elements', async ({ page }) => {
  test.setTimeout(60000);
  await page.goto('https://www.naukri.com/nlogin/login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);

  console.log('\n========== ALL INPUTS ==========');
  const inputs = await page.locator('input').all();
  for (const input of inputs) {
    try {
      const type = await input.getAttribute('type');
      const placeholder = await input.getAttribute('placeholder');
      const id = await input.getAttribute('id');
      const name = await input.getAttribute('name');
      const visible = await input.isVisible().catch(() => false);
      console.log(`[${visible ? 'VISIBLE' : 'hidden'}] type="${type}" | placeholder="${placeholder}" | id="${id}" | name="${name}"`);
    } catch {}
  }

  console.log('\n========== ALL BUTTONS ==========');
  const buttons = await page.locator('button').all();
  for (const btn of buttons) {
    try {
      const text = (await btn.textContent())?.trim();
      const type = await btn.getAttribute('type');
      const id = await btn.getAttribute('id');
      const visible = await btn.isVisible().catch(() => false);
      console.log(`[${visible ? 'VISIBLE' : 'hidden'}] text="${text}" | type="${type}" | id="${id}"`);
    } catch {}
  }

  await page.waitForTimeout(15000);
});
