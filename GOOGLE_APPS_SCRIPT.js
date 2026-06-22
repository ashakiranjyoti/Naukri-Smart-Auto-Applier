/**
 * ═══════════════════════════════════════════════════════════
 *   NAUKRI AUTO-APPLIER v3 — Google Apps Script
 *   Paste this in: Google Sheet → Extensions → Apps Script
 * ═══════════════════════════════════════════════════════════
 *
 * SETUP: Deploy as Web App (Execute as: Me, Anyone can access).
 * Paste web app URL in data/config.json → googleSheet.url
 *
 * COLUMNS (row 1 — must match Playwright sheetLogger):
 *   A Sr No  B Company  C Role  D Date Applied  E Status  F Score
 *   G Experience  H Location  I Job URL  J Notes  K Applied At
 *
 * ApplyType is passed only as a URL param for row coloring (not a column).
 *
 * Migrating from the old 17-column layout: use a new Google Sheet tab,
 * or clear the sheet and re-run once so row 1 is rewritten (delete old rows first).
 */

var COLUMNS = [
  'Sr No', 'Company', 'Role', 'Date Applied', 'Status', 'Score',
  'Experience', 'Location', 'Job URL', 'Notes', 'Applied At'
];

var COL_JOB_URL = 9;

function inferApplyType(status) {
  var s = (status || '').toString();
  if (s.indexOf('Already') >= 0 || s.indexOf('⏭') >= 0) return 'already_applied';
  if (s.indexOf('🤖') >= 0 || s.toLowerCase().indexOf('chatbot') >= 0) return 'chatbot';
  if (s.indexOf('🌐') >= 0 || s.toLowerCase().indexOf('external') >= 0) return 'external';
  return 'easy_apply';
}

function doGet(e) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getActiveSheet();

    if (sheet.getLastRow() === 0) {
      setupHeaders(sheet);
    }

    var params = e.parameter;
    var lastRow = sheet.getLastRow();
    var srNo = lastRow;

    var applyType = params.ApplyType || 'easy_apply';
    var score = parseInt(params.Score) || 0;

    sheet.appendRow([
      srNo,
      params.Company || '',
      params.Role || '',
      params.DateApplied || today(),
      params.Status || 'Applied ✅',
      score,
      params.Experience || '',
      params.Location || '',
      params.JobURL || '',
      params.Notes || '',
      params.AppliedAt || now()
    ]);

    var newRow = sheet.getLastRow();
    var rowRange = sheet.getRange(newRow, 1, 1, COLUMNS.length);
    rowRange.setBackground(getRowColor(applyType, score));

    var jobUrl = (params.JobURL || '').replace(/"/g, '');
    if (jobUrl) {
      var urlCell = sheet.getRange(newRow, COL_JOB_URL);
      urlCell.setFormula('=HYPERLINK("' + jobUrl + '","🔗 Open Job")');
    }

    if (newRow % 10 === 0) {
      sheet.autoResizeColumns(1, COLUMNS.length);
    }

    updateDashboard(ss);

    return ContentService
      .createTextOutput('OK - ' + applyType + ': ' + params.Role + ' @ ' + params.Company)
      .setMimeType(ContentService.MimeType.TEXT);

  } catch (error) {
    return ContentService
      .createTextOutput('ERROR: ' + error.toString())
      .setMimeType(ContentService.MimeType.TEXT);
  }
}

function setupHeaders(sheet) {
  sheet.appendRow(COLUMNS);
  var headerRange = sheet.getRange(1, 1, 1, COLUMNS.length);
  headerRange.setBackground('#1a73e8');
  headerRange.setFontColor('white');
  headerRange.setFontWeight('bold');
  headerRange.setHorizontalAlignment('center');
  headerRange.setFontSize(10);
  sheet.setFrozenRows(1);

  sheet.setColumnWidth(2, 160);
  sheet.setColumnWidth(3, 220);
  sheet.setColumnWidth(5, 180);
  sheet.setColumnWidth(9, 120);
  sheet.setColumnWidth(10, 260);
  sheet.setColumnWidth(11, 150);
}

function getRowColor(applyType, score) {
  if (applyType === 'easy_apply') {
    if (score >= 80) return '#c8f0c8';
    if (score >= 60) return '#e8f5e9';
    return '#f1f8e9';
  }
  if (applyType === 'chatbot') return '#fff9c4';
  if (applyType === 'external') return '#ffe0b2';
  return '#f5f5f5';
}

function updateDashboard(ss) {
  var dashName = '📊 Dashboard';
  var dash = ss.getSheetByName(dashName);
  if (!dash) {
    dash = ss.insertSheet(dashName);
    ss.setActiveSheet(ss.getSheets()[0]);
  }

  var mainSheet = ss.getSheets()[0];
  var lastRow = mainSheet.getLastRow();
  if (lastRow <= 1) return;

  var data = mainSheet.getRange(2, 1, lastRow, 6).getValues();

  var counts = { easy_apply: 0, chatbot: 0, external: 0, already_applied: 0, total: 0 };
  var scores = [];

  for (var i = 0; i < data.length; i++) {
    var row = data[i];
    var status = row[4] || '';
    var sc = parseInt(row[5]) || 0;
    var applyType = inferApplyType(status);

    counts.total++;
    if (counts[applyType] !== undefined) counts[applyType]++;
    if (sc > 0) scores.push(sc);
  }

  var avgScore = scores.length > 0 ? Math.round(scores.reduce(function (a, b) { return a + b; }, 0) / scores.length) : 0;
  var manualNeeded = counts.chatbot + counts.external;

  dash.clearContents();
  dash.clearFormats();

  var dashData = [
    ['📊 NAUKRI AUTO-APPLIER DASHBOARD', ''],
    ['Last Updated', now()],
    ['', ''],
    ['METRIC', 'COUNT'],
    ['✅ Easy Applied (auto-done)', counts.easy_apply],
    ['🤖 Chatbot (manual needed)', counts.chatbot],
    ['🌐 External (manual needed)', counts.external],
    ['⏭️  Already Applied', counts.already_applied],
    ['📦 Total Logged', counts.total],
    ['', ''],
    ['⚠️  NEED YOUR ATTENTION', manualNeeded],
    ['⭐ Avg Match Score', avgScore + '/100']
  ];

  dash.getRange(1, 1, dashData.length, 2).setValues(dashData);

  dash.getRange(1, 1, 1, 2).setBackground('#1a73e8').setFontColor('white').setFontWeight('bold').setFontSize(14);
  dash.getRange(4, 1, 1, 2).setBackground('#e8eaf6').setFontWeight('bold');
  dash.getRange(5, 1, 1, 2).setBackground('#c8f0c8');
  dash.getRange(6, 1, 1, 2).setBackground('#fff9c4');
  dash.getRange(7, 1, 1, 2).setBackground('#ffe0b2');
  dash.getRange(11, 1, 1, 2).setBackground('#ffccbc').setFontWeight('bold').setFontSize(12);

  dash.setColumnWidth(1, 250);
  dash.setColumnWidth(2, 130);
}

function today() {
  return Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
}

function now() {
  return Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd/MM/yyyy HH:mm:ss');
}

function testSetup() {
  var testEvent = {
    parameter: {
      Company: 'Test Company Pvt Ltd',
      Role: 'QA Automation Engineer',
      DateApplied: today(),
      ApplyType: 'easy_apply',
      Status: 'Applied ✅',
      Score: '85',
      Experience: '2-3 Yrs',
      Location: 'Pune',
      JobURL: 'https://www.naukri.com/test-job-123456789012',
      Notes: 'type:easy_apply | salary:8-12 LPA',
      AppliedAt: now()
    }
  };
  var result = doGet(testEvent);
  Logger.log(result.getContent());
}

function testChatbot() {
  var testEvent = {
    parameter: {
      Company: 'MNC Corp',
      Role: 'SDET Engineer',
      DateApplied: today(),
      ApplyType: 'chatbot',
      Status: 'Manual Needed 🤖',
      Score: '75',
      Experience: '2-4 Yrs',
      Location: 'Pune / Hybrid',
      JobURL: 'https://www.naukri.com/sdet-job-123456789012',
      Notes: 'type:chatbot | skills:Selenium, API',
      AppliedAt: now()
    }
  };
  var result = doGet(testEvent);
  Logger.log(result.getContent());
}
