const { randomDelay, dismissPopups, slowScroll } = require('../utils/helpers');
const logger = require('../utils/logger');

class SearchPage {
  constructor(page) {
    this.page = page;
  }

  /**
   * Build search URL for a keyword with all filters
   */
  buildSearchUrl(keyword, config) {
    const slug = keyword.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
    const params = new URLSearchParams();
    params.set('k', keyword);
    if (config.location) params.set('l', config.location);
    if (config.experienceMin !== undefined) params.set('experience', String(config.experienceMin));
    if (config.freshness) params.set('freshness', String(config.freshness));
    return `https://www.naukri.com/${slug}-jobs?${params.toString()}`;
  }

  /**
   * Navigate to search URL
   */
  async navigateTo(url) {
    logger.info(`Navigating to: ${url}`);
    await this.page.goto(url, { waitUntil: 'domcontentloaded' });
    await randomDelay(this.page, 2000, 3000);
    await dismissPopups(this.page);
  }

  /**
   * Apply sidebar filters by scanning all labels
   */
  async _applyFilter(labelText) {
    await this.page.evaluate(() => window.scrollTo(0, 0));
    await this.page.waitForTimeout(300);
    const allLabels = await this.page.locator('label').all();
    for (const label of allLabels) {
      try {
        const text = (await label.textContent())?.trim() ?? '';
        if (text.toLowerCase().includes(labelText.toLowerCase())) {
          if (await label.isVisible().catch(() => false)) {
            await label.scrollIntoViewIfNeeded().catch(() => {});
            await label.click();
            await randomDelay(this.page, 400, 600);
            logger.success(`Filter: "${text}"`);
            return true;
          }
        }
      } catch {}
    }
    logger.warn(`Filter not found: "${labelText}"`);
    return false;
  }

  async applyFilters(workModes = [], employmentTypes = []) {
    for (const mode of workModes) await this._applyFilter(mode);
    for (const type of employmentTypes) await this._applyFilter(type);
  }

  /**
   * Get all job cards on current page
   */
  async getJobCards() {
    await slowScroll(this.page, 4);
    await randomDelay(this.page, 600, 1000);

    const selectors = ['.srp-jobtuple-wrapper', '.jobTuple', '[class*="srp-jobtuple"]', '[class*="jobTuple"]'];
    for (const sel of selectors) {
      const cards = this.page.locator(sel);
      const count = await cards.count();
      if (count > 0) return cards;
    }
    return this.page.locator('article');
  }

  /**
   * Extract job info from a single card
   */
  async extractJobInfo(card) {
    try {
      const title = await card.locator('.title a, a.title, [class*="job-title"] a').first().textContent().catch(() => 'N/A');
      const company = await card.locator('.comp-name, [class*="comp-name"]').first().textContent().catch(() => 'N/A');
      const location = await card.locator('.locWdth, [class*="location"]').first().textContent().catch(() => 'N/A');
      const experience = await card.locator('.expwdth, [class*="experience"]').first().textContent().catch(() => 'N/A');

      const rawHref = await card.locator('a').first().getAttribute('href').catch(() => null);
      let link = null;
      if (rawHref) link = rawHref.startsWith('http') ? rawHref : `https://www.naukri.com${rawHref}`;

      const jobIdMatch = link ? link.match(/(\d{12})/) : null;
      const jobId = jobIdMatch ? jobIdMatch[1] : `job_${Date.now()}_${Math.random()}`;

      return {
        jobId,
        title: title?.trim() || 'N/A',
        company: company?.trim() || 'N/A',
        location: location?.trim() || 'N/A',
        experience: experience?.trim() || 'N/A',
        link,
      };
    } catch {
      return null;
    }
  }

  /**
   * Extract all job infos from current page
   */
  async extractAllJobInfos() {
    const cards = await this.getJobCards();
    const count = await cards.count();
    const jobs = [];
    for (let i = 0; i < count; i++) {
      const info = await this.extractJobInfo(cards.nth(i));
      if (info) jobs.push(info);
    }
    logger.info(`Extracted ${jobs.length} jobs from this page`);
    return jobs;
  }

  /**
   * Go to next page — returns true if successful
   */
  async goToNextPage() {
    const nextSelectors = [
      'a[aria-label="Next"]', 'a[aria-label="next"]',
      'a[title="Next"]', 'a[class*="fwd"]', 'span[class*="fwd"]',
      'a[class*="next"]',
    ];
    for (const sel of nextSelectors) {
      try {
        const btn = this.page.locator(sel).first();
        if (await btn.isVisible({ timeout: 1500 }).catch(() => false)) {
          await btn.click();
          await this.page.waitForLoadState('domcontentloaded');
          await randomDelay(this.page, 2000, 3000);
          return true;
        }
      } catch {}
    }
    return false;
  }

  /**
   * Get total result count from page (e.g. "4567 jobs found")
   */
  async getTotalResultCount() {
    try {
      const countEl = this.page.locator('[class*="result-count"], [class*="jobs-count"], h1, .styles_count-string__DlPaZ').first();
      const text = await countEl.textContent({ timeout: 2000 }).catch(() => '');
      const match = text.match(/[\d,]+/);
      return match ? parseInt(match[0].replace(/,/g, '')) : 0;
    } catch { return 0; }
  }
}

module.exports = SearchPage;
