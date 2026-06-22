/**
 * YOUR PROFESSIONAL PROFILE
 * Gemini uses this context to answer chatbot screening questions
 * Update all fields with your real details
 */
const USER_PROFILE = {
  // Personal
  name: 'Your_name',
  email: 'YOUR_EMAIL',
  phone: 'YOUR_PHONE_NUMBER',
  location: 'Pune, Maharashtra',

  // Experience
  totalExperience: '2',         // in years
  relevantExperience: '2',      // QA specific
  currentCompany: 'YOUR_CURRENT_COMPANY',
  currentDesignation: 'QA Engineer',

  // Compensation
  currentCTC: '3',              // in LPA
  expectedCTC: '8',             // in LPA
  noticePeriod: '30',           // in days
  negotiable: true,

  // Skills (used for radio/dropdown matching)
  primarySkills: [
    'Playwright', 'TypeScript', 'JavaScript', 'Java',
    'Selenium', 'API Testing', 'REST Assured',
    'Manual Testing', 'BDD', 'Cucumber', 'TestNG',
    'Git', 'Postman', 'JIRA', 'Agile', 'Scrum',
  ],
  education: 'B.E. / B.Tech',
  degree: 'Bachelor of Engineering',

  // Preferences
  preferredLocation: 'Pune',
  workMode: 'Hybrid',           // Remote / Hybrid / On-site
  immediateJoiner: false,
  openToRelocate: false,

  // For common yes/no questions
  hasPassport: true,
  willingToTravel: true,
  isFresher: false,
};

module.exports = USER_PROFILE;
