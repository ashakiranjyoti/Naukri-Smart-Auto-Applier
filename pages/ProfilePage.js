const { randomDelay, dismissPopups, dismissNaukriOverlays, slowScroll } = require('../utils/helpers');
const logger = require('../utils/logger');
const config = require('../data/config.json');

/**
 * Naukri profile “light touch” updates so the profile shows as recently updated.
 * Headline: Naukri often uses textarea[maxlength="250"] or hides the field until Edit;
 * sidebar “Resume headline” labels must not be clicked as if they were the editor.
 */
class ProfilePage {
  constructor(page) {
    this.page = page;
  }

  async goToViewProfile() {
    await dismissPopups(this.page);
    const urls = [
      'https://www.naukri.com/mnjuser/profile',
      'https://resume.naukri.com/resume-display',
      'https://resume.naukri.com/mnjuser/profile',
    ];
    for (const url of urls) {
      try {
        await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await randomDelay(this.page, 2000, 3500);
        await dismissPopups(this.page);
        if (!this.page.url().includes('nlogin')) {
          logger.info(`Profile area loaded: ${this.page.url()}`);
          break;
        }
      } catch (e) {
        logger.warn(`Navigate profile URL failed (${url}): ${e.message}`);
      }
    }

    const viewProfile = this.page.getByRole('link', { name: /view profile/i }).first();
    if (await viewProfile.isVisible({ timeout: 4000 }).catch(() => false)) {
      await viewProfile.click();
      await randomDelay(this.page, 2000, 3500);
      await dismissPopups(this.page);
      logger.info('Opened “View Profile” from link');
    }

    const editProfile = this.page.getByRole('link', { name: /edit profile/i })
      .or(this.page.getByRole('button', { name: /edit profile/i }))
      .first();
    if (await editProfile.isVisible({ timeout: 5000 }).catch(() => false)) {
      const pagesBefore = this.page.context().pages().length;
      await editProfile.click();
      await randomDelay(this.page, 2500, 4500);
      await dismissPopups(this.page);

      const ctx = this.page.context();
      const all = ctx.pages();
      if (all.length > pagesBefore) {
        const newest = all[all.length - 1];
        await newest.waitForLoadState('domcontentloaded').catch(() => {});
        await newest.bringToFront();
        this.page = newest;
        logger.info(`Edit Profile opened a new tab: ${newest.url().slice(0, 100)}…`);
      }

      logger.info('Opened “Edit Profile”');
    }

    await slowScroll(this.page, 3);
  }

  /**
   * User-configured deep link (copy from browser when headline editor is visible).
   */
  async _gotoConfiguredHeadlineUrl() {
    const url = (config.profile && config.profile.headlineEditorUrl || '').trim();
    if (!url) return false;
    await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await randomDelay(this.page, 2500, 4000);
    await dismissPopups(this.page);
    logger.info('Opened profile.headlineEditorUrl from config');
    return true;
  }

  async _scrollResumeHeadlineIntoView() {
    const marker = this.page.getByText(/resume\s*headline/i).first();
    if (await marker.isVisible({ timeout: 5000 }).catch(() => false)) {
      await marker.scrollIntoViewIfNeeded();
      await randomDelay(this.page, 500, 1000);
    }
  }

  /**
   * SPA sidebar: only real controls (link / tab / menuitem), not generic div/span
   * (those often only scroll and never open a textarea).
   */
  async _tryResumeHeadlineNavControl() {
    const nav = this.page.getByRole('link', { name: /resume\s*headline/i })
      .or(this.page.getByRole('menuitem', { name: /resume\s*headline/i }))
      .or(this.page.getByRole('tab', { name: /resume\s*headline/i }))
      .first();
    if (await nav.isVisible({ timeout: 2500 }).catch(() => false)) {
      await nav.click();
      await randomDelay(this.page, 2000, 3500);
      logger.info('Resume Headline: clicked sidebar nav (link/tab/menuitem)');
      return true;
    }
    return false;
  }

  /**
   * Expand headline editor: Edit in section, or explicit “edit headline” buttons.
   */
  async _openResumeHeadlineSection() {
    const editNamed = this.page.getByRole('button', { name: /edit.*resume.*headline|resume.*headline.*edit|edit headline/i }).first();
    if (await editNamed.isVisible({ timeout: 2000 }).catch(() => false)) {
      await editNamed.click();
      await randomDelay(this.page, 1500, 2500);
      logger.info('Resume Headline: clicked named Edit control');
      return;
    }

    const block = this.page.locator('div, section, article').filter({ hasText: /resume\s*headline/i }).first();
    if (await block.isVisible({ timeout: 4000 }).catch(() => false)) {
      await block.scrollIntoViewIfNeeded();
      const edit = block.getByRole('button', { name: /^edit$/i })
        .or(block.getByRole('button', { name: /edit/i }))
        .or(block.locator('[class*="edit" i], [class*="pencil" i], [aria-label*="edit" i]').first());
      if (await edit.first().isVisible({ timeout: 2000 }).catch(() => false)) {
        await edit.first().click();
        await randomDelay(this.page, 1500, 2500);
        logger.info('Resume Headline: clicked section Edit');
        return;
      }
    }

    const headlineLink = this.page.getByRole('link', { name: /resume\s*headline/i }).first();
    if (await headlineLink.isVisible({ timeout: 2000 }).catch(() => false)) {
      await headlineLink.click();
      await randomDelay(this.page, 1500, 2500);
      logger.info('Resume Headline: clicked headline link');
    }
  }

  /**
   * Naukri headline is very often maxlength 250; pick by attribute before “any textarea”.
   */
  async _pickHeadlineFieldHeuristic(root) {
    const byMax = root.locator('textarea[maxlength="250"]:visible, textarea[maxlength="249"]:visible');
    const nMax = await byMax.count().catch(() => 0);
    for (let i = 0; i < nMax; i++) {
      const el = byMax.nth(i);
      if (await el.isVisible({ timeout: 500 }).catch(() => false)) return el;
    }

    const testIds = root.locator('[data-testid*="headline" i], [id*="headline" i]');
    const nT = await testIds.count().catch(() => 0);
    for (let i = 0; i < nT; i++) {
      const node = testIds.nth(i);
      const tag = await node.evaluate((el) => el.tagName).catch(() => '');
      if (tag === 'TEXTAREA' || tag === 'INPUT') {
        if (await node.isVisible({ timeout: 500 }).catch(() => false)) return node;
      }
      const inner = node.locator('textarea, input[type="text"]').first();
      if (await inner.isVisible({ timeout: 500 }).catch(() => false)) return inner;
    }

    const all = root.locator('textarea:visible');
    const n = await all.count().catch(() => 0);
    if (n === 1) return all.first();
    for (let i = 0; i < n; i++) {
      const el = all.nth(i);
      const hint = `${await el.getAttribute('id').catch(() => '')} ${await el.getAttribute('name').catch(() => '')} ${await el.getAttribute('placeholder').catch(() => '')}`.toLowerCase();
      if (/headline|title|summary|describe/i.test(hint)) return el;
    }
    return null;
  }

  /**
   * Try to locate headline textarea/input on a root (Page or Frame).
   */
  async _pickHeadlineField(root) {
    const candidates = [
      root.getByRole('textbox', { name: /resume headline/i }),
      root.getByRole('textbox', { name: /headline/i }),
      root.locator('textarea[maxlength="250"]:visible'),
      root.locator('textarea[placeholder*="headline" i]'),
      root.locator('textarea[placeholder*="characters" i]'),
      root.locator('textarea[placeholder*="250" i]'),
      root.locator('input[placeholder*="headline" i]'),
      root.locator('textarea[name*="headline" i], input[name*="headline" i]'),
      root.locator('textarea[id*="headline" i], input[id*="headline" i]'),
      root.locator('#resumeHeadlineTxt, #resumeHeadline, #headlineTxt, input#headline'),
      root.locator('[formcontrolname*="headline" i]'),
    ];

    for (const loc of candidates) {
      const el = loc.first();
      if (await el.isVisible({ timeout: 900 }).catch(() => false)) return el;
    }

    const label = root.getByText(/resume\s*headline/i).first();
    if (await label.isVisible({ timeout: 1200 }).catch(() => false)) {
      const near = label.locator('xpath=following::textarea[1]').or(label.locator('xpath=following::input[@type="text"][1]'));
      const el = near.first();
      if (await el.isVisible({ timeout: 1200 }).catch(() => false)) return el;
    }

    const headSection = root.locator('div, section').filter({ hasText: /resume\s*headline/i }).first();
    const ce = headSection.locator('[contenteditable="true"]').first();
    if (await ce.isVisible({ timeout: 900 }).catch(() => false)) return ce;

    return await this._pickHeadlineFieldHeuristic(root);
  }

  async _pickFromAllFrames(picker) {
    let box = await picker(this.page);
    if (box) return box;
    for (const frame of this.page.frames()) {
      if (frame === this.page.mainFrame()) continue;
      try {
        box = await picker(frame);
        if (box) {
          logger.info(`Resume Headline: matched inside iframe (${String(frame.url()).slice(0, 88)}…)`);
          return box;
        }
      } catch {
        /* detached */
      }
    }
    return null;
  }

  async _tryResumeResumeHostPages() {
    const urls = [
      'https://resume.naukri.com/resume-display',
      'https://resume.naukri.com/mnjuser/profile',
      'https://www.naukri.com/mnjuser/profile',
    ];
    for (const url of urls) {
      try {
        await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 40000 });
        await randomDelay(this.page, 2500, 4000);
        await dismissPopups(this.page);
        const box = await this._pickFromAllFrames((r) => this._pickHeadlineField(r));
        if (box) return box;
      } catch {
        /* next */
      }
    }
    return null;
  }

  async _findHeadlineField() {
    const deepUrl = (config.profile && config.profile.headlineEditorUrl || '').trim();
    if (deepUrl) {
      await this._gotoConfiguredHeadlineUrl();
      const box = await this._pickFromAllFrames((r) => this._pickHeadlineField(r));
      if (box) return box;
    }

    let box = await this._pickFromAllFrames((r) => this._pickHeadlineField(r));
    if (box) return box;

    await this._scrollResumeHeadlineIntoView();
    box = await this._pickFromAllFrames((r) => this._pickHeadlineField(r));
    if (box) return box;

    await this._tryResumeHeadlineNavControl();
    box = await this._pickFromAllFrames((r) => this._pickHeadlineField(r));
    if (box) return box;

    await this._openResumeHeadlineSection();
    await randomDelay(this.page, 2500, 4000);
    box = await this._pickFromAllFrames((r) => this._pickHeadlineField(r));
    if (box) return box;

    await slowScroll(this.page, 10);
    await this._openResumeHeadlineSection();
    await randomDelay(this.page, 2000, 3500);
    box = await this._pickFromAllFrames((r) => this._pickHeadlineField(r));
    if (box) return box;

    box = await this._tryResumeResumeHostPages();
    if (box) return box;

    return null;
  }

  /**
   * Toggle a trailing space on resume headline (minimal change → save).
   */
  async tweakResumeHeadline() {
    await dismissPopups(this.page);

    const box = await this._findHeadlineField();

    if (!box || !(await box.isVisible({ timeout: 2000 }).catch(() => false))) {
      throw new Error(
        'Resume Headline field not found. Fix: open the headline editor in your browser, copy the URL from the address bar into data/config.json → profile.headlineEditorUrl, save, and run profile:refresh again.',
      );
    }

    await box.scrollIntoViewIfNeeded();
    await randomDelay(this.page, 400, 800);
    await box.click({ timeout: 5000 });

    const isEditable = await box.evaluate((el) => el.isContentEditable).catch(() => false);
    let text = '';
    if (isEditable) {
      text = (await box.innerText().catch(() => '')) || '';
    } else {
      text = (await box.inputValue().catch(() => '')) || '';
    }
    const trimmed = text.trimEnd();
    const newText = text.endsWith(' ') ? trimmed : `${trimmed} `;

    if (isEditable) {
      await box.evaluate((el, v) => {
        el.textContent = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }, newText);
    } else {
      await box.fill(newText);
    }
    logger.info('Resume Headline updated (trailing space toggle)');

    await this._clickSave('headline');
    await randomDelay(this.page, 2500, 4000);
    await dismissPopups(this.page);
    await dismissNaukriOverlays(this.page);
    await randomDelay(this.page, 800, 1500);
    await dismissNaukriOverlays(this.page);
  }

  /**
   * Re-touch Key skills (Playwright preferred, else Automation) then save.
   */
  async refreshKeySkill(preferredNames = ['Playwright', 'Automation']) {
    await dismissPopups(this.page);
    await dismissNaukriOverlays(this.page);
    await slowScroll(this.page, 2);

    const keySkillsHeading = this.page.getByText(/key skills/i).first();
    await keySkillsHeading.scrollIntoViewIfNeeded().catch(() => {});
    await randomDelay(this.page, 800, 1500);

    const section = this.page.locator('div, section').filter({ hasText: /key skills/i }).first();
    const editInSection = section.getByRole('button', { name: /edit/i }).first()
      .or(section.locator('a, span, button').filter({ hasText: /^edit$/i }).first());

    if (await editInSection.isVisible({ timeout: 5000 }).catch(() => false)) {
      await editInSection.click();
      logger.info('Key skills: Edit opened');
    } else {
      const anyEdit = this.page.getByRole('button', { name: /^edit$/i }).first();
      if (await anyEdit.isVisible({ timeout: 3000 }).catch(() => false)) {
        await anyEdit.click();
        logger.info('Key skills: Edit (generic) clicked');
      }
    }

    await randomDelay(this.page, 1500, 2500);
    await dismissNaukriOverlays(this.page);
    await randomDelay(this.page, 500, 1000);

    let touched = false;
    for (const name of preferredNames) {
      const chip = section.locator('span, div, li').filter({ hasText: new RegExp(`^\\s*${name}\\s*$`, 'i') }).first();
      if (await chip.isVisible({ timeout: 2500 }).catch(() => false)) {
        await chip.scrollIntoViewIfNeeded().catch(() => {});
        await dismissNaukriOverlays(this.page);
        try {
          await chip.click({ timeout: 8000 });
        } catch {
          await dismissNaukriOverlays(this.page);
          await chip.click({ force: true, timeout: 5000 });
          logger.info(`Key skills: chip “${name}” — used force click after overlay`);
        }
        await randomDelay(this.page, 300, 600);
        logger.info(`Key skills: clicked chip “${name}”`);
        touched = true;
        break;
      }
    }

    if (!touched) {
      const skillInput = section.locator('input[placeholder*="skill" i], input[id*="skill" i]').or(this.page.locator('input[placeholder*="skill" i], input[id*="skill" i]')).first();
      if (await skillInput.isVisible({ timeout: 3000 }).catch(() => false)) {
        const name = preferredNames[0];
        await skillInput.click();
        await skillInput.fill(name);
        await randomDelay(this.page, 400, 700);
        await this.page.keyboard.press('Enter').catch(() => {});
        logger.info(`Key skills: typed “${name}” + Enter`);
        touched = true;
      }
    }

    if (!touched) {
      logger.warn('Key skills: no Playwright/Automation chip or skill input found — still attempting Save');
    }

    await dismissNaukriOverlays(this.page);
    await this._clickSave('key skills');
    await randomDelay(this.page, 2000, 4000);
    await dismissPopups(this.page);
    logger.success('Profile refresh (key skills) finished');
  }

  async _clickSave(contextHint) {
    const save = this.page.getByRole('button', { name: /^save$/i });
    const n = await save.count().catch(() => 0);
    for (let i = 0; i < n; i++) {
      const btn = save.nth(i);
      if (await btn.isVisible({ timeout: 1000 }).catch(() => false)) {
        await btn.click();
        logger.info(`Save clicked (${contextHint})`);
        return;
      }
    }
    const fallback = this.page.locator('button').filter({ hasText: /^save$/i }).first();
    if (await fallback.isVisible({ timeout: 2000 }).catch(() => false)) {
      await fallback.click();
      logger.info(`Save clicked (${contextHint}, fallback)`);
      return;
    }
    logger.warn(`No Save button found (${contextHint}) — Naukri may auto-save`);
  }
}

module.exports = ProfilePage;
