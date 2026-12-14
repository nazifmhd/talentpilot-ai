// End-to-end service-layer test of the main workflow through the real store
// actions (authorisation → rules → audit), with each role signed in in turn.

import { test } from "node:test";
import assert from "node:assert/strict";
import { attempt, useStore } from "../src/lib/store";
import { commonSlots, parseBrief, parseCv } from "../src/lib/rules";
import { SAMPLE_BRIEF, SAMPLE_CVS } from "../src/lib/samples";
import type { WorkMode } from "../src/lib/types";

const st = () => useStore.getState();
const as = (name: string) => st().signIn(st().users.find((u) => u.name === name)!.id);
const audited = (action: string) => st().audit.some((a) => a.action === action);

test("brief → intake → match → submit → interview → feedback → offer → report", () => {
  st().reset();
  // 1. Hiring manager raises the job order
  as("Rachel Kim");
  const b = parseBrief(SAMPLE_BRIEF);
  const reqId = st().createRequisition({ clientId: "", title: b.title, department: "Payments", location: b.location, workMode: b.workMode, employment: "Permanent", openings: 1, salaryMin: b.salaryMin, salaryMax: b.salaryMax, priority: "High", brief: SAMPLE_BRIEF, criteria: b.criteria, targetFillDate: null });
  let req = st().requisitions.find((r) => r.id === reqId)!;
  assert.equal(req.status, "Intake");
  assert.equal(req.scenario, "primary");
  // Hiring managers can't import candidates
  assert.equal(attempt(() => st().importCandidate({} as never)).ok, false);
  assert.ok(audited("access.denied"));

  // 2. Recruiter accepts and imports three CVs
  as("Sofia Marin");
  st().acceptRequisition(reqId, st().userId!);
  req = st().requisitions.find((r) => r.id === reqId)!;
  assert.equal(req.status, "Open");
  for (const key of ["amara", "ben", "chloe"]) {
    const cv = SAMPLE_CVS.find((c) => c.key === key)!;
    const p = parseCv(cv.text);
    const [firstName, ...rest] = p.fullName.value.split(" ");
    st().importCandidate({ firstName, lastName: rest.join(" "), email: p.email.value, phone: p.phone.value, location: p.location.value, headline: p.headline.value, currentEmployer: p.currentEmployer.value, yearsExperience: p.yearsExperience.value, skills: p.skills.map(({ name, years, evidence }) => ({ name, years, evidence })), certifications: p.certifications.value, education: p.education.value, workPreference: p.workPreference.value as WorkMode, willingToRelocate: false, salaryExpectation: p.salaryExpectation.value, noticeWeeks: p.noticeWeeks.value, source: "LinkedIn", cv: { fileName: cv.fileName, text: cv.text, parsedBy: "rules", fieldsTotal: 12, fieldsCorrected: key === "ben" ? 1 : 0 }, consent: { representation: true, talentPool: true, via: "Recruiter call (recorded)" }, requisitionId: reqId });
  }
  const apps = st().applications.filter((a) => a.requisitionId === reqId);
  assert.equal(apps.length, 3);
  assert.ok(audited("cv.corrected"));

  // The duplicate CV is caught
  const d = parseCv(SAMPLE_CVS.find((c) => c.key === "duplicate")!.text);
  const dupe = attempt(() => st().importCandidate({ firstName: "Marcus", lastName: "Doyle", email: d.email.value, phone: d.phone.value, location: "", headline: "", currentEmployer: "", yearsExperience: 0, skills: [], certifications: [], education: "", workPreference: "Remote", willingToRelocate: false, salaryExpectation: 0, noticeWeeks: 0, source: "Job board", cv: null, consent: { representation: false, talentPool: false, via: "Application form" } }));
  assert.equal(dupe.ok, false);
  assert.ok(audited("candidate.duplicate_detected"));

  // 3. Match and submit Amara
  const amara = st().candidates.find((c) => c.firstName === "Amara")!;
  const app = apps.find((a) => a.candidateId === amara.id)!;
  assert.ok(st().recordMatch(app.id, {}) >= 70);
  assert.equal(attempt(() => st().submitToClient(app.id, "Strong payments engineer with Go and Kafka.")).ok, false, "must be screened first");
  st().moveStage(app.id, "Screened");
  assert.equal(attempt(() => st().moveStage(app.id, "Submitted")).ok, false, "submission goes through the submit action");
  st().submitToClient(app.id, "Strong payments engineer with Go, Kafka and Kubernetes in production.");

  // 4. Hiring manager requests an interview
  as("Rachel Kim");
  const sub = st().submissions.find((x) => x.applicationId === app.id)!;
  st().reviewSubmission(sub.id, "Interview requested", "Keen to meet");
  assert.equal(st().applications.find((a) => a.id === app.id)!.stage, "Interview");

  // 5. Recruiter schedules from free slots
  as("Sofia Marin");
  const leo = st().users.find((u) => u.name === "Leo Brandt")!;
  const slots = commonSlots([leo.id], st().interviews, new Date(), { limit: 3 });
  const ivId = st().createInterview({ applicationId: app.id, round: "First interview", format: "Video", interviewerIds: [leo.id], durationMin: 60, slotIds: slots.map((x) => x.id), subject: "Interview", body: "Times" });
  st().confirmSlot(ivId, slots[0].id);
  assert.equal(st().interviews.find((i) => i.id === ivId)!.status, "Scheduled");
  assert.equal(attempt(() => st().createOffer(app.id, { baseSalary: 95000, bonusPct: 10, startDate: "2027-03-01", notes: "" })).ok, false, "no offer without feedback");

  // 6. Interviewer submits feedback
  as("Leo Brandt");
  const ratings = Object.fromEntries(st().settings.competencies.map((c) => [c, 3]));
  assert.equal(attempt(() => st().submitFeedback(ivId, { ratings, recommendation: "Yes", strengths: "", concerns: "" })).ok, false, "evidence required");
  st().submitFeedback(ivId, { ratings, recommendation: "Strong yes", strengths: "Deep Kafka knowledge", concerns: "Limited Terraform" });
  assert.equal(attempt(() => st().updateClientTerms(st().clients[0].id, { feePct: 10 })).ok, false);

  // 7. Offer within the band, then extend and accept
  as("Sofia Marin");
  const offId = st().createOffer(app.id, { baseSalary: 95000, bonusPct: 10, startDate: "2027-03-01", notes: "" });
  st().extendOffer(offId);
  st().recordOfferDecision(offId, true, "Accepted verbally");
  const pl = st().placements.find((p) => p.offerId === offId)!;
  assert.equal(pl.fee, Math.round((95000 * req.feePct) / 100));

  // 8. Weekly client report can't name unsubmitted candidates
  const ben = st().candidates.find((c) => c.firstName === "Ben" && c.lastName === "Hartley")!;
  assert.equal(attempt(() => st().sendClientReport(req.clientId, "Weekly update", `Also looking at ${ben.firstName} ${ben.lastName}.`)).ok, false);
  st().sendClientReport(req.clientId, "Weekly update", "Amara Osei accepted the offer — starting 1 March.");
  assert.ok(audited("report.client_sent"));
});

test("over-band offer needs a director; consent gate; portal choices", () => {
  st().reset();
  as("Sofia Marin");
  const ravi = st().offers.find((o) => o.baseSalary === 66000)!;
  assert.equal(attempt(() => st().extendOffer(ravi.id)).ok, false);
  assert.equal(attempt(() => st().approveOfferException(ravi.id, "Budget confirmed")).ok, false);
  as("Marcus Hale");
  st().approveOfferException(ravi.id, "Client confirmed budget flexibility");
  as("Sofia Marin");
  st().extendOffer(ravi.id);
  assert.equal(st().offers.find((o) => o.id === ravi.id)!.status, "Extended");

  // Jordan: blocked, consents in the portal, then submitted
  const jordanReq = st().requisitions.find((r) => r.scenario === "jordan")!;
  const jordan = st().candidates.find((c) => c.firstName === "Jordan" && c.lastName === "Ellis")!;
  const app = st().applications.find((a) => a.candidateId === jordan.id && a.requisitionId === jordanReq.id)!;
  assert.equal(attempt(() => st().submitToClient(app.id, "Excellent platform engineer with deep Kubernetes.")).ok, false);
  assert.ok(st().audit.some((a) => a.action === "rule.blocked"));
  as("Jordan Ellis");
  st().setMyConsent("Representation to clients", true);
  assert.equal(attempt(() => st().submitToClient(app.id, "x".repeat(30))).ok, false, "candidates can't act as recruiters");
  as("Sofia Marin");
  st().submitToClient(app.id, "Excellent platform engineer with deep Kubernetes.");
  assert.ok(st().submissions.some((x) => x.applicationId === app.id));
});
