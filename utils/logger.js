const fs = require('fs');
const path = require('path');

const LOG_DIR = path.join(__dirname, '..', 'logs');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });
const LOG_FILE = path.join(LOG_DIR, `run_${new Date().toISOString().split('T')[0]}.log`);

const C = {
  reset: '\x1b[0m', green: '\x1b[32m', yellow: '\x1b[33m',
  red: '\x1b[31m', cyan: '\x1b[36m', gray: '\x1b[90m',
  blue: '\x1b[34m', magenta: '\x1b[35m', bold: '\x1b[1m',
};

function write(level, msg) {
  fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] [${level}] ${msg}\n`);
}

const logger = {
  info:    (m) => { console.log(`${C.cyan}[INFO]${C.reset} ${m}`);       write('INFO', m); },
  success: (m) => { console.log(`${C.green}[SUCCESS]${C.reset} ${m}`);   write('SUCCESS', m); },
  warn:    (m) => { console.log(`${C.yellow}[WARN]${C.reset} ${m}`);     write('WARN', m); },
  error:   (m) => { console.log(`${C.red}[ERROR]${C.reset} ${m}`);       write('ERROR', m); },
  skip:    (m) => { console.log(`${C.gray}[SKIP]${C.reset} ${m}`);       write('SKIP', m); },
  score:   (m) => { console.log(`${C.magenta}[SCORE]${C.reset} ${m}`);   write('SCORE', m); },
  sheet:   (m) => { console.log(`${C.blue}[SHEET]${C.reset} ${m}`);      write('SHEET', m); },
  banner:  (m) => { console.log(`\n${C.bold}${C.green}${m}${C.reset}\n`); write('BANNER', m); },
};

module.exports = logger;
