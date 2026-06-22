const { test } = require('@playwright/test');
const LoginPage = require('../pages/LoginPage');
const SearchPage = require('../pages/SearchPage');
const JobPage = require('../pages/JobPage');
const { scoreJob, getScoreLabel } = require('../utils/jobScorer');
const jobTracker = require('../utils/jobTracker');
const { logToSheet } = require('../utils/sheetLogger');
const { randomDelay } = require('../utils/helpers');
const { initGemini } = require('../utils/geminiHandler');
const logger = require('../utils/logger');
const config = require('../data/config.json');

test('Smart Auto Apply — 200 Jobs', async ({ page }) => {
  // Discovery + many jobs + randomDelay between steps easily exceeds 30m; cap at 4h.
  test.setTimeout(4 * 60 * 60 * 1000);

  const { search, options, filters } = config;

  const geminiApiKey = process.env.GEMINI_API_KEY || config.geminiApiKey || '';
  const geminiEnabled = initGemini(geminiApiKey);
  const minChatbotAI = options.minScoreForChatbotAI ?? 70;
  logger.info(`Gemini AI: ${geminiEnabled ? '✅ Enabled' : '⚠️  Fallback mode (rule-based answers)'}`);
  logger.info(`Chatbot AI: score ≥ ${minChatbotAI} → Gemini attempt | below → manual sheet only`);

  const loginPage = new LoginPage(page);
  const searchPage = new SearchPage(page);
  const jobPage = new JobPage(page);

  const stats = {
    applied: 0,         // Easy apply + chatbot AI success
    chatbotAi: 0,       // Subset: applied via Gemini chatbot
    alreadyApplied: 0,  // Already applied on Naukri
    chatbot: 0,         // Chatbot jobs — manual sheet only
    external: 0,        // External jobs — logged to sheet
    failed: 0,
    lowScore: 0,
    duplicate: 0,
    byCompany: {},
    startTime: Date.now(),
  };
  const appliedJobs = [];
  const manualJobs = []; // chatbot + external — needs manual action

  logger.banner('═══════════════════════════════════════════════');
  logger.banner('   NAUKRI SMART AUTO-APPLIER v3.0 STARTING    ');
  logger.banner('═══════════════════════════════════════════════');
  logger.info(`Target Jobs:    ${search.maxTotalJobs}`);
  logger.info(`Keywords:       ${search.keywords.length} keywords`);
  logger.info(`Pages/Keyword:  ${search.maxPagesPerKeyword}`);
  logger.info(`Min Score:      ${search.minScore}/100`);
  logger.info(`Location:       ${search.location}`);
  logger.info(`Freshness:      Last ${search.freshness} days`);
  logger.info(`Google Sheet:   ${config.googleSheet?.enabled ? '✅ Enabled' : '❌ Disabled'}`);
  logger.banner(`Strategy: Easy Apply + Chatbot AI (score≥${minChatbotAI}) = AUTO | rest Chatbot/External = Sheet`);
  logger.banner('═══════════════════════════════════════════════');

  // ── STEP 1: Login ──
  await loginPage.navigate();
  await loginPage.login(config.user.email, config.user.password);
  await randomDelay(page, 2000, 3000);
  logger.success('Logged in!');

  // ══════════════════════════════════════════════
  // PHASE 1: DISCOVER ALL JOBS
  // ══════════════════════════════════════════════
  logger.banner('─── PHASE 1: DISCOVERING JOBS ───');
  const allDiscoveredJobs = new Map();

  for (let ki = 0; ki < search.keywords.length; ki++) {
    if (allDiscoveredJobs.size >= search.maxTotalJobs * 2) break;

    const keyword = search.keywords[ki];
    logger.info(`\n[Keyword ${ki + 1}/${search.keywords.length}] "${keyword}"`);

    const searchUrl = searchPage.buildSearchUrl(keyword, search);
    await searchPage.navigateTo(searchUrl);

    if (filters?.workMode?.length) await searchPage.applyFilters(filters.workMode, []);
    if (filters?.employmentType?.length) await searchPage.applyFilters([], filters.employmentType);
    await randomDelay(page, 1000, 1500);

    const totalResults = await searchPage.getTotalResultCount();
    logger.info(`  Results: ~${totalResults}`);

    for (let pageNum = 1; pageNum <= search.maxPagesPerKeyword; pageNum++) {
      logger.info(`  Page ${pageNum}/${search.maxPagesPerKeyword}`);
      const jobsOnPage = await searchPage.extractAllJobInfos();

      let newFound = 0;
      for (const job of jobsOnPage) {
        if (!allDiscoveredJobs.has(job.jobId)) {
          allDiscoveredJobs.set(job.jobId, job);
          newFound++;
        }
      }
      logger.info(`  +${newFound} new jobs (total unique: ${allDiscoveredJobs.size})`);

      if (pageNum < search.maxPagesPerKeyword) {
        const hasNext = await searchPage.goToNextPage();
        if (!hasNext) { logger.info('  No more pages'); break; }
        await randomDelay(page, ...options.delayBetweenPages);
      }
    }
  }

  logger.banner(`─── DISCOVERED ${allDiscoveredJobs.size} UNIQUE JOBS ───`);

  // ══════════════════════════════════════════════
  // PHASE 2: SCORE & SORT
  // ══════════════════════════════════════════════
  logger.banner('─── PHASE 2: SCORING JOBS ───');
  const scoredJobs = [];
  for (const job of allDiscoveredJobs.values()) {
    const score = scoreJob(job);
    scoredJobs.push({ ...job, score });
    logger.score(`${getScoreLabel(score)} (${score}) — "${job.title}" @ ${job.company}`);
  }

  scoredJobs.sort((a, b) => b.score - a.score);
  const highScoreJobs = scoredJobs.filter(j => j.score >= search.minScore);
  stats.lowScore = scoredJobs.filter(j => j.score < search.minScore).length;

  logger.banner(`─── ${highScoreJobs.length} QUALIFYING JOBS (score ≥ ${search.minScore}) | ${stats.lowScore} low-score skipped ───`);

  // ══════════════════════════════════════════════
  // PHASE 3: APPLY
  // ══════════════════════════════════════════════
  logger.banner('─── PHASE 3: APPLYING TO JOBS ───');
  logger.info('🟢 Easy Apply = auto applied | 🟡 Chatbot/External = logged to sheet');

  for (const jobInfo of highScoreJobs) {
    if (stats.applied >= search.maxTotalJobs) {
      logger.info(`Max easy-apply reached: ${search.maxTotalJobs}`);
      break;
    }

    const num = stats.applied + stats.alreadyApplied + stats.external + stats.chatbot + stats.failed + stats.duplicate + 1;
    logger.info(`\n[${num}] Score:${jobInfo.score} | "${jobInfo.title}" @ ${jobInfo.company} | ${jobInfo.experience}`);

    // Skip duplicates (applied in last 7 days)
    if (jobTracker.isAlreadyApplied(jobInfo.jobId)) {
      logger.skip('In tracker (last 7 days) — skipping');
      stats.duplicate++;
      continue;
    }

    jobPage.setSearchUrl(page.url());

    // Apply with retry (only for non-chatbot/external)
    let result = null;
    for (let attempt = 1; attempt <= (options.retryFailedJobs || 2); attempt++) {
      result = await jobPage.applyToJob(jobInfo);

      if (result.status === 'session_lost') {
        logger.warn('Session lost — re-logging in...');
        await loginPage.login(config.user.email, config.user.password);
        await randomDelay(page, 2000, 3000);
        jobPage.setSearchUrl(page.url());
        continue;
      }
      // Don't retry chatbot/external — they'll always be the same
      if (result.status !== 'failed') break;
      if (attempt < (options.retryFailedJobs || 2)) {
        logger.warn(`Attempt ${attempt} failed — retrying...`);
        await randomDelay(page, 2000, 3000);
      }
    }

    const enrichedJobData = {
      ...jobInfo,
      ...result, // includes skills, postedDate, salary, matchedKeywords, jobUrl, externalLink
    };

    switch (result.status) {

      // ── EASY APPLY / CHATBOT AI SUCCESS: Auto-applied ──
      case 'applied': {
        stats.applied++;
        const viaAI = result.applyMethod === 'chatbot_ai' || result.method === 'chatbot_ai';
        if (viaAI) stats.chatbotAi++;
        stats.byCompany[jobInfo.company] = (stats.byCompany[jobInfo.company] || 0) + 1;

        jobTracker.markAsApplied({
          jobId: jobInfo.jobId, title: jobInfo.title, company: jobInfo.company,
          location: jobInfo.location, experience: jobInfo.experience,
          link: jobInfo.link, score: jobInfo.score,
          applyType: viaAI ? 'chatbot_ai' : result.applyType,
        });

        if (options.takeScreenshots) await jobPage.takeScreenshot(jobInfo, stats.applied);

        if (config.googleSheet?.enabled) {
          await logToSheet(page, enrichedJobData, 'easy_apply', {
            applyMethod: viaAI ? 'chatbot_ai' : 'easy_apply',
          });
        }

        appliedJobs.push(enrichedJobData);
        const label = viaAI ? 'Chatbot AI Applied' : 'Easy Applied';
        logger.success(`✅ [${stats.applied}/${search.maxTotalJobs}] ${label} | Score:${jobInfo.score} | "${jobInfo.title}" @ ${jobInfo.company}`);
        break;
      }

      // ── CHATBOT: Log to sheet, needs manual apply ──
      case 'chatbot':
        stats.chatbot++;

        if (config.googleSheet?.enabled) {
          await logToSheet(page, enrichedJobData, 'chatbot', {
            applyMethod: 'chatbot',
          });
        }

        manualJobs.push({ ...enrichedJobData, reason: result.reason || 'chatbot' });
        logger.info(`🤖 [chatbot] Sheet logged | ${result.reason || 'manual'} | "${jobInfo.title}" @ ${jobInfo.company}`);
        break;

      // ── EXTERNAL: Log to sheet, needs manual apply ──
      case 'external':
        stats.external++;

        if (config.googleSheet?.enabled) {
          await logToSheet(page, enrichedJobData, 'external', {
            applyMethod: 'external',
          });
        }

        manualJobs.push({ ...enrichedJobData, reason: 'external' });
        logger.info(`🌐 [external] Sheet logged | "${jobInfo.title}" @ ${jobInfo.company}`);
        break;

      // ── ALREADY APPLIED ──
      case 'already_applied':
        stats.alreadyApplied++;
        if (!jobTracker.isAlreadyApplied(jobInfo.jobId)) {
          jobTracker.markAsApplied({ ...jobInfo, note: 'already_on_naukri' });
        }
        break;

      case 'failed':
        stats.failed++;
        break;
    }

    await randomDelay(page, ...options.delayBetweenJobs);
  }

  // ══════════════════════════════════════════════
  // FINAL DASHBOARD
  // ══════════════════════════════════════════════
  const elapsed = Math.round((Date.now() - stats.startTime) / 1000);
  const mins = Math.floor(elapsed / 60);
  const secs = elapsed % 60;
  const speed = stats.applied > 0 ? (stats.applied / (elapsed / 60)).toFixed(1) : 0;

  const topCompanies = Object.entries(stats.byCompany)
    .sort((a, b) => b[1] - a[1]).slice(0, 7)
    .map(([c, n]) => `${c}(${n})`).join(', ');

  logger.banner('═══════════════════════════════════════════════');
  logger.banner('          📊 FINAL DASHBOARD REPORT           ');
  logger.banner('═══════════════════════════════════════════════');
  logger.success(`⚡ Applied (auto total):    ${stats.applied}`);
  if (stats.chatbotAi > 0) logger.success(`🤖 Via Chatbot AI:          ${stats.chatbotAi}`);
  logger.info(`🤖 Chatbot (manual needed): ${stats.chatbot}`);
  logger.info(`🌐 External (manual needed):${stats.external}`);
  logger.info(`⏭️  Already Applied:         ${stats.alreadyApplied}`);
  logger.info(`⬇️  Low Score (skipped):     ${stats.lowScore}`);
  logger.info(`🔁 Duplicate (skipped):     ${stats.duplicate}`);
  logger.info(`❌ Failed:                  ${stats.failed}`);
  logger.info(`─────────────────────────────────────────────────`);
  logger.info(`📦 Total Discovered:        ${allDiscoveredJobs.size}`);
  logger.info(`⭐ Qualified (≥${search.minScore}):         ${highScoreJobs.length}`);
  logger.info(`⏱️  Time:                    ${mins}m ${secs}s`);
  logger.info(`⚡ Speed:                   ${speed} easy-applies/min`);
  if (topCompanies) logger.info(`🏢 Top Companies:           ${topCompanies}`);
  logger.info(`📊 Google Sheet:            ${config.googleSheet?.enabled ? 'Updated!' : 'Disabled'}`);
  logger.banner('═══════════════════════════════════════════════');

  if (manualJobs.length > 0) {
    logger.banner(`📋 ${manualJobs.length} JOBS NEED YOUR MANUAL ATTENTION (check Google Sheet)`);
    for (const job of manualJobs.slice(0, 10)) {
      const link = job.jobUrl || job.link || job.externalLink;
      logger.info(`  [${job.reason.toUpperCase()}] Score:${job.score} | "${job.title}" @ ${job.company}`);
      logger.info(`  → ${link}`);
    }
    if (manualJobs.length > 10) logger.info(`  ... and ${manualJobs.length - 10} more (see Google Sheet)`);
  }

  logger.banner('═══════════════════════════════════════════════');
  jobTracker.printSummary();
});
