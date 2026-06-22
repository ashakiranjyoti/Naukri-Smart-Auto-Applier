const fs = require('fs');
const path = require('path');

const TRACKER_FILE = path.join(__dirname, '..', 'data', 'applied_jobs.json');

function load() {
  if (!fs.existsSync(TRACKER_FILE)) return { appliedJobs: [], total: 0 };
  try { return JSON.parse(fs.readFileSync(TRACKER_FILE, 'utf-8')); }
  catch { return { appliedJobs: [], total: 0 }; }
}

function save(data) {
  fs.writeFileSync(TRACKER_FILE, JSON.stringify(data, null, 2));
}

const jobTracker = {
  isAlreadyApplied(jobId) {
    const data = load();
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return data.appliedJobs.some(
      j => j.jobId === jobId && new Date(j.appliedAt).getTime() > sevenDaysAgo
    );
  },

  markAsApplied(jobInfo) {
    const data = load();
    data.appliedJobs.push({ ...jobInfo, appliedAt: new Date().toISOString() });
    data.total = data.appliedJobs.length;
    data.lastRun = new Date().toISOString();
    save(data);
  },

  getTotal() { return load().total; },

  printSummary() {
    const data = load();
    console.log('\n========== APPLICATION SUMMARY ==========');
    console.log(`Total Jobs Applied (all time): ${data.total}`);
    console.log(`Last Run: ${data.lastRun}`);
    console.log('=========================================\n');
  },
};

module.exports = jobTracker;
