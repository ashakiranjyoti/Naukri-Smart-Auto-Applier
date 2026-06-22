const { test } = require('@playwright/test');
const LoginPage = require('../pages/LoginPage');
const ProfilePage = require('../pages/ProfilePage');
const { randomDelay } = require('../utils/helpers');
const logger = require('../utils/logger');
const config = require('../data/config.json');

/**
 * Bumps “last updated” on Naukri: tiny resume headline change + key skills touch.
 * Run before smart apply in the morning workflow (see package.json → daily:workflow).
 */
test('Profile refresh — headline + key skills', async ({ page }) => {
  test.setTimeout(600000);

  logger.banner('═══════════════════════════════════════════════');
  logger.banner('   PROFILE REFRESH (Recently Updated bump)    ');
  logger.banner('═══════════════════════════════════════════════');

  const loginPage = new LoginPage(page);
  const profilePage = new ProfilePage(page);

  await loginPage.navigate();
  await loginPage.login(config.user.email, config.user.password);
  await randomDelay(page, 2000, 4000);

  await profilePage.goToViewProfile();
  await profilePage.tweakResumeHeadline();
  await profilePage.refreshKeySkill(['Playwright', 'Automation']);

  logger.success('Profile refresh flow completed');
});
