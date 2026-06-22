/**
 * ═══════════════════════════════════════════════
 *   GEMINI AI CHATBOT HANDLER
 *   Handles Naukri screening questions using AI
 * ═══════════════════════════════════════════════
 *
 * Setup:
 * 1. Get FREE API key: https://aistudio.google.com/app/apikey
 * 2. Add to data/config.json:  "geminiApiKey": "YOUR_KEY_HERE"
 * 3. npm install @google/generative-ai
 */

const { GoogleGenerativeAI } = require('@google/generative-ai');
const logger = require('./logger');
const USER_PROFILE = require('../data/userProfile');

// ── Build a rich context string from user profile ──
function buildProfileContext() {
  return `
You are helping fill a job application chatbot on Naukri.com for this candidate:

NAME: ${USER_PROFILE.name}
LOCATION: ${USER_PROFILE.location}
TOTAL EXPERIENCE: ${USER_PROFILE.totalExperience} years
QA EXPERIENCE: ${USER_PROFILE.relevantExperience} years
CURRENT COMPANY: ${USER_PROFILE.currentCompany}
DESIGNATION: ${USER_PROFILE.currentDesignation}
CURRENT CTC: ${USER_PROFILE.currentCTC} LPA
EXPECTED CTC: ${USER_PROFILE.expectedCTC} LPA
NOTICE PERIOD: ${USER_PROFILE.noticePeriod} days
SKILLS: ${USER_PROFILE.primarySkills.join(', ')}
EDUCATION: ${USER_PROFILE.education}
PREFERRED LOCATION: ${USER_PROFILE.preferredLocation}
WORK MODE PREFERENCE: ${USER_PROFILE.workMode}
OPEN TO RELOCATE: ${USER_PROFILE.openToRelocate ? 'Yes' : 'No'}
  `.trim();
}

// ── Initialize Gemini client ──
let geminiClient = null;
let geminiModel = null;

function initGemini(apiKey) {
  if (!apiKey) {
    logger.warn('Gemini API key not provided — AI chatbot handler disabled');
    return false;
  }
  try {
    geminiClient = new GoogleGenerativeAI(apiKey);
    geminiModel = geminiClient.getGenerativeModel({ model: 'gemini-1.5-flash' });
    logger.info('Gemini AI initialized ✅');
    return true;
  } catch (e) {
    logger.error('Gemini init failed: ' + e.message);
    return false;
  }
}

/**
 * Ask Gemini a screening question and get a concise answer
 * @param {string} questionText - The question from the chatbot
 * @param {string[]} options - Available options (for radio/dropdown), empty for text input
 * @returns {Promise<string>} - The answer to fill/select
 */
async function getAIResponse(questionText, options = []) {
  // Fallback answers when AI is not available
  const fallbackAnswers = getFallbackAnswer(questionText);
  if (!geminiModel) return fallbackAnswers;

  try {
    const profileContext = buildProfileContext();

    let prompt;
    if (options.length > 0) {
      // For radio buttons / dropdowns — pick the best option
      prompt = `
${profileContext}

QUESTION: "${questionText}"
AVAILABLE OPTIONS: ${options.map((o, i) => `${i + 1}. "${o}"`).join('\n')}

Instructions:
- Pick the BEST matching option for this candidate
- Reply with ONLY the exact option text, nothing else
- Do not add quotes, explanation, or extra words
      `.trim();
    } else {
      // For text inputs — generate a short answer
      prompt = `
${profileContext}

QUESTION: "${questionText}"

Instructions:
- Answer this job application question for the candidate above
- Be CONCISE: 1-2 sentences max, or just a number/short phrase
- For salary questions: give number in LPA (e.g. "8" or "8 LPA")
- For experience: give years as number (e.g. "2")
- For notice period: give days (e.g. "30")
- For yes/no questions: reply "Yes" or "No"
- Do NOT include any explanation or extra text
      `.trim();
    }

    const result = await geminiModel.generateContent(prompt);
    const answer = result.response.text().trim();

    // Sanity check — if answer is too long, use fallback
    if (answer.length > 200) {
      logger.warn(`AI answer too long (${answer.length} chars) — using fallback`);
      return fallbackAnswers;
    }

    logger.info(`🤖 AI Answer: "${answer}" (for: "${questionText.substring(0, 50)}")`);
    return answer;

  } catch (e) {
    logger.warn(`Gemini API error: ${e.message} — using fallback`);
    return fallbackAnswers;
  }
}

/**
 * Rule-based fallback answers (no API needed)
 * Handles the most common Naukri chatbot questions
 */
function getFallbackAnswer(questionText) {
  const q = questionText.toLowerCase().trim();

  // Experience
  if (q.includes('year') && (q.includes('experience') || q.includes('exp'))) return USER_PROFILE.totalExperience;
  if (q.includes('how many year')) return USER_PROFILE.totalExperience;
  if (q.includes('relevant exp')) return USER_PROFILE.relevantExperience;

  // CTC / Salary
  if (q.includes('current ctc') || q.includes('current salary') || q.includes('present ctc')) return USER_PROFILE.currentCTC;
  if (q.includes('expected ctc') || q.includes('expected salary') || (q.includes('expect') && q.includes('ctc'))) return USER_PROFILE.expectedCTC;
  if (q.includes('hike') || q.includes('increment')) return '30';  // 30% hike expectation
  if (q.includes('ctc') || q.includes('salary') || q.includes('package')) return USER_PROFILE.expectedCTC;

  // Notice period
  if (q.includes('notice period') || q.includes('notice')) return USER_PROFILE.noticePeriod;
  if (q.includes('join') && q.includes('day')) return USER_PROFILE.noticePeriod;
  if (q.includes('how soon') || q.includes('when can you join') || q.includes('availability')) return `${USER_PROFILE.noticePeriod} days`;

  // Location
  if (q.includes('current location') || q.includes('present location')) return USER_PROFILE.location;
  if (q.includes('preferred location') || q.includes('preferred city')) return USER_PROFILE.preferredLocation;
  if (q.includes('willing to relocate') || q.includes('open to relocate')) return USER_PROFILE.openToRelocate ? 'Yes' : 'No';

  // Work mode
  if (q.includes('work from home') || q.includes('remote') || q.includes('wfh')) return 'Yes';
  if (q.includes('hybrid')) return 'Yes';

  // Yes/No common questions
  if (q.includes('immediate joiner') || q.includes('can you join immediately')) return USER_PROFILE.immediateJoiner ? 'Yes' : 'No';
  if (q.includes('are you') || q.startsWith('do you') || q.startsWith('have you') || q.startsWith('can you')) return 'Yes';

  // Skills
  if (q.includes('playwright')) return 'Yes';
  if (q.includes('selenium')) return 'Yes';
  if (q.includes('java')) return 'Yes';
  if (q.includes('typescript') || q.includes('type script')) return 'Yes';
  if (q.includes('manual test')) return 'Yes';
  if (q.includes('api test') || q.includes('rest assured')) return 'Yes';
  if (q.includes('cucumber') || q.includes('bdd')) return 'Yes';

  // Education
  if (q.includes('education') || q.includes('qualification') || q.includes('degree')) return USER_PROFILE.degree;
  if (q.includes('10th') || q.includes('ssc')) return '85';
  if (q.includes('12th') || q.includes('hsc')) return '80';

  // Gender (for diversity hiring roles)
  if (q.includes('gender')) return 'Female';

  // Default — safe positive answer
  return 'Yes';
}

/**
 * Run Naukri chatbot apply flow (Gemini + rule fallbacks).
 * @param {import('@playwright/test').Page} page
 * @param {object} job - job card info (title, company, score, …)
 * @param {object} userProfile - from data/userProfile.js
 * @returns {Promise<{ success: boolean, reason?: string }>}
 */
async function handleChatbotWithAI(page, job, userProfile) {
  try {
    const JobPage = require('../pages/JobPage');
    const jobPage = new JobPage(page);
    const result = await jobPage.executeChatbotAI(job, userProfile);
    if (result && typeof result.success === 'boolean') {
      return result;
    }
    return { success: !!result, reason: result ? '' : 'Chatbot handler returned no result' };
  } catch (err) {
    return { success: false, reason: err.message };
  }
}

function isGeminiReady() {
  return !!geminiModel;
}

module.exports = {
  initGemini,
  getAIResponse,
  getFallbackAnswer,
  handleChatbotWithAI,
  isGeminiReady,
};
