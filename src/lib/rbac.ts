import type { Role, User } from "./types";

export type Permission =
  | "dashboard.view"
  | "clients.view"
  | "clients.manage"
  | "fees.view"
  | "jobs.view"
  | "jobs.create"
  | "jobs.approve"
  | "jobs.manage"
  | "candidates.view"
  | "candidates.create"
  | "candidates.edit"
  | "pipeline.add"
  | "pipeline.advance"
  | "pipeline.reject"
  | "submissions.create"
  | "submissions.review"
  | "interviews.view"
  | "interviews.schedule"
  | "feedback.submit"
  | "offers.view"
  | "offers.manage"
  | "offers.approve_exception"
  | "placements.view"
  | "placements.manage"
  | "talentpool.search"
  | "tasks.view"
  | "analytics.view"
  | "reports.client"
  | "comms.view"
  | "audit.view"
  | "ai.runs.view"
  | "ai.approve"
  | "settings.manage"
  | "workspace.reset"
  | "portal.use";

const AGENCY: Role[] = ["admin", "director", "recruiter", "sourcer"];

export const MATRIX: Record<Permission, Role[]> = {
  "dashboard.view": AGENCY,
  "clients.view": ["admin", "director", "recruiter"],
  "clients.manage": ["director", "recruiter"],
  "fees.view": ["admin", "director", "recruiter"],
  "jobs.view": ["admin", "director", "recruiter", "sourcer", "client"],
  "jobs.create": ["director", "recruiter", "client"],
  "jobs.approve": ["director", "recruiter"],
  "jobs.manage": ["director", "recruiter"],
  "candidates.view": ["director", "recruiter", "sourcer"],
  "candidates.create": ["recruiter", "sourcer"],
  "candidates.edit": ["recruiter", "sourcer"],
  "pipeline.add": ["recruiter", "sourcer"],
  "pipeline.advance": ["recruiter"],
  "pipeline.reject": ["recruiter"],
  "submissions.create": ["recruiter"],
  "submissions.review": ["client"],
  "interviews.view": ["director", "recruiter", "client", "interviewer"],
  "interviews.schedule": ["recruiter"],
  "feedback.submit": ["interviewer", "client"],
  "offers.view": ["director", "recruiter", "client"],
  "offers.manage": ["recruiter"],
  "offers.approve_exception": ["director"],
  "placements.view": ["admin", "director", "recruiter"],
  "placements.manage": ["director", "recruiter"],
  "talentpool.search": ["director", "recruiter", "sourcer"],
  "tasks.view": ["director", "recruiter", "sourcer"],
  "analytics.view": ["admin", "director", "recruiter"],
  "reports.client": ["director", "recruiter", "client"],
  "comms.view": ["director", "recruiter", "sourcer"],
  "audit.view": ["admin", "director"],
  "ai.runs.view": ["admin", "director"],
  "ai.approve": ["director", "recruiter", "sourcer", "client"],
  "settings.manage": ["admin"],
  "workspace.reset": ["admin"],
  "portal.use": ["candidate"],
};

export function can(user: Pick<User, "role"> | null | undefined, perm: Permission): boolean {
  return Boolean(user && MATRIX[perm].includes(user.role));
}

export class PermissionError extends Error {
  constructor(public perm: Permission) {
    super(`Permission denied: ${perm}`);
    this.name = "PermissionError";
  }
}

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Agency administrator",
  director: "Recruitment director",
  recruiter: "Recruiter",
  sourcer: "Sourcing specialist",
  client: "Hiring manager",
  interviewer: "Interviewer",
  candidate: "Candidate",
};

export const ROLE_HOME: Record<Role, string> = {
  admin: "/console",
  director: "/console",
  recruiter: "/console/jobs",
  sourcer: "/console/talent-pool",
  client: "/console/jobs",
  interviewer: "/console/interviews",
  candidate: "/portal",
};

export const PERM_GROUPS: { label: string; perms: Permission[] }[] = [
  { label: "Clients & jobs", perms: ["clients.view", "clients.manage", "fees.view", "jobs.view", "jobs.create", "jobs.approve", "jobs.manage"] },
  { label: "Candidates & pipeline", perms: ["candidates.view", "candidates.create", "candidates.edit", "talentpool.search", "pipeline.add", "pipeline.advance", "pipeline.reject", "submissions.create", "submissions.review"] },
  { label: "Interviews & offers", perms: ["interviews.view", "interviews.schedule", "feedback.submit", "offers.view", "offers.manage", "offers.approve_exception", "placements.view", "placements.manage"] },
  { label: "Oversight", perms: ["dashboard.view", "tasks.view", "analytics.view", "reports.client", "comms.view", "audit.view", "ai.runs.view", "ai.approve", "settings.manage", "workspace.reset", "portal.use"] },
];
