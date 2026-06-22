const config = require('../data/config.json');

/**
 * Calculate a relevance score (0–100) for a job
 * Higher score = more relevant to QA Automation Engineer profile
 */
function scoreJob(job) {
  const { scoring } = config;
  let score = 0;
  const title = (job.title || '').toLowerCase();
  const company = (job.company || '').toLowerCase();
  const experience = (job.experience || '');
  const location = (job.location || '').toLowerCase();

  // ── Title keyword scoring (max ~50 pts) ──
  for (const [keyword, pts] of Object.entries(scoring.titleKeywords)) {
    if (title.includes(keyword.toLowerCase())) {
      score += pts;
    }
  }

  // ── Company bonus (20 pts) ──
  const isTopCompany = scoring.topCompanies.some(c => company.includes(c.toLowerCase()));
  if (isTopCompany) score += scoring.companyBonus;

  // ── Experience match (15 pts) ──
  // Check if the experience range overlaps with 2-3 years
  const expMatch = experience.match(/(\d+)\s*[-–to]\s*(\d+)/);
  if (expMatch) {
    const minExp = parseInt(expMatch[1]);
    const maxExp = parseInt(expMatch[2]);
    if (minExp <= 3 && maxExp >= 2) score += scoring.experienceBonus;
  }

  // ── Location match (15 pts) ──
  if (location.includes('pune') || location.includes('wfh') ||
      location.includes('remote') || location.includes('hybrid')) {
    score += scoring.locationBonus;
  }

  // Cap at 100
  score = Math.min(score, 100);

  return score;
}

/**
 * Get a human-readable label for the score
 */
function getScoreLabel(score) {
  if (score >= 70) return '🔥 HIGH';
  if (score >= 40) return '✅ MEDIUM';
  return '⬇️  LOW';
}

module.exports = { scoreJob, getScoreLabel };
