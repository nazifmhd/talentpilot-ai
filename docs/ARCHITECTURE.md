# Architecture

```
Browser (one workspace per browser)                   Server (Vercel)
┌───────────────────────────────────────────────┐    ┌──────────────────────────────┐
│ Next.js App Router pages                      │    │ POST /api/ai                 │
│  /            sign-in (recent accounts, email)│    │  • zod body validation       │
│  /console/*   agency & client console         │    │  • per-IP rate limit         │
│               (RBAC nav + route guard)        │    │  • Claude Opus 5.5 via SDK   │
│  /portal      candidate portal (mobile)       │    │    structured output (zod)   │
│                                               │    │    server-side fallbacks     │
│ Store actions = the API layer                 │    │  • rules-engine fallback     │
│  • authorize(permission) on every call        │    │ GET /api/ai → {live, model}  │
│  • deterministic rules (src/lib/rules.ts)     │    │ GET /api/health              │
│  • audit event per change + blocked attempts  │    └──────────────────────────────┘
│  • persisted to localStorage (zustand)        │               ▲
│                                               │               │ question + permitted
│ AI client: builds per-agent context,          │───────────────┘ sources + rule-computed
│  records run + trace, enforces contract       │                 context
└───────────────────────────────────────────────┘
```

## Layers

| Layer | Files | Responsibility |
|---|---|---|
| Domain model | `src/lib/types.ts` | Entities with `id`, `workspaceId`, `createdAt`, `updatedAt`, `deletedAt`. See the list below. |
| Seed | `src/lib/seed.ts` | Deterministic dataset (`SEED = 20261215`). All times are relative to now, so the pipeline always looks current. |
| Rules | `src/lib/rules.ts` | See the list below. |
| Permissions | `src/lib/rbac.ts` | Permission matrix for 7 roles; landing page per role; `PermissionError` |
| Store / API | `src/lib/store.ts` | Every mutation runs authorize → rules → write → audit → simulated notification. Blocked permissions log `access.denied`; rule blocks log `rule.blocked`. |
| Metrics | `src/lib/metrics.ts` | Live pipeline metrics and the six blueprint KPIs |
| AI contracts | `src/lib/ai/agents.ts` | Each agent's purpose, permitted data, tools, never-list, failure behaviour, hand-off and approval; Zod schemas; system prompts |
| AI runtime | `src/lib/ai/client.ts`, `src/lib/ai/shared.ts`, `src/app/api/ai/route.ts` | Context building, the rules-engine answerer, output guards (`toOutput`), trace recording |
| UI | `src/components/*`, `src/app/*` | Design system, SVG charts, console shell, recruitment components (kanban, match breakdown, modals), assistant, guided tour |

The domain model covers:

- users, clients and contacts
- requisitions with criteria and history
- candidates with skills and evidence, CV documents and consents
- applications, matches and client submissions
- interviews, feedback forms, offers and placements
- tasks, messages and client reports
- audit events and AI runs

The rules module covers:

- **CV parsing:** skill and certification canonicalisation, role and years extraction, confidence per field.
- **Duplicates:** detection by email, phone and name.
- **Matching:** per-criterion scoring with evidence and weighting, and ranking.
- **Consent:** checks by purpose and expiry.
- **Stage gates (`canMove`):**
  - consent before submission
  - client review before interview
  - feedback before offer
  - an offer before placement
- **Fees and offers:** placement fee and guarantee end; over-band offer detection.
- **Interviews:** busy and common-slot calculation; feedback SLA.
- **Briefs:** protected-characteristic detection and brief parsing.
- **Pipeline health:** recruiter load and workload balance; pipeline analysis with verified actions.
- **Client visibility:** clients see only their own jobs and only the candidates submitted to them.

## Blueprint workflow → implementation

| Step | Where |
|---|---|
| Client raises a requisition | `/console/jobs/new`. `runAgent("brief")` structures the brief and removes protected criteria, then `createRequisition`. |
| Recruiter accepts the intake | Job overview → `acceptRequisition`, with the fee and guarantee from the client's terms |
| CV intake | `/console/candidates/import`. `runAgent("intake")` extracts the profile, the recruiter corrects fields (counted for the CV correction rate), `findDuplicate` runs, consent is recorded, then `importCandidate`. |
| Explainable matching | The Matches tab uses `rankCandidates` and `matchCandidate` with adjustable weights. The Match Explainer explains the engine's result and never changes it. Blind matching hides names. |
| Shortlist and submit | Kanban → `moveStage`, gated by `canMove`. Submission requires representation consent and records a client submission. |
| Client review | The hiring manager sees only submitted candidates and requests an interview or declines with a reason. |
| Interview scheduling | `commonSlots` over interviewer calendars → the Interview Coordinator drafts the invitation → approval → `createInterview`. The candidate picks a time in the portal, or the recruiter confirms one. |
| Feedback | Structured competency form with a recommendation; overdue after the SLA set in settings |
| Offer and placement | `createOffer`. Over the band needs director approval (`approveOfferException`). Acceptance creates a placement with fee, guarantee end, onboarding checklist and invoice status. |
| Client report | The Recruiter Copilot drafts the weekly update, naming only candidates the client has received. The recruiter edits and approves before sending. |
| Pipeline review | The Pipeline Analyst over `pipelineAnalysis`. It picks from verified actions (feedback chases, stalled candidates, overloaded recruiters), which apply on approval. |

## AI request lifecycle

1. The UI calls `runAgent(agent, question, opts)`.
2. `buildRequest` collects only what that agent may see:
   - **intake:** the CV text only
   - **brief:** the brief text and the competency list
   - **match:** one candidate's profile and the engine's breakdown
   - **interview:** interviewer free slots for the round
   - **copilot:** one candidate's messages and consent, or one client's shareable pipeline plus the names the client must not see
   - **pipeline:** aggregate metrics and verified actions
3. `/api/ai` validates the body and checks the rate limit. It then calls Claude with a cached system prompt and a Zod output format, with server-side fallbacks enabled.
4. The route falls back to the rules-engine answerer if no key is set, the request is refused or times out, the output fails to parse, or a network error occurs.
5. `toOutput` enforces each contract, and any change marks the run as `repaired`:
   - **intake:** drops extracted values that aren't in the CV and skills without evidence
   - **brief:** removes protected criteria and caps weights
   - **match:** overwrites the score with the engine's and forces a hand-off for protected or decision questions
   - **interview:** keeps only calendar slot IDs and rewrites times from the calendar
   - **copilot:** replaces names the client hasn't been sent and blocks client drafts after consent is withdrawn
   - **pipeline:** keeps only verified actions
6. The run is stored with its trace, tokens, cost and kind (*suggestion*, *draft* or *awaiting approval*).
7. Approval actions are permission-checked and audited.

## Safety

- **People decide.** Shortlisting, submissions, rejections, offers and placements are always done by people. AI drafts and recommendations take effect only after approval.
- **Fair criteria.** Protected characteristics are never used as matching criteria, in briefs or in the explainer. Employment gaps are excluded too. Blind matching can hide names.
- **Consent.** A profile can't be submitted to a client without current representation consent. Candidates control consent in the portal, and withdrawal takes effect immediately.
- **Least privilege.**
  - Clients see only their own jobs and the candidates submitted to them.
  - Interviewers can't see commercials.
  - Candidates see only their own applications and messages.
- **Simulated integrations.** Email, SMS and calendar invitations are recorded in the message log; nothing is sent externally.
- **Security headers.** The app sets a strict CSP (`connect-src 'self'`), `frame-ancestors 'none'` and `noindex`.

## Production path

- **API.** Replace the browser store with API endpoints, keeping the action signatures:
  - auth
  - CRUD
  - workflow commands
  - AI run and feedback
  - admin audit
  - workspace restore
  - health
- **Data and identity.** Use Postgres with row-level security on `workspaceId` and on client scoping, and SSO for agency staff.
- **Files.** Store CVs in object storage, with PDF and Word text extraction feeding the same CV Intake contract.
- **Integrations.**
  - Microsoft 365 and Google calendars for free/busy, behind the existing slot interface
  - job board and career-site feeds for inbound applications
  - e-signature for offers
  - the finance system for placement invoices
- **Retention.** Consent renewal reminders and scheduled deletion according to the agency's retention policy.
