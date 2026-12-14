// Deterministic starting data for a workspace. All organisations, people,
// contact details and transactions are fictional. Dates are relative to "now"
// so the pipeline always looks current.

import type {
  AiRun,
  Application,
  AuditEvent,
  Candidate,
  CandidateSkill,
  CandidateSource,
  Client,
  ClientContact,
  Communication,
  Consent,
  CvDocument,
  DailyStat,
  FeedbackForm,
  Interview,
  JobCriterion,
  MatchResult,
  Offer,
  PipelineEvent,
  Placement,
  Priority,
  RecruitTask,
  RejectReason,
  Requisition,
  Role,
  Settings,
  Stage,
  Submission,
  TalentState,
  User,
  WorkMode,
} from "./types";
import { canRepresent, commonSlots, guaranteeEnd, matchCandidate, placementFee, STAGE_ORDER } from "./rules";
import { addDays, DAY, isoDate, rng, uuid } from "./util";

export const SEED = 20261215;
export const STATE_VERSION = 3;
export const DEFAULT_PASSWORD = "TalentPilot2026";
export const PERSONA_ORDER: Role[] = ["recruiter", "director", "sourcer", "client", "interviewer", "candidate", "admin"];

export const DEFAULT_SETTINGS: Settings = {
  organisation: "Northbridge Talent Partners",
  shortName: "Northbridge",
  productName: "TalentPilot AI",
  poweredBy: true,
  primary: "#4f46e5",
  accent: "#84cc16",
  supportEmail: "support@northbridgetalent.co.uk",
  defaultFeePct: 20,
  defaultGuaranteeDays: 90,
  feedbackSlaHours: 48,
  stalledDays: 7,
  blindMatching: false,
  tourEnabled: true,
  competencies: ["Technical depth", "Problem solving", "Communication", "Collaboration", "Role motivation"],
};

interface RoleTemplate {
  key: string;
  title: string;
  department: string;
  family: string;
  skills: [string, number, boolean][]; // skill, min years, must
  certs?: [string, boolean][];
  exp: number;
  salary: [number, number];
  mode: WorkMode;
}

const T = (key: string, title: string, department: string, family: string, skills: [string, number, boolean][], exp: number, salary: [number, number], mode: WorkMode, certs?: [string, boolean][]): RoleTemplate => ({ key, title, department, family, skills, exp, salary, mode, certs });

const TEMPLATES: Record<string, RoleTemplate> = {
  backend: T("backend", "Backend Engineer", "Engineering", "eng", [["Go", 3, true], ["PostgreSQL", 2, true], ["Kafka", 1, false], ["AWS", 2, false]], 4, [65000, 85000], "Hybrid"),
  platform: T("platform", "Platform Engineer (Kubernetes)", "Platform", "cloud", [["Kubernetes", 3, true], ["Terraform", 2, true], ["AWS", 3, true], ["CI/CD", 2, false], ["Go", 1, false]], 5, [75000, 95000], "Hybrid", [["CKA (Kubernetes)", false]]),
  emPayments: T("emPayments", "Engineering Manager, Payments", "Engineering", "eng", [["People Management", 3, true], ["Payments", 3, true], ["Microservices", 3, true], ["Agile", 2, false]], 8, [95000, 115000], "Hybrid"),
  frontend: T("frontend", "Senior Frontend Engineer", "Product Engineering", "fe", [["React", 4, true], ["TypeScript", 3, true], ["UX Design", 1, false], ["CI/CD", 1, false]], 5, [65000, 82000], "Remote"),
  qa: T("qa", "QA Automation Engineer", "Engineering", "fe", [["Quality Assurance", 3, true], ["TypeScript", 2, false], ["CI/CD", 2, true]], 3, [48000, 60000], "Hybrid"),
  dataEng: T("dataEng", "Data Engineer", "Data", "data", [["Data Engineering", 3, true], ["Python", 3, true], ["SQL", 3, true], ["AWS", 1, false]], 4, [60000, 78000], "Hybrid"),
  bi: T("bi", "BI Analyst", "Finance", "data", [["Power BI", 2, true], ["SQL", 2, true], ["Excel", 2, false], ["Stakeholder Management", 1, false]], 2, [38000, 48000], "Hybrid"),
  ml: T("ml", "Machine Learning Engineer", "Research", "data", [["Machine Learning", 3, true], ["Python", 4, true], ["AWS", 1, false]], 4, [75000, 95000], "Hybrid"),
  mgmtAcc: T("mgmtAcc", "Management Accountant", "Finance", "fin", [["Management Accounting", 3, true], ["Excel", 3, true], ["SAP", 1, false]], 3, [45000, 55000], "Hybrid", [["CIMA", true]]),
  fpa: T("fpa", "FP&A Analyst", "Finance", "fin", [["Financial Modelling", 2, true], ["Excel", 3, true], ["Power BI", 1, false]], 3, [50000, 62000], "Hybrid"),
  controller: T("controller", "Financial Controller", "Finance", "fin", [["IFRS", 4, true], ["Management Accounting", 5, true], ["People Management", 3, true]], 8, [80000, 95000], "On-site", [["ACA", false], ["ACCA", false]]),
  warehouse: T("warehouse", "Warehouse Operations Manager", "Operations", "ops", [["Warehouse Operations", 5, true], ["People Management", 3, true], ["Lean / Six Sigma", 1, false], ["Health & Safety", 2, true]], 6, [52000, 62000], "On-site"),
  planner: T("planner", "Supply Chain Planner", "Supply Chain", "ops", [["Supply Chain Planning", 3, true], ["SAP", 2, true], ["Excel", 3, false]], 3, [40000, 50000], "Hybrid"),
  transport: T("transport", "Transport Planner", "Operations", "ops", [["Fleet Management", 2, true], ["Excel", 2, false], ["Stakeholder Management", 1, false]], 2, [34000, 42000], "On-site"),
  nurseLead: T("nurseLead", "Clinical Lead Nurse", "Care", "care", [["Registered Nurse", 5, true], ["Clinical Governance", 2, true], ["People Management", 2, false]], 6, [46000, 54000], "On-site", [["NMC PIN", true]]),
  careMgr: T("careMgr", "Registered Care Home Manager", "Care", "care", [["Registered Nurse", 3, false], ["Clinical Governance", 3, true], ["People Management", 4, true], ["Health & Safety", 2, false]], 6, [50000, 60000], "On-site"),
  ae: T("ae", "Account Executive", "Sales", "com", [["B2B Sales", 3, true], ["Salesforce", 2, false], ["Stakeholder Management", 1, false]], 3, [45000, 55000], "Hybrid"),
  am: T("am", "Key Account Manager", "Commercial", "com", [["Account Management", 3, true], ["B2B Sales", 2, false], ["Salesforce", 1, false]], 3, [42000, 52000], "Hybrid"),
  marketing: T("marketing", "Digital Marketing Manager", "Marketing", "com", [["Digital Marketing", 4, true], ["Stakeholder Management", 2, false], ["People Management", 1, false]], 5, [48000, 58000], "Hybrid"),
  pm: T("pm", "Product Manager", "Product", "prod", [["Product Management", 3, true], ["Agile", 2, true], ["Stakeholder Management", 2, false], ["UX Design", 1, false]], 4, [65000, 80000], "Hybrid"),
  ux: T("ux", "Senior UX Designer", "Product", "prod", [["UX Design", 4, true], ["Agile", 1, false]], 5, [55000, 68000], "Remote"),
  projMgr: T("projMgr", "Project Manager", "PMO", "biz", [["Project Management", 4, true], ["Stakeholder Management", 2, true], ["Agile", 1, false]], 5, [55000, 65000], "Hybrid", [["PRINCE2", false]]),
  cyber: T("cyber", "Cyber Security Analyst", "Security", "biz", [["Cyber Security", 3, true], ["Azure", 1, false], ["AWS", 1, false]], 3, [55000, 70000], "Hybrid", [["CISSP", false]]),
  hs: T("hs", "Health & Safety Advisor", "Operations", "ops", [["Health & Safety", 3, true], ["Stakeholder Management", 1, false]], 3, [38000, 46000], "On-site", [["NEBOSH", true]]),
};

const FAMILY_POOLS: Record<string, { skills: string[]; titles: string[]; certs: string[] }> = {
  eng: { skills: ["Go", "Python", "Java", "Kotlin", "PostgreSQL", "Kafka", "AWS", "Kubernetes", "Docker", "Microservices", "Payments", "CI/CD", "Terraform", "People Management", "Agile", "SQL"], titles: ["Backend Engineer", "Senior Backend Engineer", "Software Engineer", "Lead Engineer", "Engineering Manager"], certs: ["AWS Solutions Architect"] },
  cloud: { skills: ["Kubernetes", "Terraform", "AWS", "Azure", "GCP", "Docker", "CI/CD", "Go", "Python", "Cyber Security"], titles: ["Platform Engineer", "DevOps Engineer", "Site Reliability Engineer", "Cloud Engineer"], certs: ["CKA (Kubernetes)", "AWS Solutions Architect"] },
  fe: { skills: ["React", "TypeScript", "JavaScript", "UX Design", "CI/CD", "Quality Assurance", "Agile", "Docker"], titles: ["Frontend Engineer", "Senior Frontend Engineer", "Full-stack Developer", "QA Engineer"], certs: [] },
  data: { skills: ["Python", "SQL", "Data Engineering", "Machine Learning", "Power BI", "Tableau", "AWS", "Excel", "Stakeholder Management", "GCP"], titles: ["Data Engineer", "Data Analyst", "BI Developer", "Machine Learning Engineer", "Analytics Engineer"], certs: [] },
  fin: { skills: ["Management Accounting", "Financial Modelling", "Excel", "IFRS", "SAP", "Power BI", "People Management", "Stakeholder Management"], titles: ["Management Accountant", "Finance Business Partner", "FP&A Analyst", "Financial Controller", "Assistant Accountant"], certs: ["CIMA", "ACCA", "ACA"] },
  ops: { skills: ["Warehouse Operations", "Supply Chain Planning", "Fleet Management", "Lean / Six Sigma", "Health & Safety", "People Management", "SAP", "Excel", "Stakeholder Management"], titles: ["Operations Manager", "Warehouse Manager", "Supply Chain Planner", "Transport Planner", "Shift Manager"], certs: ["NEBOSH", "Lean Six Sigma Green Belt", "CIPS"] },
  care: { skills: ["Registered Nurse", "Clinical Governance", "People Management", "Health & Safety", "Stakeholder Management"], titles: ["Staff Nurse", "Clinical Lead", "Deputy Care Manager", "Nurse Manager"], certs: ["NMC PIN"] },
  com: { skills: ["B2B Sales", "Account Management", "Salesforce", "Digital Marketing", "Stakeholder Management", "People Management"], titles: ["Account Executive", "Account Manager", "Business Development Manager", "Marketing Manager", "Customer Success Manager"], certs: [] },
  prod: { skills: ["Product Management", "UX Design", "Agile", "Stakeholder Management", "SQL", "React"], titles: ["Product Manager", "Senior Product Manager", "UX Designer", "Product Designer"], certs: ["Scrum Master (PSM)"] },
  biz: { skills: ["Project Management", "Stakeholder Management", "Agile", "Cyber Security", "Azure", "AWS", "Excel"], titles: ["Project Manager", "Programme Manager", "Security Analyst", "Delivery Manager"], certs: ["PRINCE2", "PMP", "CISSP"] },
};

const FIRST = ["Aisha", "Callum", "Priyanka", "Tobias", "Grace", "Mateo", "Yasmin", "Oliver", "Leila", "Ethan", "Nadia", "Samuel", "Zara", "Kwame", "Freya", "Rohan", "Imogen", "Diego", "Hannah", "Felix", "Amira", "Joel", "Sienna", "Arjun", "Mei", "Lewis", "Ines", "Kieran", "Esther", "Hamza", "Rosa", "Theo", "Anya", "Marcus", "Chiara", "Daniel", "Fatima", "Rory", "Ella", "Isaac", "Nia", "George", "Layla", "Tomasz", "Ruby", "Adebayo", "Clara", "Luca", "Maya", "Owen", "Sana", "Finn", "Lucia", "Jamal", "Harriet", "Nikhil", "Eva", "Patrick", "Ayesha", "Connor", "Bethany", "Ibrahim", "Lily", "Sebastian", "Tara", "Victor", "Jasmine", "Alfie", "Noor", "Elliot", "Isla", "Kofi", "Martha", "Ravi", "Poppy", "Stefan", "Wren", "Yusuf", "Abigail", "Hugo"];
const LAST = ["Bennett", "Achterberg", "Sharma", "Lindqvist", "Okonjo", "Ferreira", "Haddad", "Whitmore", "Rahman", "Caldwell", "Petrova", "Adeyemi", "Kowalski", "Mensah", "Fairburn", "Iyer", "Ashworth", "Navarro", "Brennan", "Vogel", "Saleh", "Thornton", "Moreno", "Kapoor", "Lin", "Gallagher", "Duarte", "Quinn", "Afolabi", "Siddiqui", "Romero", "Blackwood", "Ivanova", "Doyle", "Ricci", "Okafor", "Begum", "MacLeod", "Harper", "Novak", "Asante", "Pemberton", "Aziz", "Wojcik", "Holloway", "Babatunde", "Sutherland", "Esposito", "Chen", "Pryce", "Malik", "Gilmore", "Ortega", "Boateng", "Langley", "Menon", "Strand", "Keane", "Qureshi", "Doherty", "Marsh", "Hussain", "Fraser", "Lindgren", "Bose", "Marin", "Coleman", "Wyatt", "Karim", "Ellison", "Moreau", "Darko", "Hale", "Patel", "Hargreaves", "Kruger", "Sloane", "Yilmaz", "Prescott", "Duval"];
const EMPLOYERS: Record<string, string[]> = {
  eng: ["Lumora Pay", "Brightline Commerce", "Orrin Bank", "Quillfeather", "Tallyfield", "Stackmere"],
  cloud: ["Saltmarsh Cloud", "Harbourline IT", "Northwind Hosting", "Cobaltgrid"],
  fe: ["Pebblestone Agency", "Kindle & Co Digital", "Hexa Studio", "Orbitly"],
  data: ["Graphwell Analytics", "Insightory", "Medlark Data", "Paragon Retail Group"],
  fin: ["Ashby & Rowe", "Kingsmere Group", "Calder Foods", "Westbury Holdings"],
  ops: ["Redline Distribution", "Ferrum Freight", "Hollins Fulfilment", "Carraway Foods"],
  care: ["Meadowbank Care", "St Aldric's Hospice", "Rivergate Nursing Homes", "Oakhaven Health"],
  com: ["Signalbox Software", "Brightpath Media", "Corbel Industrial", "Fenmark SaaS"],
  prod: ["Orbitly", "Hexa Studio", "Wayfarer Travel Tech", "Plinth"],
  biz: ["Kingsmere Group", "Crestline Consulting", "Halyard Defence Systems", "Ashby & Rowe"],
};
const SOURCES: CandidateSource[] = ["LinkedIn", "Job board", "Referral", "Agency website", "Talent pool", "Event", "Direct application"];
const LOC = ["Manchester", "London", "Leeds", "Birmingham", "Bristol", "Nottingham", "Sheffield", "Reading", "Cambridge", "Newcastle", "Liverpool", "Edinburgh", "Glasgow", "Cardiff", "Milton Keynes"];

export function createSeed(nowArg?: Date): TalentState {
  const now = nowArg ?? new Date();
  const r = rng(SEED);
  const ws = uuid(r);
  const ago = (days: number, hours = 0) => new Date(now.getTime() - days * DAY - hours * 3_600_000).toISOString();
  const ahead = (days: number, hours = 0) => new Date(now.getTime() + days * DAY + hours * 3_600_000).toISOString();
  const rec = (created = ago(r.int(10, 60))) => ({ id: uuid(r), workspaceId: ws, createdAt: created, updatedAt: created, deletedAt: null });

  /* ── Clients ── */
  const clientDefs: [string, string, string, Client["tier"], number, number, Client["status"]][] = [
    ["Corvane Systems", "Fintech & payments software", "Manchester", "Strategic", 20, 90, "Active"],
    ["Halden Logistics", "Logistics & distribution", "Birmingham", "Strategic", 18, 90, "Active"],
    ["Brightwater Care Group", "Residential care", "Leeds", "Growth", 18, 60, "Active"],
    ["Fernway Financial", "Financial services", "London", "Strategic", 22, 120, "Active"],
    ["Mosaic Retail Co.", "Retail", "Nottingham", "Growth", 18, 90, "Active"],
    ["Atlas Ridge Energy", "Renewable energy", "Newcastle", "Growth", 20, 90, "Active"],
    ["Lumen Biotech", "Life sciences", "Cambridge", "Standard", 20, 90, "Active"],
    ["Quarry & Pine Architects", "Architecture", "Bristol", "Standard", 17, 60, "On hold"],
    ["Northgate Housing", "Social housing", "Sheffield", "Standard", 15, 60, "Prospect"],
    ["Tidewell Insurance", "Insurance", "Reading", "Growth", 20, 90, "Active"],
  ];

  /* ── Users ── */
  const users: User[] = [];
  const mkUser = (name: string, email: string, role: Role, title: string, hue: number, extra: Partial<User> = {}) => {
    const u: User = { ...rec(ago(400)), name, email, role, title, hue, clientId: null, candidateId: null, capacity: 0, ...extra };
    users.push(u);
    return u;
  };
  const admin = mkUser("Priya Shah", "priya.shah@northbridgetalent.co.uk", "admin", "Agency administrator", 280);
  const director = mkUser("Marcus Hale", "marcus.hale@northbridgetalent.co.uk", "director", "Recruitment director", 245);
  const sofia = mkUser("Sofia Marin", "sofia.marin@northbridgetalent.co.uk", "recruiter", "Senior recruiter · Technology", 330, { capacity: 6 });
  const daniel = mkUser("Daniel Okafor", "daniel.okafor@northbridgetalent.co.uk", "recruiter", "Principal recruiter · Finance & Operations", 200, { capacity: 6 });
  const hannah = mkUser("Hannah Lee", "hannah.lee@northbridgetalent.co.uk", "recruiter", "Recruiter · Healthcare & Energy", 160, { capacity: 6 });
  const tom = mkUser("Tom Reyes", "tom.reyes@northbridgetalent.co.uk", "recruiter", "Recruiter · Commercial", 25, { capacity: 5 });
  const sourcer = mkUser("Jonah Pierce", "jonah.pierce@northbridgetalent.co.uk", "sourcer", "Sourcing specialist", 190);
  const recruiters = [sofia, daniel, hannah, tom];

  const clients: Client[] = clientDefs.map(([name, industry, city, tier, feePct, guaranteeDays, status], i) => ({
    ...rec(ago(200 + i * 40)),
    name,
    industry,
    city,
    tier,
    feePct,
    guaranteeDays,
    paymentTermsDays: tier === "Strategic" ? 45 : 30,
    ownerId: [sofia, daniel, hannah, daniel, tom, hannah, sofia, tom, daniel, sofia][i].id,
    status,
    since: isoDate(new Date(ago(200 + i * 40))),
    hue: (i * 37 + 210) % 360,
    notes: ["Preferred supplier since last year; payments platform scaling fast.", "Peak season hiring from September; prefers on-site ops leaders.", "Values care quality ratings; needs NMC-registered leaders.", "Strict compliance onboarding — allow time for vetting.", "Store support centre roles; responsive hiring managers.", "Growing offshore wind operations team.", "Small team, high bar; scientific interviews.", "Hiring paused until new project wins confirmed.", "Exploring a framework agreement.", "Digital transformation programme underway."][i],
  }));
  const [corvane, halden, brightwater, fernway, mosaic, atlas, lumen, quarry, northgate, tidewell] = clients;

  const contactDefs: [Client, string, string, boolean][] = [
    [corvane, "Rachel Kim", "Head of Engineering", true],
    [corvane, "Maya Chen", "Engineering Manager, Payments", false],
    [halden, "Owen Price", "Operations Director", true],
    [halden, "Claire Dunmore", "HR Business Partner", false],
    [brightwater, "Joanne Pike", "Director of Care", true],
    [brightwater, "Samir Haq", "Regional Manager", false],
    [fernway, "Victoria Ames", "Finance Director", true],
    [fernway, "Paul Okeke", "Head of Data", false],
    [mosaic, "Lauren Booth", "Head of Commercial", true],
    [mosaic, "Greg Farrow", "Supply Chain Director", false],
    [atlas, "Ingrid Solberg", "Operations Manager", true],
    [atlas, "Rhys Morgan", "HSE Lead", false],
    [lumen, "Dr. Anika Rao", "Head of Research Computing", true],
    [lumen, "Ben Carter", "Talent Partner", false],
    [quarry, "Hugh Pine", "Partner", true],
    [quarry, "Ellie Shaw", "Practice Manager", false],
    [northgate, "Mark Lowry", "Head of People", true],
    [northgate, "Asha Patel", "Finance Manager", false],
    [tidewell, "Natalie Grove", "CTO", true],
    [tidewell, "Simon Reece", "Head of Product", false],
  ];
  const contacts: ClientContact[] = contactDefs.map(([c, name, title, primary]) => ({
    ...rec(ago(180)),
    clientId: c.id,
    name,
    title,
    email: `${name.toLowerCase().replace(/^dr\. /, "").replace(/[^a-z ]/g, "").replace(/ /g, ".")}@${c.name.toLowerCase().split(/[ .&]/)[0]}.example.com`,
    phone: `+44 7700 9${String(r.int(10000, 99999))}`.replace(/^(\+44 7700 9\d{2})(\d{3})$/, "$1$2"),
    primary,
    userId: null,
  }));
  const rachelC = contacts[0];
  const mayaC = contacts[1];
  const owenC = contacts[2];

  // Client portal accounts: each client's primary contact is a hiring manager, the second contact interviews.
  const rachel = mkUser("Rachel Kim", rachelC.email, "client", "Head of Engineering · Corvane Systems", 350, { clientId: corvane.id });
  const leo = mkUser("Leo Brandt", "leo.brandt@corvane.example.com", "interviewer", "Staff Engineer · Corvane Systems", 120, { clientId: corvane.id });
  const maya = mkUser("Maya Chen", mayaC.email, "interviewer", "Engineering Manager · Corvane Systems", 300, { clientId: corvane.id });
  const owen = mkUser("Owen Price", owenC.email, "client", "Operations Director · Halden Logistics", 40, { clientId: halden.id });
  rachelC.userId = rachel.id;
  mayaC.userId = maya.id;
  owenC.userId = owen.id;
  const haldenInterviewer = mkUser("Claire Dunmore", contacts[3].email, "interviewer", "HR Business Partner · Halden Logistics", 15, { clientId: halden.id });
  contacts[3].userId = haldenInterviewer.id;
  for (const c of contacts.filter((x) => !x.userId)) {
    const client = clients.find((x) => x.id === c.clientId)!;
    const u = mkUser(c.name, c.email, c.primary ? "client" : "interviewer", `${c.title} · ${client.name}`, (client.hue + (c.primary ? 0 : 40)) % 360, { clientId: client.id });
    c.userId = u.id;
  }

  /* ── Requisitions ── */
  const crit = (t: RoleTemplate, city: string): JobCriterion[] => {
    const out: JobCriterion[] = t.skills.map(([skill, minYears, must]) => ({ id: `c-${t.key}-${skill.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, label: `${skill}${minYears ? ` (${minYears}+ yrs)` : ""}`, type: "skill", must, weight: must ? 4 : 2, skill, minYears }));
    out.push({ id: `c-${t.key}-exp`, label: `${t.exp}+ years' relevant experience`, type: "experience", must: false, weight: 2, minYears: t.exp });
    for (const [cert, must] of t.certs ?? []) out.push({ id: `c-${t.key}-cert-${cert.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, label: `${cert}`, type: "certification", must, weight: must ? 3 : 1, skill: cert });
    if (t.mode !== "Remote") out.push({ id: `c-${t.key}-loc`, label: `Based in or commutable to ${city}`, type: "location", must: true, weight: 3, value: city });
    out.push({ id: `c-${t.key}-mode`, label: `${t.mode} working`, type: "work_mode", must: false, weight: 1, value: t.mode });
    out.push({ id: `c-${t.key}-salary`, label: `Within £${t.salary[1] / 1000}k budget`, type: "salary", must: false, weight: 2, max: t.salary[1] });
    return out;
  };

  type ReqSpec = [Client, string, User, ReqStatus2, number, Priority, string?];
  type ReqStatus2 = Requisition["status"];
  const reqSpecs: ReqSpec[] = [
    [corvane, "platform", sofia, "Open", 21, "High", "jordan"],
    [corvane, "emPayments", sofia, "Open", 34, "Urgent", "feedback"],
    [corvane, "frontend", sofia, "Open", 12, "Normal"],
    [lumen, "ml", sofia, "Open", 45, "Normal"],
    [lumen, "dataEng", sofia, "Open", 9, "Normal"],
    [tidewell, "pm", sofia, "Open", 27, "High"],
    [halden, "warehouse", daniel, "Open", 18, "High", "offer"],
    [halden, "planner", daniel, "Open", 30, "Normal"],
    [halden, "transport", daniel, "Open", 6, "Low"],
    [fernway, "controller", daniel, "Open", 52, "High"],
    [fernway, "fpa", daniel, "Open", 15, "Normal"],
    [fernway, "bi", daniel, "Open", 24, "Low"],
    [fernway, "cyber", daniel, "Open", 40, "Normal"],
    [halden, "hs", daniel, "Open", 11, "Normal"],
    [brightwater, "nurseLead", hannah, "Open", 26, "Urgent"],
    [brightwater, "careMgr", hannah, "Open", 38, "High"],
    [atlas, "projMgr", hannah, "Open", 16, "Normal"],
    [mosaic, "am", tom, "Open", 20, "Normal"],
    [mosaic, "marketing", tom, "Open", 33, "Normal"],
    [tidewell, "ae", tom, "Open", 8, "Normal"],
    [tidewell, "qa", tom, "Open", 14, "Normal"],
    [mosaic, "planner", tom, "On hold", 60, "Low"],
    [quarry, "projMgr", tom, "On hold", 70, "Low"],
    [atlas, "hs", hannah, "Intake", 1, "Normal"],
    [northgate, "mgmtAcc", daniel, "Intake", 2, "Normal"],
  ];
  const histSpecs: [Client, string, User, number, number][] = [
    [corvane, "backend", sofia, 150, 38],
    [corvane, "qa", tom, 120, 29],
    [halden, "warehouse", daniel, 170, 44],
    [halden, "transport", daniel, 95, 21],
    [fernway, "mgmtAcc", daniel, 140, 33],
    [fernway, "dataEng", sofia, 110, 41],
    [brightwater, "nurseLead", hannah, 160, 36],
    [brightwater, "careMgr", hannah, 75, 52],
    [mosaic, "ae", tom, 130, 27],
    [mosaic, "marketing", tom, 60, 30],
    [atlas, "projMgr", hannah, 100, 46],
    [lumen, "ml", sofia, 175, 58],
    [tidewell, "ux", sofia, 85, 35],
    [tidewell, "fpa", daniel, 55, 24],
    [quarry, "projMgr", tom, 190, 40],
  ];

  let reqNo = 2400;
  const requisitions: Requisition[] = [];
  const mkReq = (client: Client, tkey: string, recruiter: User, status: ReqStatus2, openedDaysAgo: number, priority: Priority, scenario?: string, filledDaysAgo?: number): Requisition => {
    const t = TEMPLATES[tkey];
    const city = client.city;
    const hm = contacts.find((c) => c.clientId === client.id && c.primary)!;
    const created = ago(openedDaysAgo + 2);
    const opened = status === "Intake" ? null : ago(openedDaysAgo);
    const req: Requisition = {
      ...rec(created),
      ref: `JOB-${reqNo++}`,
      clientId: client.id,
      hiringManagerId: hm.id,
      title: t.title,
      department: t.department,
      location: t.mode === "Remote" ? "Remote (UK)" : city,
      workMode: t.mode,
      employment: r.chance(0.12) ? "Contract" : "Permanent",
      openings: r.chance(0.15) ? 2 : 1,
      salaryMin: t.salary[0],
      salaryMax: t.salary[1],
      feePct: client.feePct,
      priority,
      status: filledDaysAgo !== undefined ? "Filled" : status,
      recruiterId: recruiter.id,
      sourcerId: r.chance(0.6) ? sourcer.id : null,
      brief: `${client.name} is hiring a ${t.title} for the ${t.department} team${t.mode === "Remote" ? " (remote, UK)" : ` in ${city} (${t.mode.toLowerCase()})`}. Must-haves: ${t.skills.filter((s) => s[2]).map((s) => `${s[0]}${s[1] ? ` ${s[1]}+ yrs` : ""}`).join(", ")}. Nice to have: ${t.skills.filter((s) => !s[2]).map((s) => s[0]).join(", ") || "—"}. Budget £${t.salary[0] / 1000}k–£${t.salary[1] / 1000}k.`,
      criteria: crit(t, city),
      openedAt: opened,
      targetFillDate: opened ? isoDate(addDays(opened, 45)) : null,
      filledAt: filledDaysAgo !== undefined ? ago(filledDaysAgo) : null,
      approvals: [
        { at: created, by: null, action: "Job order received", note: `Brief from ${hm.name}` },
        ...(opened ? [{ at: opened, by: recruiter.id, action: "Accepted", note: `Fee ${client.feePct}% · ${client.guaranteeDays}-day guarantee` }] : []),
        ...(status === "On hold" ? [{ at: ago(Math.max(1, openedDaysAgo - 20)), by: recruiter.id, action: "Put on hold", note: "Client paused hiring" }] : []),
        ...(filledDaysAgo !== undefined ? [{ at: ago(filledDaysAgo), by: recruiter.id, action: "Filled", note: "Placement confirmed" }] : []),
      ],
      scenario,
    };
    requisitions.push(req);
    return req;
  };
  for (const [c, t, rec_, st, d, p, sc] of reqSpecs) mkReq(c, t, rec_, st, d, p, sc);
  for (const [c, t, rec_, openedAgo, ttf] of histSpecs) mkReq(c, t, rec_, "Filled", openedAgo, "Normal", undefined, openedAgo - ttf);

  /* ── Candidates ── */
  const candidates: Candidate[] = [];
  const cvs: CvDocument[] = [];
  const consents: Consent[] = [];
  let candNo = 5100;
  const families = Object.keys(FAMILY_POOLS);
  const famWeights = ["eng", "eng", "cloud", "cloud", "fe", "data", "data", "fin", "fin", "ops", "ops", "care", "com", "com", "prod", "biz"];

  const makeCvText = (c: Candidate, fam: string, roles: { title: string; employer: string; from: number; to: number | null }[]) => {
    const lines = [
      `${c.firstName} ${c.lastName}`,
      c.headline,
      `${c.location} · ${c.email} · ${c.phone}`,
      `Work preference: ${c.workPreference}${c.willingToRelocate ? " — open to relocation" : ""}`,
      `Notice period: ${c.noticeWeeks} weeks${c.salaryExpectation ? ` · Salary expectation: £${c.salaryExpectation.toLocaleString("en-GB")}` : ""}`,
      "",
      "EXPERIENCE",
      ...roles.flatMap((ro, i) => [
        `${ro.title}, ${ro.employer} (${ro.from} – ${ro.to ?? "Present"})`,
        ...c.skills.filter((_, k) => k % roles.length === i).slice(0, 3).map((s) => `- ${s.evidence}`),
      ]),
      "",
      "EDUCATION",
      c.education,
      "",
      `Skills: ${c.skills.map((s) => `${s.name} (${s.years} yrs)`).join(", ")}`,
      ...(c.certifications.length ? [`Certifications: ${c.certifications.join(", ")}`] : []),
    ];
    void fam;
    return lines.join("\n");
  };

  const EVIDENCE: Record<string, string[]> = {
    default: ["Used {s} daily at {e} to deliver {o}.", "Led {s} work at {e}, improving {o}.", "Hands-on {s} experience at {e}: {o}."],
  };
  const OUTCOMES = ["a 30% faster turnaround", "a platform used by 2M customers", "a 20% cost reduction", "a new reporting suite for the leadership team", "zero-downtime releases", "a team of eight", "a regulatory audit with no findings", "on-time delivery for peak season"];

  const mkCandidate = (opts: Partial<Candidate> & { fam?: string; first?: string; last?: string } = {}): Candidate => {
    const fam = opts.fam ?? r.pick(famWeights);
    const pool = FAMILY_POOLS[fam];
    const yrs = r.int(2, 15);
    const first = opts.first ?? r.pick(FIRST);
    const last = opts.last ?? r.pick(LAST);
    const employer = r.pick(EMPLOYERS[fam]);
    const skillNames = r.shuffle(pool.skills).slice(0, r.int(4, 7));
    const skills: CandidateSkill[] = skillNames.map((s) => ({ name: s, years: Math.max(1, Math.min(yrs, r.int(1, yrs))), evidence: r.pick(EVIDENCE.default).replace("{s}", s).replace("{e}", employer).replace("{o}", r.pick(OUTCOMES)) }));
    const loc = r.pick(LOC);
    const id = uuid(r);
    const c: Candidate = {
      id,
      workspaceId: ws,
      createdAt: ago(r.int(5, 300)),
      updatedAt: ago(r.int(0, 5)),
      deletedAt: null,
      ref: `CAN-${candNo++}`,
      firstName: first,
      lastName: last,
      email: `${first}.${last}`.toLowerCase().replace(/[^a-z.]/g, "") + `@example.${r.pick(["com", "net", "org"])}`,
      phone: `+44 7700 9${String(r.int(10000, 99999))}`,
      location: loc,
      headline: r.pick(pool.titles),
      currentEmployer: employer,
      yearsExperience: yrs,
      skills,
      certifications: pool.certs.length && r.chance(0.45) ? [r.pick(pool.certs)] : [],
      education: r.pick(["BSc Computer Science, University of Manchester", "BA Business Management, University of Leeds", "MSc Data Science, University of Bristol", "BSc Accounting & Finance, University of Birmingham", "BSc Nursing (Adult), University of Nottingham", "BEng Mechanical Engineering, Newcastle University", "BA Marketing, Sheffield Hallam University", "HND Logistics, Aston University", "BSc Mathematics, University of Edinburgh", "MA Design, Glasgow School of Art"]),
      workPreference: r.pick(["Hybrid", "Hybrid", "Remote", "On-site"]),
      willingToRelocate: r.chance(0.25),
      salaryExpectation: Math.round((30000 + yrs * 4200 + r.int(-4, 8) * 1000) / 1000) * 1000,
      noticeWeeks: r.pick([1, 2, 4, 4, 4, 8, 12]),
      availability: r.pick(["Actively looking", "Actively looking", "Open to offers", "Open to offers", "Not looking"]),
      source: r.pick(SOURCES),
      ownerId: r.pick([...recruiters, sourcer]).id,
      tags: [],
      hue: r.int(0, 359),
      lastContactAt: ago(r.int(0, 40)),
      ...opts,
    };
    candidates.push(c);
    if (r.chance(0.8) || opts.scenario) {
      const start = new Date(now).getFullYear() - yrs;
      const mid = Math.max(start + 1, new Date(now).getFullYear() - r.int(1, Math.max(1, Math.floor(yrs / 2))));
      const roles = [
        { title: c.headline, employer: c.currentEmployer, from: mid, to: null },
        { title: r.pick(pool.titles), employer: r.pick(EMPLOYERS[fam].filter((x) => x !== c.currentEmployer)), from: start, to: mid },
      ];
      const text = makeCvText(c, fam, roles);
      cvs.push({ ...rec(c.createdAt), candidateId: c.id, fileName: `${c.firstName}_${c.lastName}_CV.${r.pick(["txt", "txt", "md"])}`, text, parsedBy: r.chance(0.6) ? "ai" : "rules", fieldsTotal: 12 + c.skills.length, fieldsCorrected: r.pick([0, 0, 0, 1, 1, 2, 3]), uploadedBy: c.ownerId });
    }
    const consentRoll = r.next();
    const repStatus: Consent["status"] = opts.scenario === "jordan-pending" ? "Pending" : consentRoll < 0.84 ? "Granted" : consentRoll < 0.91 ? "Pending" : consentRoll < 0.96 ? "Expired" : "Withdrawn";
    const granted = repStatus === "Granted" || repStatus === "Expired" ? ago(r.int(20, 380)) : null;
    consents.push({ ...rec(c.createdAt), candidateId: c.id, purpose: "Representation to clients", status: repStatus === "Expired" ? "Granted" : repStatus, capturedVia: r.pick(["Candidate portal", "Email confirmation", "Recruiter call (recorded)", "Application form"]), grantedAt: granted, expiresAt: repStatus === "Expired" ? ago(r.int(2, 30)) : granted ? isoDate(addDays(granted, 365)) : null, withdrawnAt: repStatus === "Withdrawn" ? ago(r.int(3, 40)) : null });
    if (r.chance(0.65) || opts.scenario) consents.push({ ...rec(c.createdAt), candidateId: c.id, purpose: "Talent pool & future roles", status: "Granted", capturedVia: "Application form", grantedAt: c.createdAt, expiresAt: isoDate(addDays(c.createdAt, 730)), withdrawnAt: null });
    if (r.chance(0.3)) consents.push({ ...rec(c.createdAt), candidateId: c.id, purpose: "Marketing updates", status: r.chance(0.8) ? "Granted" : "Withdrawn", capturedVia: "Candidate portal", grantedAt: c.createdAt, expiresAt: null, withdrawnAt: null });
    return c;
  };

  // Named scenario candidates
  const jordan = mkCandidate({ fam: "cloud", first: "Jordan", last: "Ellis", scenario: "jordan-pending", location: "Manchester", workPreference: "Hybrid", headline: "Platform Engineer", currentEmployer: "Northwind Hosting", yearsExperience: 7, salaryExpectation: 88000, noticeWeeks: 4, availability: "Actively looking", source: "LinkedIn", email: "jordan.ellis@example.com", phone: "+44 7700 900614", willingToRelocate: false, certifications: ["CKA (Kubernetes)"], skills: [
    { name: "Kubernetes", years: 5, evidence: "Run 14 production Kubernetes clusters (EKS) serving 300 services at Northwind Hosting." },
    { name: "Terraform", years: 4, evidence: "Rebuilt the AWS estate as Terraform modules with automated drift detection." },
    { name: "AWS", years: 6, evidence: "Designed multi-account AWS landing zone with SSO and guardrails." },
    { name: "CI/CD", years: 5, evidence: "Built GitHub Actions pipelines with progressive delivery for 40 teams." },
    { name: "Go", years: 2, evidence: "Wrote Kubernetes operators in Go to automate certificate rotation." },
    { name: "Docker", years: 6, evidence: "Standardised base images and container scanning across the platform." },
  ] });
  const marcusDoyle = mkCandidate({ fam: "cloud", first: "Marcus", last: "Doyle", email: "marcus.doyle@example.net", phone: "+44 7700 900372", location: "Bristol", workPreference: "Remote", headline: "DevOps Engineer", currentEmployer: "Saltmarsh Cloud", scenario: "duplicate" });
  const isla = mkCandidate({ fam: "eng", first: "Isla", last: "Moreno", location: "Manchester", workPreference: "Hybrid", headline: "Engineering Manager", currentEmployer: "Quillfeather", yearsExperience: 11, salaryExpectation: 108000, noticeWeeks: 8, scenario: "feedback", skills: [
    { name: "People Management", years: 5, evidence: "Manage three squads (19 engineers) across payments and risk at Quillfeather." },
    { name: "Payments", years: 6, evidence: "Owned the payment authorisation platform through two scheme mandates." },
    { name: "Microservices", years: 8, evidence: "Led the decomposition of a payments monolith into 25 services." },
    { name: "Agile", years: 7, evidence: "Introduced quarterly planning and team-level OKRs." },
    { name: "Java", years: 9, evidence: "Hands-on Java engineer before moving into management." },
  ] });
  const ravi = mkCandidate({ fam: "ops", first: "Ravi", last: "Menon", location: "Birmingham", workPreference: "On-site", headline: "Warehouse Manager", currentEmployer: "Hollins Fulfilment", yearsExperience: 9, salaryExpectation: 68000, noticeWeeks: 4, scenario: "offer", skills: [
    { name: "Warehouse Operations", years: 8, evidence: "Run a 220,000 sq ft fulfilment centre with 140 colleagues across three shifts." },
    { name: "People Management", years: 6, evidence: "Line-manage six shift managers; cut agency usage by 25%." },
    { name: "Health & Safety", years: 6, evidence: "Achieved zero RIDDOR incidents for two consecutive years." },
    { name: "Lean / Six Sigma", years: 4, evidence: "Ran Lean kaizen events that lifted pick rates 18%." },
  ], certifications: ["NEBOSH"] });
  for (let i = 0; i < 76; i++) mkCandidate();
  const portalUser = mkUser("Jordan Ellis", jordan.email, "candidate", "Candidate", jordan.hue, { candidateId: jordan.id });
  void portalUser;
  // Isla & Ravi & Jordan always have representation consent except Jordan (scenario)
  for (const c of [isla, ravi, marcusDoyle]) {
    const k = consents.find((x) => x.candidateId === c.id && x.purpose === "Representation to clients")!;
    Object.assign(k, { status: "Granted", grantedAt: ago(40), expiresAt: isoDate(addDays(ago(40), 365)), withdrawnAt: null });
  }

  /* ── Applications & downstream records ── */
  const applications: Application[] = [];
  const matches: MatchResult[] = [];
  const submissions: Submission[] = [];
  const events: PipelineEvent[] = [];
  const interviews: Interview[] = [];
  const feedback: FeedbackForm[] = [];
  const offers: Offer[] = [];
  const placements: Placement[] = [];
  const communications: Communication[] = [];
  const tasks: RecruitTask[] = [];
  let appNo = 8800;
  let ivNo = 300;
  let offNo = 120;
  let plNo = 60;
  let taskNo = 1500;

  const famOf = (req: Requisition) => Object.values(TEMPLATES).find((t) => t.title === req.title)?.family ?? "eng";
  const hmUser = (req: Requisition) => users.find((u) => u.clientId === req.clientId && u.role === "client") ?? null;
  const interviewersFor = (req: Requisition) => {
    const list = users.filter((u) => u.clientId === req.clientId && u.role === "interviewer");
    return list.length ? list : [];
  };

  const comm = (c: Omit<Communication, "id" | "workspaceId" | "createdAt" | "updatedAt" | "deletedAt">, at: string) => communications.push({ ...rec(at), ...c });

  const mkApp = (cand: Candidate, req: Requisition, stage: Stage, stageDaysAgo: number, opts: { reason?: RejectReason; scenario?: string; histPlaced?: boolean } = {}) => {
    const m = matchCandidate(cand, req);
    // Candidates join a pipeline a few days after the job opens (and always before their current stage)
    const openedMs = new Date(req.openedAt ?? ago(stageDaysAgo + 3)).getTime();
    const stageMs = now.getTime() - stageDaysAgo * DAY;
    const created = new Date(Math.min(openedMs + r.int(1, 5) * DAY + r.int(0, 20) * 3_600_000, stageMs - DAY)).toISOString();
    const app: Application = { ...rec(created), ref: `APP-${appNo++}`, candidateId: cand.id, requisitionId: req.id, stage, stageSince: ago(stageDaysAgo, r.int(0, 8)), shortlisted: STAGE_ORDER.indexOf(stage) >= 2 || (stage === "Screened" && m.score >= 70), score: m.score, ownerId: req.recruiterId, rejectReason: opts.reason ?? null, source: cand.source, scenario: opts.scenario };
    applications.push(app);
    matches.push({ ...rec(created), applicationId: app.id, candidateId: cand.id, requisitionId: req.id, score: m.score, mustMet: m.mustMet, mustTotal: m.mustTotal, weights: {}, evaluatedBy: req.recruiterId });
    // stage history
    const closedAt = opts.reason === "Unsuccessful at interview" ? 4 : opts.reason === "Client declined after review" ? 3 : opts.reason === "Role filled" ? r.int(2, 3) : r.int(1, 2);
    const path = stage === "Rejected" || stage === "Withdrawn" ? STAGE_ORDER.slice(0, closedAt).concat([stage]) : STAGE_ORDER.slice(0, STAGE_ORDER.indexOf(stage) + 1);
    const span = Math.max(1, (new Date(app.stageSince).getTime() - new Date(created).getTime()) / DAY);
    path.forEach((s, i) => events.push({ ...rec(created), applicationId: app.id, candidateId: cand.id, requisitionId: req.id, from: i ? path[i - 1] : null, to: s, at: i === path.length - 1 ? app.stageSince : new Date(new Date(created).getTime() + (span * i) / Math.max(1, path.length - 1) * DAY).toISOString(), by: s === "Sourced" ? (req.sourcerId ?? req.recruiterId) : req.recruiterId, note: s === "Rejected" ? (opts.reason ?? "") : "" }));
    const reached = (s: Stage) => path.includes(s);
    const at = (s: Stage) => events.find((e) => e.applicationId === app.id && e.to === s)?.at ?? app.stageSince;
    if (reached("Submitted")) {
      const decision: Submission["clientDecision"] = reached("Interview") ? "Interview requested" : stage === "Rejected" && opts.reason === "Client declined after review" ? "Declined" : "Pending";
      submissions.push({ ...rec(at("Submitted")), applicationId: app.id, candidateId: cand.id, requisitionId: req.id, summary: `${cand.firstName} brings ${cand.yearsExperience} years' experience as ${cand.headline.toLowerCase()} at ${cand.currentEmployer}. Meets ${m.mustMet} of ${m.mustTotal} must-haves; match ${m.score}.`, submittedBy: req.recruiterId, submittedAt: at("Submitted"), clientDecision: decision, decidedAt: decision === "Pending" ? null : at(reached("Interview") ? "Interview" : "Rejected"), decidedBy: decision === "Pending" ? null : (hmUser(req)?.id ?? null), decisionNote: decision === "Declined" ? "Not enough depth in the core platform." : "" });
      comm({ channel: "Email", direction: "Outbound", to: contacts.find((c) => c.id === req.hiringManagerId)?.email ?? "", subject: `Candidate for ${req.title}: ${cand.firstName} ${cand.lastName}`, body: `Hi, please find ${cand.firstName}'s profile attached for the ${req.title} role.`, candidateId: cand.id, clientId: req.clientId, requisitionId: req.id, status: "Read", by: req.recruiterId, template: "submission" }, at("Submitted"));
    }
    if (reached("Interview")) {
      const ivs = interviewersFor(req);
      const ids = ivs.length ? ivs.slice(0, 2).map((u) => u.id) : hmUser(req) ? [hmUser(req)!.id] : [];
      const past = stage !== "Interview" || r.chance(0.55);
      const start = past ? ago(Math.max(1, stageDaysAgo - 1), -10) : ahead(r.int(1, 6), r.int(0, 6));
      const s0 = new Date(start);
      s0.setHours(r.pick([10, 11, 14, 15]), r.pick([0, 30]), 0, 0);
      const iv: Interview = { ...rec(at("Interview")), ref: `INT-${ivNo++}`, applicationId: app.id, candidateId: cand.id, requisitionId: req.id, round: "First interview", format: r.pick(["Video", "Video", "On-site"]), interviewerIds: ids, start: s0.toISOString(), durationMin: 60, status: past ? "Completed" : "Scheduled", candidateSlots: [], proposedSlotIds: [], location: "Video call (link sent with invite)", remindersSent: past ? 2 : 1, rescheduledFrom: null, createdBy: req.recruiterId };
      interviews.push(iv);
      comm({ channel: "Email", direction: "Outbound", to: cand.email, subject: `Interview confirmed: ${req.title}`, body: `Your interview is confirmed for ${s0.toLocaleString("en-GB")}.`, candidateId: cand.id, clientId: req.clientId, requisitionId: req.id, status: "Read", by: req.recruiterId, template: "interview-invite" }, at("Interview"));
      comm({ channel: "Email", direction: "Inbound", to: "", subject: `Re: Interview confirmed: ${req.title}`, body: "Thanks — confirmed, looking forward to it.", candidateId: cand.id, clientId: null, requisitionId: req.id, status: "Read", by: null, template: null }, new Date(new Date(at("Interview")).getTime() + r.int(1, 20) * 3_600_000).toISOString());
      if (past)
        for (const uid of ids) {
          const submitted = stage !== "Interview" || r.chance(0.6);
          const rec_ = r.pick(["Strong yes", "Yes", "Yes", "No"] as const);
          feedback.push({ ...rec(s0.toISOString()), interviewId: iv.id, applicationId: app.id, reviewerId: uid, dueAt: new Date(s0.getTime() + 48 * 3_600_000).toISOString(), submittedAt: submitted ? new Date(s0.getTime() + r.int(4, 40) * 3_600_000).toISOString() : null, ratings: submitted ? Object.fromEntries(DEFAULT_SETTINGS.competencies.map((k) => [k, r.int(2, 4)])) : {}, recommendation: submitted ? (reached("Offer") ? "Strong yes" : stage === "Rejected" ? "No" : rec_) : null, strengths: submitted ? "Clear, structured answers; strong ownership of outcomes." : "", concerns: submitted ? (stage === "Rejected" ? "Limited depth in the core platform for this level." : "Would benefit from more exposure to our scale.") : "" });
        }
    }
    if (reached("Offer")) {
      const base = Math.min(req.salaryMax, Math.max(req.salaryMin, Math.round((cand.salaryExpectation || req.salaryMax) / 1000) * 1000));
      const accepted = stage === "Placed" || opts.histPlaced;
      const status: Offer["status"] = accepted ? "Accepted" : stage === "Rejected" ? "Declined" : r.pick(["Extended", "Extended", "Draft"]);
      const startDate = isoDate(addDays(at("Offer"), 28 + cand.noticeWeeks * 7));
      const off: Offer = { ...rec(at("Offer")), ref: `OFF-${offNo++}`, applicationId: app.id, candidateId: cand.id, requisitionId: req.id, baseSalary: base, bonusPct: r.pick([0, 5, 10]), startDate, status, extendedAt: status === "Draft" ? null : at("Offer"), respondBy: status === "Extended" ? isoDate(addDays(now, r.int(1, 5))) : null, decidedAt: accepted || status === "Declined" ? at(accepted ? "Placed" : "Rejected") : null, notes: status === "Declined" ? "Accepted a counter-offer from current employer." : "" };
      offers.push(off);
      if (accepted) {
        const client = clients.find((c) => c.id === req.clientId)!;
        const placedAt = at("Placed");
        const started = new Date(startDate) < now;
        const gEnd = guaranteeEnd(startDate, client.guaranteeDays);
        placements.push({ ...rec(placedAt), ref: `PLC-${plNo++}`, offerId: off.id, applicationId: app.id, candidateId: cand.id, requisitionId: req.id, clientId: client.id, recruiterId: req.recruiterId, baseSalary: base, feePct: req.feePct, fee: placementFee(base, req.feePct), startDate, guaranteeEnds: gEnd, invoiceStatus: started ? (new Date(gEnd) < now ? "Paid" : r.pick(["Invoiced", "Paid"])) : "Not invoiced", status: !started ? "Starting" : new Date(gEnd) < now ? "Guarantee passed" : "Active", onboarding: { contract_signed: true, references: true, right_to_work: started || r.chance(0.6), equipment: started || r.chance(0.5), start_confirmed: started || r.chance(0.5), first_week_checkin: started }, placedAt });
        cand.availability = "Placed";
      }
    }
    return app;
  };

  const openReqs = requisitions.filter((q) => q.status === "Open" || q.status === "On hold");
  const used = new Set<string>();
  const pickFor = (req: Requisition, n: number) => {
    const fam = famOf(req);
    const pool = r.shuffle(candidates.filter((c) => !c.scenario && (FAMILY_POOLS[fam].skills.some((s) => c.skills.some((k) => k.name === s)))));
    const out: Candidate[] = [];
    for (const c of pool) {
      if (out.length >= n) break;
      if (used.has(`${c.id}:${req.id}`)) continue;
      used.add(`${c.id}:${req.id}`);
      out.push(c);
    }
    return out;
  };

  for (const req of openReqs) {
    if (req.scenario) continue;
    const n = r.int(4, 9);
    const cands = pickFor(req, n);
    cands.forEach((c, i) => {
      const roll = r.next();
      const days = r.int(1, 16);
      if (i === 0 && req.priority !== "Low") mkApp(c, req, r.pick(["Interview", "Submitted", "Offer"]), days);
      else if (roll < 0.2) mkApp(c, req, "Sourced", days);
      else if (roll < 0.45) mkApp(c, req, "Screened", days);
      else if (roll < 0.6) mkApp(c, req, "Submitted", days);
      else if (roll < 0.72) mkApp(c, req, "Interview", days);
      else if (roll < 0.86) mkApp(c, req, "Rejected", days, { reason: r.pick(["Missing must-have criteria", "Salary expectations outside budget", "Location or work-mode mismatch", "Client declined after review", "Unsuccessful at interview"]) });
      else mkApp(c, req, "Withdrawn", days, { reason: "Candidate withdrew" });
    });
  }

  // Historical filled roles: one placement plus a few unsuccessful candidates each
  for (const req of requisitions.filter((q) => q.status === "Filled")) {
    const cands = pickFor(req, r.int(3, 6));
    const filledAgo = Math.round((now.getTime() - new Date(req.filledAt!).getTime()) / DAY);
    cands.forEach((c, i) => {
      if (i === 0) mkApp(c, req, "Placed", filledAgo, { histPlaced: true });
      else mkApp(c, req, "Rejected", filledAgo + r.int(2, 10), { reason: r.pick(["Unsuccessful at interview", "Client declined after review", "Role filled", "Missing must-have criteria"]) });
    });
  }

  /* ── Scenario wiring ── */
  const platformReq = requisitions.find((q) => q.scenario === "jordan")!;
  const emReq = requisitions.find((q) => q.scenario === "feedback")!;
  const whReq = requisitions.find((q) => q.scenario === "offer")!;

  // Jordan: strong match screened for the platform role, but consent is still pending (blocks submission)
  for (const c of pickFor(platformReq, 5)) mkApp(c, platformReq, r.pick(["Sourced", "Screened", "Submitted", "Rejected"]), r.int(2, 12), { reason: "Missing must-have criteria" });
  const jordanApp = mkApp(jordan, platformReq, "Screened", 3, { scenario: "jordan" });
  jordanApp.shortlisted = true;
  const marcusApp = mkApp(marcusDoyle, platformReq, "Screened", 9);
  void marcusApp;

  // Isla: interviewed for the payments EM role; Leo's feedback is overdue
  for (const c of pickFor(emReq, 4)) mkApp(c, emReq, r.pick(["Screened", "Submitted", "Rejected"]), r.int(3, 14), { reason: "Client declined after review" });
  const islaApp = mkApp(isla, emReq, "Submitted", 9, { scenario: "feedback" });
  islaApp.stage = "Interview";
  islaApp.stageSince = ago(5);
  const islaSub = submissions.find((s) => s.applicationId === islaApp.id)!;
  Object.assign(islaSub, { clientDecision: "Interview requested", decidedAt: ago(6), decidedBy: rachel.id });
  events.push({ ...rec(ago(5)), applicationId: islaApp.id, candidateId: isla.id, requisitionId: emReq.id, from: "Submitted", to: "Interview", at: ago(5), by: sofia.id, note: "" });
  const islaStart = new Date(ago(4));
  islaStart.setHours(14, 0, 0, 0);
  const islaIv: Interview = { ...rec(ago(5)), ref: `INT-${ivNo++}`, applicationId: islaApp.id, candidateId: isla.id, requisitionId: emReq.id, round: "Technical leadership interview", format: "On-site", interviewerIds: [leo.id, maya.id], start: islaStart.toISOString(), durationMin: 90, status: "Completed", candidateSlots: [], proposedSlotIds: [], location: "Corvane Systems, 4th floor, Manchester", remindersSent: 2, rescheduledFrom: null, createdBy: sofia.id };
  interviews.push(islaIv);
  feedback.push({ ...rec(islaStart.toISOString()), interviewId: islaIv.id, applicationId: islaApp.id, reviewerId: maya.id, dueAt: new Date(islaStart.getTime() + 48 * 3_600_000).toISOString(), submittedAt: new Date(islaStart.getTime() + 20 * 3_600_000).toISOString(), ratings: { "Technical depth": 4, "Problem solving": 3, Communication: 4, Collaboration: 4, "Role motivation": 4 }, recommendation: "Yes", strengths: "Excellent people leadership examples; strong payments domain knowledge.", concerns: "Wants to check depth on our event-driven architecture." });
  feedback.push({ ...rec(islaStart.toISOString()), interviewId: islaIv.id, applicationId: islaApp.id, reviewerId: leo.id, dueAt: new Date(islaStart.getTime() + 48 * 3_600_000).toISOString(), submittedAt: null, ratings: {}, recommendation: null, strengths: "", concerns: "" });

  // Ravi: offer above the salary band waiting for director approval
  for (const c of pickFor(whReq, 4)) mkApp(c, whReq, r.pick(["Screened", "Submitted", "Rejected"]), r.int(3, 14), { reason: "Location or work-mode mismatch" });
  const raviApp = mkApp(ravi, whReq, "Interview", 3, { scenario: "offer" });
  for (const iv of interviews.filter((i) => i.applicationId === raviApp.id)) {
    iv.status = "Completed";
    iv.start = ago(4);
    iv.interviewerIds = [owen.id, haldenInterviewer.id];
  }
  feedback.splice(0, feedback.length, ...feedback.filter((f) => f.applicationId !== raviApp.id));
  const raviIv = interviews.find((i) => i.applicationId === raviApp.id)!;
  for (const uid of [owen.id, haldenInterviewer.id]) feedback.push({ ...rec(ago(3)), interviewId: raviIv.id, applicationId: raviApp.id, reviewerId: uid, dueAt: ago(2), submittedAt: ago(3, -4), ratings: { "Technical depth": 4, "Problem solving": 4, Communication: 3, Collaboration: 4, "Role motivation": 4 }, recommendation: "Strong yes", strengths: "Proven multi-shift leadership and a strong safety record.", concerns: "Salary expectation above the band." });
  raviApp.stage = "Offer";
  raviApp.stageSince = ago(1);
  events.push({ ...rec(ago(1)), applicationId: raviApp.id, candidateId: ravi.id, requisitionId: whReq.id, from: "Interview", to: "Offer", at: ago(1), by: daniel.id, note: "" });
  offers.push({ ...rec(ago(1)), ref: `OFF-${offNo++}`, applicationId: raviApp.id, candidateId: ravi.id, requisitionId: whReq.id, baseSalary: 66000, bonusPct: 10, startDate: isoDate(addDays(now, 35)), status: "Draft", extendedAt: null, respondBy: null, decidedAt: null, notes: "Candidate expects £68k; client agreed £66k subject to approval (band max £62k)." });

  // Some interviews awaiting availability / proposed (scheduling queue)
  const toSchedule = applications.filter((a) => a.stage === "Submitted" && !a.scenario).slice(0, 5);
  toSchedule.forEach((a, i) => {
    const req = requisitions.find((q) => q.id === a.requisitionId)!;
    const sub = submissions.find((s) => s.applicationId === a.id);
    if (sub) Object.assign(sub, { clientDecision: "Interview requested", decidedAt: ago(i + 1), decidedBy: hmUser(req)?.id ?? null });
    const ivs = interviewersFor(req);
    const ids = ivs.length ? ivs.map((u) => u.id).slice(0, 2) : hmUser(req) ? [hmUser(req)!.id] : [];
    const created = ago(i < 2 ? 3 + i : 1);
    const iv: Interview = { ...rec(created), ref: `INT-${ivNo++}`, applicationId: a.id, candidateId: a.candidateId, requisitionId: a.requisitionId, round: "First interview", format: "Video", interviewerIds: ids, start: null, durationMin: 60, status: i < 3 ? "Awaiting availability" : "Proposed", candidateSlots: [], proposedSlotIds: [], location: "Video call", remindersSent: 0, rescheduledFrom: null, createdBy: req.recruiterId };
    if (iv.status === "Proposed") iv.proposedSlotIds = commonSlots(ids, interviews, now, { limit: 3 }).map((s) => s.id);
    interviews.push(iv);
  });
  // Cancelled & no-show for realism
  const doneIvs = interviews.filter((i) => i.status === "Completed");
  if (doneIvs[3]) doneIvs[3].status = "No-show";
  if (doneIvs[6]) {
    const c = { ...doneIvs[6], ...rec(doneIvs[6].createdAt), ref: `INT-${ivNo++}`, status: "Cancelled" as const, rescheduledFrom: null };
    interviews.push(c);
  }

  // Jordan's portal: one more application (talent pool rediscovery) at Sourced, plus availability for a future interview
  const lumenData = requisitions.find((q) => q.clientId === lumen.id && q.title === "Data Engineer" && q.status === "Open");
  if (lumenData) mkApp(jordan, lumenData, "Sourced", 2);

  /* ── Tasks ── */
  const mkTask = (t: Partial<RecruitTask> & Pick<RecruitTask, "kind" | "title">, dueInHours: number) => tasks.push({ ...rec(ago(r.int(0, 4))), ref: `TSK-${taskNo++}`, assigneeId: sofia.id, candidateId: null, requisitionId: null, applicationId: null, interviewId: null, dueAt: new Date(now.getTime() + dueInHours * 3_600_000).toISOString(), status: "Open", priority: "Normal", source: "Staff", completedAt: null, ...t });
  for (const iv of interviews.filter((i) => i.status === "Awaiting availability" || i.status === "Proposed")) {
    const req = requisitions.find((q) => q.id === iv.requisitionId)!;
    const c = candidates.find((x) => x.id === iv.candidateId)!;
    mkTask({ kind: "Schedule interview", title: `Schedule ${iv.round.toLowerCase()} — ${c.firstName} ${c.lastName}`, assigneeId: req.recruiterId, candidateId: c.id, requisitionId: req.id, applicationId: iv.applicationId, interviewId: iv.id, priority: "High", source: "System" }, r.int(-20, 30));
  }
  for (const a of applications.filter((x) => x.stage === "Screened").slice(0, 8)) {
    const c = candidates.find((x) => x.id === a.candidateId)!;
    const req = requisitions.find((q) => q.id === a.requisitionId)!;
    mkTask({ kind: "Candidate follow-up", title: `Screening call follow-up — ${c.firstName} ${c.lastName}`, assigneeId: req.recruiterId, candidateId: c.id, requisitionId: req.id, applicationId: a.id }, r.int(-30, 48));
  }
  for (const req of requisitions.filter((q) => q.status === "Open").slice(0, 6)) mkTask({ kind: "Client update", title: `Weekly update to ${clients.find((c) => c.id === req.clientId)?.name} — ${req.title}`, assigneeId: req.recruiterId, requisitionId: req.id, priority: "Normal" }, r.int(4, 72));
  mkTask({ kind: "Sourcing", title: "Build a longlist for Clinical Lead Nurse (Leeds)", assigneeId: sourcer.id, requisitionId: requisitions.find((q) => q.title === "Clinical Lead Nurse" && q.status === "Open")?.id ?? null, priority: "Urgent" }, 20);
  mkTask({ kind: "Sourcing", title: "Talent pool search: Kubernetes engineers, Manchester", assigneeId: sourcer.id, requisitionId: platformReq.id }, 30);
  for (const p of placements.filter((x) => x.status === "Starting")) mkTask({ kind: "Onboarding", title: `Pre-start check-in — ${candidates.find((c) => c.id === p.candidateId)?.firstName}`, assigneeId: p.recruiterId, candidateId: p.candidateId, requisitionId: p.requisitionId }, r.int(24, 120));
  // a few done tasks
  tasks.slice(0, 4).forEach((t) => Object.assign(t, { status: "Done", completedAt: ago(0, r.int(1, 8)) }));
  tasks.forEach((t) => t.status === "Done" || void 0);

  /* ── Communications (general) ── */
  for (let i = 0; i < 40; i++) {
    const c = r.pick(candidates);
    const out = r.chance(0.6);
    comm({ channel: r.pick(["Email", "Email", "SMS", "Portal"]), direction: out ? "Outbound" : "Inbound", to: out ? c.email : "", subject: out ? r.pick(["Quick catch-up on your search", "New role that fits your experience", "Availability for a call this week?", "Your profile — next steps"]) : r.pick(["Re: Availability for a call", "Re: New role", "Updated CV attached", "Question about the interview"]), body: out ? "Hi — would you have 15 minutes this week to talk about a role?" : "Thanks for getting in touch — yes, happy to talk.", candidateId: c.id, clientId: null, requisitionId: null, status: out ? r.pick(["Delivered", "Read"]) : "Read", by: out ? (c.ownerId ?? sofia.id) : null, template: out ? "outreach" : null }, ago(r.int(0, 20), r.int(0, 20)));
  }

  /* ── Daily stats (30 days) ── */
  const dailyStats: DailyStat[] = [];
  for (let d = 30; d >= 1; d--) {
    const date = isoDate(new Date(ago(d)));
    const dow = new Date(ago(d)).getDay();
    const weekend = dow === 0 || dow === 6;
    dailyStats.push({ date, openReqs: 19 + Math.round(Math.sin(d / 5) * 2) + (d > 20 ? -1 : 1), newCandidates: weekend ? r.int(0, 2) : r.int(3, 9), submissions: weekend ? 0 : r.int(1, 5), interviews: weekend ? 0 : r.int(1, 4), offers: weekend ? 0 : r.chance(0.25) ? 1 : 0, placements: weekend ? 0 : r.chance(0.12) ? 1 : 0, avgResponseHrs: Math.round((weekend ? r.int(14, 30) : r.int(4, 13)) * 10) / 10 });
  }

  /* ── AI history ── */
  const aiRuns: AiRun[] = [];
  const run = (agent: AiRun["agent"], actor: User, prompt: string, answer: string, kind: AiRun["kind"], approval: AiRun["approval"], days: number, tools: string[], feedbackV: AiRun["feedback"] = null) => {
    const tokensIn = r.int(1800, 5200);
    const tokensOut = r.int(250, 900);
    aiRuns.push({ ...rec(ago(days, r.int(1, 9))), traceId: `tr_${uuid(r).slice(0, 12).replace(/-/g, "")}`, agent, actorId: actor.id, prompt, output: { answer, confidence: "high", citations: [], handoff: { needed: false, to: null, reason: null } }, mode: "live", model: "claude-opus-5-5", latencyMs: r.int(2600, 7800), tokensIn, tokensOut, costUsd: Math.round(((tokensIn * 4 + tokensOut * 20) / 1_000_000) * 10000) / 10000, validation: r.chance(0.9) ? "passed" : "repaired", kind, approval, feedback: feedbackV, error: null, tools });
  };
  run("intake", sofia, "Parse CV: Priyanka_Sharma_CV.txt", "Extracted 14 fields; 2 below 70% confidence flagged for review.", "suggestion", null, 6, ["read_cv_text", "skills_taxonomy"], "up");
  run("match", sofia, "Why is this candidate ranked first?", "Meets all 4 must-haves with direct evidence; salary within budget.", "suggestion", null, 5, ["get_requisition_criteria", "get_candidate_profile", "compute_match"], "up");
  run("brief", rachel, "Create criteria from the Frontend brief", "Proposed 4 must-have and 3 preferred criteria.", "awaiting-approval", "approved", 12, ["skills_taxonomy", "protected_attribute_filter"]);
  run("interview", daniel, "Draft an invite for the warehouse interview", "Drafted invitation with three mutually free slots.", "awaiting-approval", "approved", 4, ["get_interviewer_calendars", "get_candidate_availability"]);
  run("copilot", daniel, "Summarise this candidate's history", "Two applications, one interview, responds within a day.", "suggestion", null, 3, ["get_candidate_timeline", "get_consents"]);
  run("copilot", sofia, "Draft this week's update for Corvane Systems", "Drafted a client update covering 3 roles.", "draft", "approved", 7, ["get_client_pipeline", "get_consents"], "up");
  run("pipeline", director, "Where is the pipeline stuck this week?", "Feedback is the slowest stage; 2 recommended actions.", "awaiting-approval", "approved", 8, ["get_stage_ageing", "get_recruiter_load", "list_verified_actions"]);
  run("pipeline", director, "Should we rebalance workload?", "Recommended moving one role from Daniel Okafor to Hannah Lee.", "awaiting-approval", "dismissed", 2, ["get_stage_ageing", "get_recruiter_load", "list_verified_actions"], "down");
  run("match", hannah, "Compare the top two candidates", "Both meet all must-haves; the first has the NMC PIN and more governance evidence.", "suggestion", null, 9, ["get_requisition_criteria", "get_candidate_profile", "compute_match"]);
  run("intake", tom, "Parse CV: Lewis_Gallagher_CV.md", "Extracted 13 fields; salary not stated.", "suggestion", null, 10, ["read_cv_text", "skills_taxonomy"], "up");

  /* ── Audit (recent) ── */
  const audit: AuditEvent[] = [];
  const log = (actor: User | null, action: string, entity: string, detail: string, days: number) => audit.push({ ...rec(ago(days, r.int(0, 10))), actorId: actor?.id ?? null, action, entity, entityId: null, detail });
  log(sofia, "submission.create", "submission", "Submitted a candidate to Corvane Systems", 6);
  log(rachel, "submission.review", "submission", "Requested an interview", 6);
  log(daniel, "offer.create", "offer", "Draft offer for Warehouse Operations Manager", 1);
  log(maya, "feedback.submit", "feedback_form", "Feedback submitted (Yes)", 3);
  log(director, "ai.approved", "ai_run", "Pipeline recommendation approved", 8);
  log(leo, "access.denied", "permission", "Leo Brandt was blocked from fees.view", 11);
  log(admin, "settings.update", "settings", "Feedback SLA set to 48 hours", 20);
  audit.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // Final consistency: candidates with a representation consent that's not granted can't be beyond Screened (except closed apps)
  for (const a of applications) {
    if (["Submitted", "Interview", "Offer", "Placed"].includes(a.stage) && !canRepresent(consents, a.candidateId, now)) {
      const k = consents.find((x) => x.candidateId === a.candidateId && x.purpose === "Representation to clients");
      if (k) Object.assign(k, { status: "Granted", grantedAt: ago(60), expiresAt: isoDate(addDays(ago(60), 365)), withdrawnAt: null });
    }
  }

  return {
    version: STATE_VERSION,
    workspaceId: ws,
    seededAt: now.toISOString(),
    settings: { ...DEFAULT_SETTINGS },
    users,
    clients,
    contacts,
    requisitions,
    candidates,
    cvs,
    consents,
    applications,
    matches,
    submissions,
    events: events.sort((a, b) => b.at.localeCompare(a.at)),
    interviews,
    feedback,
    offers,
    placements,
    communications: communications.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    tasks,
    aiRuns: aiRuns.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    audit,
    dailyStats,
  };
}
