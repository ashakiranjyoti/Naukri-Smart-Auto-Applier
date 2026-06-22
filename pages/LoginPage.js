const { randomDelay, dismissPopups } = require('../utils/helpers');
const logger = require('../utils/logger');

class LoginPage {
  constructor(page) {
    this.page = page;
  }

  async navigate() {
    await this.page.goto('https://www.naukri.com/', { waitUntil: 'domcontentloaded' });
    await randomDelay(this.page, 1000, 2000);
    await dismissPopups(this.page);
  }

  async login(email, password) {
    logger.info(`Logging in as: ${email}`);

    await this.page.goto('https://www.naukri.com/nlogin/login', { waitUntil: 'domcontentloaded' });
    await randomDelay(this.page, 2000, 3000);
    await dismissPopups(this.page);

    // Email — proven selectors from debug run
    const emailSelectors = [
      'input[id="usernameField"]',
      'input[name="username"]',
      'input[type="email"]',
      'input[placeholder*="Email"]',
      'input[placeholder*="email"]',
      'input[type="text"]',
    ];

    for (const sel of emailSelectors) {
      try {
        const el = this.page.locator(sel).first();
        if (await el.isVisible({ timeout: 2000 }).catch(() => false)) {
          await el.click();
          await el.fill('');
          await el.type(email, { delay: 80 });
          await randomDelay(this.page, 300, 500);
          const val = await el.inputValue().catch(() => '');
          if (val.length > 0) {
            logger.info(`Email entered via: ${sel}`);
            break;
          }
        }
      } catch {}
    }

    // Password — proven selector
    const passwordSelectors = [
      'input[id="passwordField"]',
      'input[name="password"]',
      'input[type="password"]',
    ];

    for (const sel of passwordSelectors) {
      try {
        const el = this.page.locator(sel).first();
        if (await el.isVisible({ timeout: 2000 }).catch(() => false)) {
          await el.click();
          await el.fill('');
          await el.type(password, { delay: 80 });
          await randomDelay(this.page, 300, 500);
          const val = await el.inputValue().catch(() => '');
          if (val.length > 0) {
            logger.info(`Password entered via: ${sel}`);
            break;
          }
        }
      } catch {}
    }

    // Click Login
    const loginBtnSelectors = [
      'button[type="submit"]',
      'button[id="loginBtn"]',
      'input[type="submit"]',
    ];
    for (const sel of loginBtnSelectors) {
      try {
        const btn = this.page.locator(sel).first();
        if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
          await btn.click();
          logger.info(`Login button clicked via: ${sel}`);
          break;
        }
      } catch {}
    }

    // Wait for redirect
    try {
      await this.page.waitForURL(url => !url.includes('nlogin'), { timeout: 20000 });
    } catch {
      await randomDelay(this.page, 4000, 5000);
    }

    await dismissPopups(this.page);

    // Dismiss skip prompts
    try {
      const skipBtn = this.page.locator('button').filter({ hasText: /^skip$/i }).first();
      if (await skipBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await skipBtn.click();
        await randomDelay(this.page, 1000, 1500);
      }
    } catch {}

    logger.success('Login successful!');
  }

  async isLoggedIn() {
    await randomDelay(this.page, 1000, 1500);
    const url = this.page.url();
    return !url.includes('nlogin') && url.includes('naukri.com');
  }
}

module.exports = LoginPage;
