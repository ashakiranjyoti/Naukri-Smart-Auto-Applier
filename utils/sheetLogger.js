const logger = require('./logger');
const config = require('../data/config.json');
const { isCompanyExternalUrl, isJunkNaukriPromoUrl } = require('./helpers');

/**
 * Log a job to Google Sheets via GET request.
 * Column order must match GOOGLE_APPS_SCRIPT.js (Apps Script web app).
 *
 * applyType: easy_apply | chatbot | external | already_applied (row color via ApplyType param)
 * applyMethod: easy_apply | chatbot_ai | chatbot | external (stored in Notes as method:…)
 */
async function logToSheet(page, jobData, applyType = 'easy_apply', sheetOpts = {}) {
  if (!config.googleSheet?.enabled || !config.googleSheet?.url) return false;

  const sheetUrl = config.googleSheet.url;
  const now = new Date();
  const dateApplied = now.toISOString().split('T')[0];
  const timeApplied = now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

  const applyMethod = sheetOpts.applyMethod || jobData.applyMethod || jobData.method || applyType;

  const statusMap = {
    easy_apply: 'Applied ✅',
    chatbot: 'Manual Needed 🤖',
    external: 'Manual Needed 🌐',
    already_applied: 'Already Applied ⏭️',
  };

  let status = statusMap[applyType] || 'Applied ✅';
  if (applyMethod === 'chatbot_ai') {
    status = 'Applied ✅ (AI Chatbot)';
  }

  // Row color: AI chatbot success counts as easy_apply (green)
  const applyTypeForColor = applyMethod === 'chatbot_ai' ? 'easy_apply' : applyType;

  const naukriListing = jobData.link || jobData.jobUrl || '';
  let jobURL = naukriListing;

  if (applyType === 'external') {
    // Job URL = Naukri posting (reliable — open job → "Apply on company site")
    jobURL = naukriListing;
    if (isJunkNaukriPromoUrl(jobURL)) {
      jobURL = jobData.link || '';
    }
  }

  const noteParts = [`method:${applyMethod}`, `type:${applyType}`];
  if (jobData.reason) noteParts.push(`reason:${String(jobData.reason).slice(0, 120)}`);
  if (applyType === 'external') {
    if (jobData.externalLink && isCompanyExternalUrl(jobData.externalLink)) {
      noteParts.push(`company:${jobData.externalLink}`);
    } else {
      noteParts.push('company:Use Apply on Company Site on Naukri page');
    }
  }
  if (jobData.salary) noteParts.push(`salary:${jobData.salary}`);
  if (jobData.skills) noteParts.push(`skills:${String(jobData.skills).slice(0, 200)}`);
  if (jobData.matchedKeywords) noteParts.push(`match:${String(jobData.matchedKeywords).slice(0, 120)}`);
  if (jobData.postedDate) noteParts.push(`posted:${jobData.postedDate}`);
  const notes = noteParts.join(' | ');

  const params = new URLSearchParams({
    Company: jobData.company || '',
    Role: jobData.title || '',
    DateApplied: dateApplied,
    ApplyType: applyTypeForColor,
    Status: status,
    Score: String(jobData.score || 0),
    Experience: jobData.experience || '',
    Location: jobData.location || '',
    JobURL: jobURL,
    Notes: notes,
    AppliedAt: timeApplied,
  });

  try {
    const response = await page.request.get(`${sheetUrl}?${params.toString()}`, {
      timeout: 15000,
      maxRedirects: 10,
    });

    if (response.ok()) {
      const body = await response.text().catch(() => '');
      if (body.length > 0) {
        logger.sheet(`📊 Sheet: [${applyMethod}] "${jobData.title}" @ ${jobData.company}`);
        return true;
      }
    }

    logger.warn(`Sheet failed (${response.status()}): "${jobData.title}"`);
    return false;
  } catch (e) {
    logger.warn(`Sheet error: ${e.message}`);
    return false;
  }
}

module.exports = { logToSheet };
