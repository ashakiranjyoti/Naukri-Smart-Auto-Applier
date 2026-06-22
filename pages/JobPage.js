const path = require('path');
const fs = require('fs');
const { randomDelay, dismissPopups, normalizeUrl, isCompanyExternalUrl } = require('../utils/helpers');
const { getAIResponse, handleChatbotWithAI: runChatbotWithAI } = require('../utils/geminiHandler');
const logger = require('../utils/logger');
const config = require('../data/config.json');
const USER_PROFILE = require('../data/userProfile');

const SCREENSHOT_DIR = path.join(__dirname, '..', 'screenshots');
if (!fs.existsSync(SCREENSHOT_DIR)) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

class JobPage {
  constructor(page) {
    this.page = page;
    this.searchUrl = '';
  }

  setSearchUrl(url) { this.searchUrl = url; }

  // ─────────────────────────────────────────────────────────
  //   Extract full job details from the open job page
  // ─────────────────────────────────────────────────────────
  async extractFullJobDetails(jobInfo) {
    try {
      const descSelectors = [
        '[class*="job-description"]', '[class*="jobDescription"]',
        '[class*="jd-desc"]', '#job-description', '.dang-inner-html',
        '[class*="JDC"]', 'section[class*="desc"]',
      ];
      let description = '';
      for (const sel of descSelectors) {
        try {
          const el = this.page.locator(sel).first();
          if (await el.isVisible({ timeout: 800 }).catch(() => false)) {
            description = (await el.textContent().catch(() => '')).trim();
            if (description.length > 50) break;
          }
        } catch {}
      }

      const skillTags = [];
      try {
        const tagEls = await this.page.locator('[class*="tag"], [class*="skill"], [class*="chip"]').all();
        for (const tag of tagEls.slice(0, 20)) {
          const t = (await tag.textContent().catch(() => '')).trim();
          if (t && t.length > 1 && t.length < 40) skillTags.push(t);
        }
      } catch {}

      let postedDate = '';
      try {
        const dateEl = this.page.locator('[class*="posted"], [class*="fresh"], time').first();
        postedDate = (await dateEl.textContent({ timeout: 800 }).catch(() => '')).trim();
      } catch {}

      let salary = '';
      try {
        const salaryEl = this.page.locator('[class*="salary"], [class*="package"], [class*="ctc"]').first();
        salary = (await salaryEl.textContent({ timeout: 800 }).catch(() => '')).trim();
      } catch {}

      return {
        description: description.substring(0, 500),
        skills: [...new Set(skillTags)].slice(0, 15).join(', '),
        postedDate,
        salary,
      };
    } catch (e) {
      logger.warn('extractFullJobDetails: ' + e.message);
      return { description: '', skills: '', postedDate: '', salary: '' };
    }
  }

  getMatchedKeywords(jobInfo, description = '') {
    const config = require('../data/config.json');
    const titleKeywords = Object.keys(config.scoring.titleKeywords);
    const text = `${jobInfo.title} ${jobInfo.company} ${description}`.toLowerCase();
    return titleKeywords.filter(kw => text.includes(kw.toLowerCase())).join(', ');
  }

  async openJob(link) {
    await this.page.goto(link, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await randomDelay(this.page, 2000, 2500);
    await dismissPopups(this.page);
  }

  async returnToSearch() {
    if (!this.searchUrl) return;
    try {
      await this.page.goto(this.searchUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await randomDelay(this.page, 1500, 2000);
    } catch (e) { logger.warn('returnToSearch: ' + e.message); }
  }

  async isSessionValid() {
    const loginBtn = this.page.locator('button.login-apply-button, button[class*="login-apply"]').first();
    return !await loginBtn.isVisible({ timeout: 1500 }).catch(() => false);
  }

  async isAlreadyApplied() {
    const sels = ['button.already-applied', 'button[class*="already-applied"]', '[class*="applied-tag"]', 'span[class*="applied-txt"]'];
    for (const sel of sels) {
      if (await this.page.locator(sel).first().isVisible({ timeout: 800 }).catch(() => false)) return true;
    }
    const btns = await this.page.locator('button').all();
    for (const btn of btns) {
      try {
        const text = (await btn.textContent())?.trim()?.toLowerCase();
        const cls = ((await btn.getAttribute('class')) ?? '').toLowerCase();
        if (text === 'applied' || cls.includes('already-applied')) return true;
      } catch {}
    }
    return false;
  }

  async isExternal() {
    if (await this.page.locator('button[data-automation-id="btnApplyOCS"]').first().isVisible({ timeout: 800 }).catch(() => false)) return true;
    const btns = await this.page.locator('button').all();
    for (const btn of btns) {
      try {
        const text = (await btn.textContent())?.trim()?.toLowerCase() ?? '';
        if (text.includes('company site') || text.includes('apply on company') || text.includes('apply on employer')) return true;
      } catch {}
    }
    return false;
  }

  /**
   * Resolve real company apply URL for "Apply on company site" jobs.
   * Ignores Naukri promo links (job-alerts, jobmail, etc.).
   * @param {string} jobListingUrl - original Naukri job-listings URL from search
   */
  async getExternalLink(jobListingUrl = '') {
    const candidates = [];
    const seen = new Set();

    const addCandidate = (href) => {
      const url = normalizeUrl(href);
      if (!url || seen.has(url)) return;
      if (isCompanyExternalUrl(url)) {
        seen.add(url);
        candidates.push(url);
      }
    };

    // OCS apply control (official external apply on Naukri)
    for (const sel of [
      'a[data-automation-id="btnApplyOCS"]',
      'button[data-automation-id="btnApplyOCS"]',
    ]) {
      const el = this.page.locator(sel).first();
      if (await el.isVisible({ timeout: 800 }).catch(() => false)) {
        const href = await el.getAttribute('href').catch(() => null);
        if (href) addCandidate(href);
        const wrapped = el.locator('xpath=ancestor::a[1]');
        if (await wrapped.count().catch(() => 0)) {
          const parentHref = await wrapped.getAttribute('href').catch(() => null);
          if (parentHref) addCandidate(parentHref);
        }
      }
    }

    // Anchors near "company site" / employer apply copy
    const companyAnchors = this.page.locator('a').filter({
      hasText: /company site|employer site|apply on company|apply on employer/i,
    });
    const anchorCount = await companyAnchors.count().catch(() => 0);
    for (let i = 0; i < Math.min(anchorCount, 8); i++) {
      const href = await companyAnchors.nth(i).getAttribute('href').catch(() => null);
      if (href) addCandidate(href);
    }

    // target=_blank links — strict filter (no href*="job" — that matched job-alerts junk)
    const blanks = await this.page.locator('a[target="_blank"]').all();
    for (const a of blanks.slice(0, 40)) {
      const href = await a.getAttribute('href').catch(() => null);
      if (href) addCandidate(href);
    }

    if (candidates.length > 0) {
      logger.info(`🌐 External company URL: ${candidates[0]}`);
      return candidates[0];
    }

    // Click OCS — capture company site in new tab
    const ocsBtn = this.page.locator(
      'button[data-automation-id="btnApplyOCS"], a[data-automation-id="btnApplyOCS"]',
    ).first();
    if (await ocsBtn.isVisible({ timeout: 1200 }).catch(() => false)) {
      try {
        const popupPromise = this.page.context().waitForEvent('page', { timeout: 7000 });
        await ocsBtn.click({ timeout: 4000 });
        const popup = await popupPromise;
        await popup.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
        const popupUrl = popup.url();
        await popup.close().catch(() => {});
        if (isCompanyExternalUrl(popupUrl)) {
          logger.info(`🌐 External URL (new tab): ${popupUrl}`);
          return popupUrl;
        }
        logger.warn(`External tab was not a company URL: ${popupUrl}`);
      } catch (e) {
        logger.warn(`Could not capture external tab: ${e.message}`);
      }
    }

    // No company URL — sheet should use Naukri job listing (same as chatbot)
    const fallback = jobListingUrl || this.page.url();
    logger.info(`🌐 No company URL found — using Naukri listing: ${fallback}`);
    return fallback;
  }

  async findApplyButton() {
    const autoBtn = this.page.locator('button[data-automation-id="btnApply"]').first();
    if (await autoBtn.isVisible({ timeout: 2000 }).catch(() => false)) return autoBtn;
    const classBtn = this.page.locator('button.apply-button:not(.already-applied):not([disabled])').first();
    if (await classBtn.isVisible({ timeout: 1000 }).catch(() => false)) return classBtn;
    const anchorBtn = this.page.locator('a[data-automation-id="btnApply"]').first();
    if (await anchorBtn.isVisible({ timeout: 1000 }).catch(() => false)) return anchorBtn;
    const allBtns = await this.page.locator('button').all();
    for (const btn of allBtns) {
      try {
        const text = (await btn.textContent())?.trim();
        const vis = await btn.isVisible().catch(() => false);
        const dis = await btn.isDisabled().catch(() => true);
        const cls = (await btn.getAttribute('class')) ?? '';
        if (vis && !dis && text === 'Apply' && !cls.includes('already-applied') && !cls.includes('login-apply') && !cls.includes('reg-apply')) return btn;
      } catch {}
    }
    return null;
  }

  async isChatbotVisible() {
    const DRAWER_SELECTORS = [
      '.chatbot_DrawerRoot',
      '[class*="chatbot_Drawer"]',
      '[class*="applyModal"]',
      '[class*="apply-modal"]',
    ];
    for (const sel of DRAWER_SELECTORS) {
      if (await this.page.locator(sel).first().isVisible({ timeout: 2000 }).catch(() => false)) {
        return sel;
      }
    }
    return null;
  }

  // ─────────────────────────────────────────────────────────
  //   AI Chatbot Handler — fill screening form via Gemini / fallbacks
  //   Returns { success, reason } (never throws)
  // ─────────────────────────────────────────────────────────
  async executeChatbotAI(job = {}, userProfile = null) {
    try {
      const drawerSel = await this.isChatbotVisible();
      if (!drawerSel) {
        return { success: false, reason: 'Chatbot drawer not visible' };
      }

      const title = job.title || 'job';
      const company = job.company || '';
      logger.info(`🤖 AI Chatbot handler started for "${title}" @ ${company}`);

      for (let round = 1; round <= 20; round++) {
        await randomDelay(this.page, 1000, 2000);

        const drawerVisible = await this.page.locator(drawerSel).first()
          .isVisible({ timeout: 1000 }).catch(() => false);
        if (!drawerVisible) {
          logger.success('✅ Chatbot drawer closed');
          return { success: true };
        }

        if (await this.isAlreadyApplied()) {
          logger.success('✅ Marked as applied on Naukri');
          return { success: true };
        }

        logger.info(`  Round ${round}...`);
        const answered = await this._answerCurrentQuestion(drawerSel);
        const proceeded = await this._clickActionButton(drawerSel);
        if (!answered && !proceeded) {
          logger.warn(`  Round ${round}: stuck — stopping`);
          break;
        }
      }

      if (await this.isAlreadyApplied()) {
        return { success: true };
      }

      const stillOpen = await this.isChatbotVisible();
      if (!stillOpen) {
        return { success: true };
      }

      return { success: false, reason: 'Chatbot flow incomplete or drawer still open' };
    } catch (err) {
      return { success: false, reason: err.message };
    }
  }

  async _extractQuestionText(drawerSel) {
    const drawer = this.page.locator(drawerSel).first();
    const questionSelectors = [
      '[class*="question"]', '[class*="Question"]',
      '[class*="chatbot"] p', '[class*="chatbot"] label',
      '[class*="chatbot"] h3', '[class*="chatbot"] h4',
      '[class*="form-label"]', '[class*="field-label"]',
      'label:not([for])', 'p',
    ];
    for (const sel of questionSelectors) {
      try {
        const el = drawer.locator(sel).first();
        if (await el.isVisible({ timeout: 500 }).catch(() => false)) {
          const text = (await el.textContent())?.trim();
          if (text && text.length > 3 && text.length < 300) { logger.info(`  Q: "${text.substring(0, 70)}"`); return text; }
        }
      } catch {}
    }
    try {
      const fullText = await drawer.textContent().catch(() => '');
      const lines = fullText.split('\n').map(l => l.trim()).filter(l => l.length > 5 && l.length < 200);
      if (lines.length > 0) return lines[0];
    } catch {}
    return '';
  }

  async _answerCurrentQuestion(drawerSel) {
    const drawer = this.page.locator(drawerSel).first();
    let answered = false;
    const questionText = await this._extractQuestionText(drawerSel);

    const radios = await drawer.locator('input[type="radio"]').all();
    if (radios.length > 0) {
      const radioOptions = [];
      for (const radio of radios) {
        try {
          const id = await radio.getAttribute('id');
          const val = await radio.getAttribute('value') ?? '';
          let labelText = val;
          if (id) { const lt = await this.page.locator(`label[for="${id}"]`).textContent().catch(() => ''); if (lt.trim()) labelText = lt.trim(); }
          if (!labelText) { labelText = await radio.evaluate(el => { const p = el.closest('label') || el.parentElement; return p ? p.textContent.trim() : ''; }).catch(() => '') || val; }
          radioOptions.push({ radio, label: labelText });
        } catch {}
      }
      if (radioOptions.length > 0) {
        const optTexts = radioOptions.map(r => r.label).filter(Boolean);
        logger.info(`  Radio: [${optTexts.join(' | ')}]`);
        const aiAnswer = questionText ? await getAIResponse(questionText, optTexts) : optTexts[0];
        const best = radioOptions.find(r => r.label.toLowerCase().includes(aiAnswer.toLowerCase()) || aiAnswer.toLowerCase().includes(r.label.toLowerCase())) || radioOptions[0];
        await best.radio.click({ force: true });
        logger.info(`  ✓ Radio: "${best.label}"`);
        await randomDelay(this.page, 500, 900);
        answered = true;
      }
    }

    const selects = await drawer.locator('select').all();
    for (const sel of selects) {
      try {
        if (!await sel.isVisible().catch(() => false)) continue;
        const options = await sel.locator('option').all();
        const opts = [];
        for (const opt of options) {
          const val = await opt.getAttribute('value');
          const text = (await opt.textContent())?.trim() ?? '';
          if (val && val !== '' && val !== '0' && val !== 'null') opts.push({ value: val, text });
        }
        if (opts.length > 0) {
          const aiAnswer = questionText ? await getAIResponse(questionText, opts.map(o => o.text)) : opts[0].text;
          const best = opts.find(o => o.text.toLowerCase().includes(aiAnswer.toLowerCase()) || aiAnswer.toLowerCase().includes(o.text.toLowerCase())) || opts[0];
          await sel.selectOption(best.value);
          logger.info(`  ✓ Dropdown: "${best.text}"`);
          await randomDelay(this.page, 400, 700);
          answered = true;
        }
      } catch (e) { logger.warn('  Dropdown: ' + e.message); }
    }

    const inputs = await drawer.locator('input[type="text"], input[type="number"], input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"])').all();
    for (const input of inputs) {
      try {
        if (!await input.isVisible().catch(() => false)) continue;
        if (await input.isDisabled().catch(() => true)) continue;
        const currentVal = await input.inputValue().catch(() => '');
        if (currentVal.length > 0) continue;
        const placeholder = (await input.getAttribute('placeholder') ?? '').trim();
        const inputId = await input.getAttribute('id') ?? '';
        let labelText = '';
        if (inputId) labelText = await this.page.locator(`label[for="${inputId}"]`).textContent().catch(() => '');
        const inputQ = (labelText || placeholder || questionText || '').trim();
        const aiAnswer = await getAIResponse(inputQ);
        await input.click(); await input.fill(''); await input.type(String(aiAnswer), { delay: 60 });
        logger.info(`  ✓ Input: "${aiAnswer}"`);
        await randomDelay(this.page, 400, 700);
        answered = true;
      } catch (e) { logger.warn('  Input: ' + e.message); }
    }

    const textareas = await drawer.locator('textarea').all();
    for (const ta of textareas) {
      try {
        if (!await ta.isVisible().catch(() => false)) continue;
        const currentVal = await ta.inputValue().catch(() => '');
        if (currentVal.length > 0) continue;
        const aiAnswer = await getAIResponse(questionText || 'Describe yourself professionally');
        await ta.click(); await ta.fill(''); await ta.type(String(aiAnswer), { delay: 50 });
        logger.info(`  ✓ Textarea: "${String(aiAnswer).substring(0, 40)}"`);
        await randomDelay(this.page, 400, 700);
        answered = true;
      } catch (e) { logger.warn('  Textarea: ' + e.message); }
    }
    return answered;
  }

  async _clickActionButton(drawerSel) {
    const drawer = this.page.locator(drawerSel).first();
    const actionBtns = await drawer.locator('button').all();
    const priorities = ['submit', 'apply now', 'apply', 'finish', 'done', 'continue', 'next', 'proceed', 'save', 'ok'];
    for (const priority of priorities) {
      for (const btn of actionBtns) {
        try {
          const text = (await btn.textContent())?.trim()?.toLowerCase() ?? '';
          if (await btn.isVisible().catch(() => false) && !await btn.isDisabled().catch(() => true) && text.includes(priority)) {
            logger.info(`  → "${text}"`); await btn.click(); await randomDelay(this.page, 1000, 2000); return true;
          }
        } catch {}
      }
    }
    for (const btn of actionBtns) {
      try {
        const text = (await btn.textContent())?.trim()?.toLowerCase() ?? '';
        const cls = (await btn.getAttribute('class') ?? '').toLowerCase();
        if (await btn.isVisible().catch(() => false) && !await btn.isDisabled().catch(() => true) &&
            !text.includes('close') && !text.includes('back') && !text.includes('cancel') && !cls.includes('close')) {
          logger.info(`  → fallback: "${text}"`); await btn.click(); await randomDelay(this.page, 1000, 1500); return true;
        }
      } catch {}
    }
    return false;
  }

  async takeScreenshot(jobInfo, index) {
    try {
      const filename = `job_${String(index).padStart(3, '0')}_${(jobInfo.company || 'unknown').replace(/[^a-z0-9]/gi, '_').substring(0, 20)}.png`;
      await this.page.screenshot({ path: path.join(SCREENSHOT_DIR, filename), fullPage: false });
      logger.info(`📸 ${filename}`);
    } catch {}
  }

  // ─────────────────────────────────────────────────────────
  //   MAIN APPLY — Returns detailed result object
  //   easy_apply → auto apply
  //   chatbot    → log to sheet, skip apply
  //   external   → log to sheet, skip apply
  // ─────────────────────────────────────────────────────────
  async applyToJob(jobInfo) {
    if (!jobInfo?.link) return { status: 'failed', applyType: 'unknown' };
    try {
      await this.openJob(jobInfo.link);
      if (!await this.isSessionValid()) return { status: 'session_lost', applyType: 'unknown' };

      if (await this.isAlreadyApplied()) {
        logger.skip('Already applied on Naukri');
        return { status: 'already_applied', applyType: 'naukri', jobUrl: this.page.url() };
      }

      // Extract job details for sheet logging
      const extraDetails = await this.extractFullJobDetails(jobInfo);
      const matchedKeywords = this.getMatchedKeywords(jobInfo, extraDetails.description);
      const naukriLink = this.page.url();

      // ── EXTERNAL JOB ──
      if (await this.isExternal()) {
        const listingUrl = jobInfo.link || naukriLink;
        const companyUrl = await this.getExternalLink(listingUrl);
        const externalLink = isCompanyExternalUrl(companyUrl) ? companyUrl : '';
        logger.skip(`🌐 External — sheet | listing: ${listingUrl}${externalLink ? ` | company: ${externalLink}` : ''}`);
        return {
          status: 'external',
          applyType: 'external',
          applyMethod: 'external',
          method: 'external',
          score: jobInfo.score ?? 0,
          jobUrl: listingUrl,
          link: jobInfo.link || listingUrl,
          externalLink: externalLink || undefined,
          matchedKeywords,
          ...extraDetails,
        };
      }

      // ── FIND APPLY BUTTON ──
      const applyBtn = await this.findApplyButton();
      if (!applyBtn) {
        return { status: 'failed', applyType: 'unknown', jobUrl: naukriLink, matchedKeywords, ...extraDetails };
      }

      // ── CLICK APPLY ──
      logger.info('Clicking Apply...');
      await applyBtn.click({ force: true });
      await randomDelay(this.page, 2000, 3000);

      // ── CHECK FOR CHATBOT ──
      const chatbotSel = await this.isChatbotVisible();
      const basePayload = {
        jobUrl: naukriLink,
        matchedKeywords,
        score: jobInfo.score ?? 0,
        ...extraDetails,
      };

      if (chatbotSel) {
        const jobScore = jobInfo.score ?? 0;
        const minScoreForAI = config.options?.minScoreForChatbotAI ?? 70;

        if (jobScore >= minScoreForAI) {
          console.log(`[ChatbotAI] Attempting for ${jobInfo.title} @ ${jobInfo.company} (score: ${jobScore})`);
          try {
            const aiResult = await runChatbotWithAI(this.page, jobInfo, USER_PROFILE);
            if (aiResult.success) {
              const confirmed = await this.isAlreadyApplied();
              console.log(`[ChatbotAI] Success${confirmed ? ' (confirmed applied)' : ''}`);
              return {
                status: 'applied',
                applyType: 'easy_apply',
                applyMethod: 'chatbot_ai',
                method: 'chatbot_ai',
                score: jobScore,
                ...basePayload,
              };
            }
            console.log(`[ChatbotAI] Failed: ${aiResult.reason ?? 'AI failed'}`);
            return {
              status: 'chatbot',
              applyType: 'chatbot',
              applyMethod: 'chatbot',
              reason: aiResult.reason ?? 'AI failed',
              score: jobScore,
              ...basePayload,
            };
          } catch (err) {
            console.warn(`[ChatbotAI] Failed for ${jobInfo.title} @ ${jobInfo.company}:`, err.message);
            return {
              status: 'chatbot',
              applyType: 'chatbot',
              applyMethod: 'chatbot',
              reason: 'AI exception',
              score: jobScore,
              ...basePayload,
            };
          }
        }

        console.log(`[ChatbotAI] Skipped: score ${jobScore} < ${minScoreForAI} (manual sheet only)`);
        return {
          status: 'chatbot',
          applyType: 'chatbot',
          applyMethod: 'chatbot',
          reason: 'Score below AI threshold',
          score: jobScore,
          ...basePayload,
        };
      }

      // ── EASY APPLY: No chatbot → applied! ──
      const confirmed = await this.isAlreadyApplied();
      logger.success(`⚡ Easy Apply — ${confirmed ? 'confirmed!' : 'sent (unconfirmed)'}`);
      return {
        status: 'applied',
        applyType: 'easy_apply',
        applyMethod: 'easy_apply',
        method: 'easy_apply',
        score: jobInfo.score ?? 0,
        ...basePayload,
      };

    } catch (e) {
      logger.error('applyToJob: ' + e.message);
      return { status: 'failed', applyType: 'unknown' };
    } finally {
      await this.returnToSearch();
    }
  }
}

module.exports = JobPage;
