# 🤖 Naukri Smart Auto-Applier v2.0

**200 jobs | Smart Scoring | Google Sheets | Multi-keyword | Screenshots**

---

## ⚡ Quick Start

```bash
npm install
npx playwright install chromium

# Edit data/config.json → add your email + password

npm run apply:smart
```

---

## ⚙️ config.json — All Settings

```json
{
  "user": {
    "email": "your@email.com",
    "password": "your_password"   ← CHANGE THIS
  },
  "search": {
    "keywords": [ "QA Automation Engineer Pune", "SDET Pune", ... ],
    "maxPagesPerKeyword": 3,      ← pages per keyword (3 × 8 keywords = ~480 jobs discovered)
    "maxTotalJobs": 200,          ← max applications in one run
    "minScore": 40                ← min relevance score to apply (0-100)
  },
  "googleSheet": {
    "enabled": true,
    "url": "YOUR_GOOGLE_SCRIPT_URL"
  }
}
```

---

## 📊 Scoring System (0–100)

| Factor | Points |
|--------|--------|
| Title has "Playwright" | +30 |
| Title has "SDET" | +25 |
| Title has "QA" | +20 |
| Title has "Automation" | +20 |
| Title has "Test/Testing" | +10–15 |
| Top company (TCS, Infosys etc.) | +20 |
| Experience matches 2-3 yrs | +15 |
| Location = Pune / WFH | +15 |

Set `minScore: 40` to apply to moderately relevant jobs.
Set `minScore: 70` for only highly relevant jobs.

---

## 🔄 How It Works

```
Phase 1: DISCOVER
  → Loop 8 keywords × 3 pages each = up to 480 job cards
  → Deduplicate by jobId
  → Result: ~200-300 unique jobs

Phase 2: SCORE
  → Score every job 0-100
  → Sort by score (highest first)
  → Filter: only score ≥ minScore

Phase 3: APPLY
  → Navigate to each job URL (same tab — session stays)
  → Check: already applied? external? session valid?
  → Click Apply → handle chatbot → screenshot
  → Log to Google Sheet
  → Return to search → next job
```

---

## 📊 Google Sheets Setup

Your Google Sheet URL is already in config. Every applied job gets auto-logged:

| Company | Role | Date Applied | Status | Score | Job URL |
|---------|------|-------------|--------|-------|---------|

---

## 📁 Output Files

| File | Contents |
|------|----------|
| `data/applied_jobs.json` | All applied jobs (duplicate prevention) |
| `screenshots/job_001_TCS.png` | Screenshot per applied job |
| `logs/run_2026-05-12.log` | Full run log |

---

## 🚀 Commands

```bash
npm run apply:smart      # Main run (headed — you can watch)
npm run apply:headless   # Headless (background)
npm run report           # Open HTML report
npm run debug:login      # Debug login form selectors
```

---

## ⚠️ Tips

- **First run**: May take 25–35 minutes for 200 jobs
- **Watch Mode**: Run headed so you can monitor + intervene on CAPTCHAs  
- **Chatbot jobs**: Auto-answered (experience=2, notice=30 days, CTC=6L)
- **External jobs**: Automatically skipped (Apply on Company Site)
- **7-day dedup**: Won't re-apply to same job within 7 days
