async function randomDelay(page, min = 800, max = 2000) {
  if (!page || page.isClosed()) return;
  const delay = Math.floor(Math.random() * (max - min + 1)) + min;
  await page.waitForTimeout(delay);
}

async function dismissPopups(page) {
  if (!page || page.isClosed()) return;
  const selectors = ['.crossIcon', '[class*="close-btn"]', '[class*="modal-close"]', 'button[class*="close"]'];
  for (const sel of selectors) {
    try {
      const el = page.locator(sel).first();
      if (await el.isVisible({ timeout: 500 }).catch(() => false)) {
        await el.click();
        await page.waitForTimeout(300);
      }
    } catch {}
  }
}

/**
 * Close Naukri promos / success toasts / lightboxes (.ltLayer) that block clicks after Save.
 */
async function dismissNaukriOverlays(page) {
  if (!page || page.isClosed()) return;
  await dismissPopups(page);

  const closeSelectors = [
    'button:has-text("Skip")',
    'button:has-text("SKIP")',
    'button:has-text("Later")',
    'button:has-text("Not now")',
    'button:has-text("Got it")',
    'button:has-text("OK")',
    'button:has-text("Ok")',
    'button:has-text("Close")',
    'button:has-text("Done")',
    'button:has-text("Continue")',
    '[class*="ltLayer"] [class*="close" i]',
    '[class*="ltLayer"] .crossIcon',
    '[aria-label="Close"]',
    '[aria-label="Dismiss"]',
    '.crossIcon',
    'img[alt*="close" i]',
    '[class*="success"] button',
    '[class*="toast"] button',
  ];

  for (let round = 0; round < 4; round++) {
    const layer = page.locator('.ltLayer.open, div.ltLayer.open, [class*="ltLayer"][class*="open"]').first();
    const hasLayer = await layer.isVisible({ timeout: 400 }).catch(() => false);

    for (const sel of closeSelectors) {
      try {
        const btn = page.locator(sel).first();
        if (await btn.isVisible({ timeout: 350 }).catch(() => false)) {
          const txt = ((await btn.textContent()) || '').trim();
          if (txt.length > 40) continue;
          await btn.click({ timeout: 2000 }).catch(() => {});
          await page.waitForTimeout(350);
        }
      } catch {}
    }

    for (let k = 0; k < 3; k++) {
      await page.keyboard.press('Escape').catch(() => {});
      await page.waitForTimeout(250);
    }

    const stillOpen = await layer.isVisible({ timeout: 300 }).catch(() => false);
    if (!stillOpen && !hasLayer) break;
  }
}

function normalizeUrl(href, base = 'https://www.naukri.com') {
  if (!href) return '';
  try {
    return new URL(href, base).href;
  } catch {
    return String(href);
  }
}

/** Naukri promos / alerts — not real job or company apply URLs */
function isJunkNaukriPromoUrl(url) {
  const u = (url || '').toLowerCase();
  const junk = [
    'job-alerts-on-mobile-mail',
    'job-alerts',
    'jobmail',
    'fftid=',
    'resume.naukri.com',
    '/mnjuser/',
    '/faq',
    '/blog',
    'mobile-mail',
    'subscribe',
    'notification',
    'referral',
    'naukri.com/alerts',
  ];
  return junk.some((p) => u.includes(p));
}

/** True company / ATS apply URL (not Naukri-owned) */
function isCompanyExternalUrl(url) {
  if (!url || isJunkNaukriPromoUrl(url)) return false;
  try {
    const full = normalizeUrl(url);
    const host = new URL(full).hostname.toLowerCase();
    if (
      host.includes('naukri.com')
      || host.includes('infoedgeindia.com')
      || host.includes('infoedge.')
    ) {
      return false;
    }
    return host.includes('.');
  } catch {
    return false;
  }
}

function isNaukriJobListingUrl(url) {
  const u = (url || '').toLowerCase();
  return u.includes('naukri.com/job-listings') || (u.includes('naukri.com') && /\d{10,}/.test(u));
}

async function slowScroll(page, times = 4) {
  if (!page || page.isClosed()) return;
  for (let i = 0; i < times; i++) {
    try {
      if (page.isClosed()) break;
      await page.evaluate(() => window.scrollBy(0, 500));
      await page.waitForTimeout(400);
    } catch { break; }
  }
}

module.exports = {
  randomDelay,
  dismissPopups,
  dismissNaukriOverlays,
  slowScroll,
  normalizeUrl,
  isJunkNaukriPromoUrl,
  isCompanyExternalUrl,
  isNaukriJobListingUrl,
};
