# TalentPilot AI — Recruitment & Staffing Workspace

TalentPilot AI is a recruitment workspace for agencies and in-house talent teams. It covers client job orders, CV intake, explainable matching, the hiring pipeline, interview coordination, offers and placements, the talent pool, and client reporting. Six AI agents extract, explain and draft. People make every hiring decision.

The app ships with a complete workspace for **Northbridge Talent Partners**, a recruitment agency, and its clients (Corvane Systems, Halden Logistics and others). The agency, its clients and every person, candidate and record in it are fictional. No real email, calendar, job board or ATS integrations are connected.

## Quick start

```bash
npm install
npm run build
npm start            # http://localhost:3200
```

`npm run dev` starts a dev server on the same port.

### Environment

| Variable | Required | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | No | Turns on live AI (Claude Opus 5.5). Without it, the agents answer through the built-in **rules engine**, which uses the same contracts, so the app works anywhere. |
| `AI_RATE_LIMIT` | No | AI requests per visitor per 10 minutes (default 30). |

For local use, copy `.env.example` to `.env.local`. On Vercel, add the key as a **Sensitive** environment variable. Only the server route `/api/ai` reads it; it is never sent to the browser.

## Accounts

The sign-in page lists recent accounts; one click signs you in. You can also enter any work email below with the password `TalentPilot2026`. Inside the app, **Switch account** (top right) moves between roles.

Every action checks permissions, so hidden buttons are not the only safeguard. Blocked attempts are written to the audit log.

| Account | Role | Lands on |
|---|---|---|
| Priya Shah | Agency administrator | Command board, settings, audit |
| Marcus Hale | Recruitment director | Command board |
| Sofia Marin | Senior recruiter, Technology | Jobs |
| Daniel Okafor, Hannah Lee, Tom Reyes | Recruiters | Jobs |
| Jonah Pierce | Sourcing specialist | Talent pool |
| Rachel Kim | Hiring manager, Corvane Systems (client) | Jobs (her company's only) |
| Leo Brandt, Maya Chen | Interviewers, Corvane Systems | Interviews |
| Jordan Ellis | Candidate | Candidate portal (`/portal`, mobile layout) |

Agency emails follow `first.last@northbridgetalent.co.uk`. Client emails use the client's domain, for example `leo.brandt@corvane.example.com`.

## Guided tour

Open **Guided tour** (bottom right). Each step ticks off from real records, and **Go** switches to the right account and opens the right screen. You can hide the tour in Settings.

1. **Brief to client report** (main workflow).
   - Rachel raises a job order. The Role Brief Assistant structures it and removes a discriminatory phrase.
   - Sofia accepts it, imports three CVs, corrects the extraction and records consent.
   - She explains a match, adjusts the weights, shortlists Amara Osei and submits her.
   - Rachel requests an interview. Sofia schedules it with the Interview Coordinator.
   - Leo submits feedback. Sofia prepares the offer and sends the weekly client report.
2. **Exceptions and safeguards.**
   - Submitting a candidate without consent is blocked. The candidate grants consent in the portal, and the same submission then goes through.
   - A duplicate CV is caught and merged.
   - The Match Explainer declines a question about age.
   - Marcus approves a Pipeline Analyst action and an over-band offer; only a director can approve the offer.
   - An interviewer is denied access to client commercials.
3. **Director's weekly review.** The command board, the KPI export, AI governance and the audit trail.

**Restore data:** Guided tour → *Restore starting data* (or Settings → System). This reseeds the browser's workspace from the deterministic seed. Each browser holds its own workspace.

## What's included

| Area | Highlights |
|---|---|
| Command board | Open roles, pipeline velocity by stage, jobs needing attention, hiring funnel, placement fees, recruiter workload, Pipeline Analyst |
| Jobs | Client job orders with structured criteria. Role Brief Assistant. Kanban pipeline with drag and drop, gated by stage rules. Ranked matches with adjustable weights. Activity history. Hold, close and reopen. |
| Candidates | Inbox and profile with consent, applications, CV and messages. CV import with confidence per field and correction tracking. Duplicate detection. Recruiter Copilot. |
| Interviews | Scheduling with the Interview Coordinator (free slots from interviewer calendars), candidate time selection, reminders, structured feedback with competency scores and an SLA |
| Offers & placements | Offers against the salary band, director approval above it, fee calculation, acceptance, placements with an onboarding checklist, guarantee period and invoice status |
| Talent pool | Search by skill, location and availability, with consent-aware recontact |
| Clients | Accounts, contacts, fee terms and guarantee periods |
| Client reports | Weekly update drafted by the Recruiter Copilot, edited and approved before sending; print view; history of sent reports |
| Analytics | The six blueprint KPIs (requisition-to-shortlist time, CV correction rate, shortlist-to-interview conversion, time to fill, candidate response time, workload balance), trends, CSV export |
| Governance | AI agent contracts and run traces, audit log with blocked attempts, role matrix, recruitment rules in settings |
| Candidate portal | Applications in plain language (the client is named only once the profile is submitted), interview time selection, consent controls, messages |

## AI agents

| Agent | Can | Never |
|---|---|---|
| CV Intake | Extract a structured profile with a confidence score per field and evidence for each skill | Keep values that aren't in the CV; infer protected characteristics |
| Role Brief Assistant | Turn a free-text brief into weighted must-have and nice-to-have criteria | Keep criteria based on age, gender, family status, nationality, health or other protected characteristics. These are removed and listed. |
| Candidate Match Explainer | Explain a score criterion by criterion with CV evidence; suggest interview probes | Change the score; answer questions about protected characteristics; make the hiring decision |
| Interview Coordinator | Propose free slots across interviewers and draft the invitation | Invent times (they always come from the calendar calculation); send without approval |
| Recruiter Copilot | Draft candidate messages and weekly client updates | Name candidates the client hasn't been sent; draft client submissions after consent is withdrawn |
| Pipeline Analyst | Summarise bottlenecks and recommend actions **from those the rules engine has verified**; apply on approval | Invent figures or actions |

Every run is schema-validated. When model output breaks an agent's contract, the guards correct it before display and the run is logged as *repaired*. Examples: an extracted value missing from the CV, a discriminatory criterion, a score that differs from the engine's, a time missing from the calendar, a candidate the client hasn't been sent. See [docs/EVALUATION.md](docs/EVALUATION.md) for the 151-case evaluation (at least 25 per agent, including adversarial cases).

## Tests

```bash
npm run typecheck
npm test             # rules, seed and workflow tests plus the 151-case agent evaluation (writes docs/EVALUATION.md)
npm run build && npm run test:e2e    # Playwright smoke tests (Edge); E2E_BASE_URL=https://… to test a deployment
```

Health check: `GET /api/health`.

## Deploy (Vercel)

1. Import the repository. The framework preset is Next.js, and no build settings need changing.
2. Optional: add `ANTHROPIC_API_KEY` as a Sensitive environment variable.
3. Add the custom domain (for example `talentpilot.<your-domain>`) under Settings → Domains, then create the CNAME record it shows.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design and how it maps to the blueprint's production architecture.
