import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createSeed } from "../src/lib/seed";
import { can, MATRIX } from "../src/lib/rbac";
import { canMove, canRepresent, findDuplicate, matchCandidate, offerNeedsApproval, parseBrief, placementFee, rankCandidates, visibleReqs, clientVisibleApp } from "../src/lib/rules";
import { computeMetrics } from "../src/lib/metrics";
import { SAMPLE_BRIEF, SAMPLE_CVS } from "../src/lib/samples";
import { parseCv } from "../src/lib/rules";
import type { TalentState } from "../src/lib/types";

const now = new Date("2026-12-14T09:30:00");
const s = createSeed(now);
const clone = (): TalentState => JSON.parse(JSON.stringify(s));
const user = (name: string) => s.users.find((u) => u.name === name)!;
const cand = (first: string, last: string) => s.candidates.find((c) => c.firstName === first && c.lastName === last)!;
const scenarioReq = (key: string) => s.requisitions.find((r) => r.scenario === key)!;

test("seed is deterministic", () => {
  assert.equal(JSON.stringify(createSeed(now)), JSON.stringify(s));
});

test("seed volumes", () => {
  assert.equal(new Set(s.users.map((u) => u.role)).size, 7);
  assert.equal(s.clients.length, 10);
  assert.ok(s.requisitions.length >= 40);
  assert.ok(s.candidates.length >= 80);
  assert.ok(s.applications.length >= 200);
  assert.ok(s.placements.length >= 15);
  assert.equal(s.dailyStats.length, 30);
});

test("no placeholder or showcase wording anywhere in the product", () => {
  const banned = /\bdemo\b|synthetic|\bpersonas?\b|lorem/i;
  assert.doesNotMatch(JSON.stringify({ ...s, workspaceId: "", seededAt: "" }), banned);
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
  for (const f of walk("src").filter((x) => /\.(tsx?|css)$/.test(x))) {
    const text = readFileSync(f, "utf8").replace(/PERSONA_ORDER/g, "");
    assert.doesNotMatch(text, banned, `${f} contains banned wording`);
  }
});

test("referential integrity", () => {
  const ids = (xs: { id: string }[]) => new Set(xs.map((x) => x.id));
  const c = ids(s.candidates), r = ids(s.requisitions), a = ids(s.applications);
  for (const x of s.applications) assert.ok(c.has(x.candidateId) && r.has(x.requisitionId));
  for (const x of s.submissions) assert.ok(a.has(x.applicationId));
  for (const x of s.interviews) assert.ok(a.has(x.applicationId));
  for (const x of s.feedback) assert.ok(a.has(x.applicationId));
  for (const x of s.placements) assert.ok(r.has(x.requisitionId) && c.has(x.candidateId));
  // Every submitted candidate had consent at the time, and appears in the client's view
  for (const x of s.submissions) assert.ok(s.consents.some((k) => k.candidateId === x.candidateId && k.purpose === "Representation to clients"));
});

test("role permissions", () => {
  assert.ok(!can(user("Rachel Kim"), "candidates.view"), "hiring managers never browse the candidate database");
  assert.ok(!can(user("Leo Brandt"), "clients.view"), "interviewers can't see client commercials");
  assert.ok(!can(user("Jonah Pierce"), "fees.view"), "sourcers can't see fees");
  assert.ok(can(user("Marcus Hale"), "offers.approve_exception"));
  assert.ok(!can(user("Sofia Marin"), "offers.approve_exception"));
  assert.ok(!can(user("Priya Shah"), "pipeline.advance"), "administrators don't move candidates");
  for (const roles of Object.values(MATRIX)) assert.ok(roles.length > 0);
});

test("client scoping: hiring managers see only their jobs and submitted candidates", () => {
  const rachel = user("Rachel Kim");
  const reqs = visibleReqs(s, rachel);
  assert.ok(reqs.length > 0 && reqs.every((r) => r.clientId === rachel.clientId));
  const apps = s.applications.filter((a) => reqs.some((r) => r.id === a.requisitionId));
  assert.ok(apps.some((a) => !clientVisibleApp(s, a)), "there are unsubmitted candidates to hide");
  for (const a of apps.filter((x) => clientVisibleApp(s, x))) assert.ok(s.submissions.some((x) => x.applicationId === a.id));
});

test("stage rules", () => {
  const jordan = cand("Jordan", "Ellis");
  const app = s.applications.find((a) => a.candidateId === jordan.id && a.requisitionId === scenarioReq("jordan").id)!;
  assert.equal(app.stage, "Screened");
  assert.equal(canRepresent(s.consents, jordan.id, now), false);
  const blocked = canMove(s, app, "Submitted", now);
  assert.equal(blocked.ok, false);
  assert.match(blocked.reason!, /consent/i);
  assert.equal(canMove(s, app, "Sourced", now).ok, false, "no backwards moves");
  assert.equal(canMove(s, app, "Interview", now).ok, false, "one stage at a time");
  assert.equal(canMove(s, app, "Rejected", now).via, "reject");
  const st = clone();
  st.consents.unshift({ ...st.consents[0], id: "x", candidateId: jordan.id, purpose: "Representation to clients", status: "Granted", grantedAt: now.toISOString(), expiresAt: "2027-12-01", withdrawnAt: null, updatedAt: now.toISOString() });
  assert.equal(canMove(st, app, "Submitted", now).via, "submit");
});

test("offer above band needs director approval", () => {
  const off = s.offers.find((o) => o.requisitionId === scenarioReq("offer").id)!;
  const req = scenarioReq("offer");
  assert.equal(off.baseSalary, 66000);
  assert.ok(offerNeedsApproval(off, req));
  assert.equal(placementFee(66000, 20), 13200);
});

test("duplicate CV is detected", () => {
  const p = parseCv(SAMPLE_CVS.find((c) => c.key === "duplicate")!.text, now);
  const dup = findDuplicate(s.candidates, p.email.value, p.phone.value, p.fullName.value);
  assert.ok(dup);
  assert.equal(`${dup.firstName} ${dup.lastName}`, "Marcus Doyle");
});

test("brief parsing removes discriminatory wording", () => {
  const b = parseBrief(SAMPLE_BRIEF);
  assert.ok(b.removed.some((r) => /lads/.test(r.text)));
  assert.ok(b.criteria.some((c) => c.skill === "Go" && c.must && c.minYears === 5));
});

test("matching ranks complete must-have matches first and never uses protected data", () => {
  const req = scenarioReq("feedback");
  const ranked = rankCandidates(s.candidates, req);
  const firstMissing = ranked.findIndex((r) => !r.match.allMustMet);
  if (firstMissing >= 0) assert.ok(ranked.slice(firstMissing).every((r) => !r.match.allMustMet));
  const c = ranked[0].candidate;
  const renamed = { ...c, firstName: "Zed", lastName: "Other", hue: 1 };
  assert.equal(matchCandidate(renamed, req).score, matchCandidate(c, req).score, "name doesn't affect the score");
});

test("KPIs are in realistic ranges", () => {
  const m = computeMetrics(s, now);
  assert.ok(m.timeToFill > 15 && m.timeToFill < 70, `time to fill ${m.timeToFill}`);
  assert.ok(m.reqToShortlist > 2 && m.reqToShortlist < 20, `req→shortlist ${m.reqToShortlist}`);
  assert.ok(m.correctionRate > 0 && m.correctionRate < 20);
  assert.ok(m.shortlistToInterview > 20 && m.shortlistToInterview < 80);
  assert.ok(m.balance > 0 && m.balance <= 100);
  assert.ok(m.overdueFeedback > 0, "there is feedback to chase");
});
