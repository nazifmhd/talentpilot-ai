import { expect, test, type Page } from "@playwright/test";

// End-to-end walk through the main workflow and the exception scenario, plus a
// visit to every page. Screenshots go to SHOTS_DIR when set (for visual review).

const SHOTS = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: Boolean(process.env.SHOTS_FULL) });
};
const errors: string[] = [];

async function as(page: Page, name: RegExp) {
  await page.goto("/");
  await page.getByRole("button", { name }).first().click();
  await page.waitForURL((u) => u.pathname !== "/");
}
async function ask(page: Page, question: string, scope: Page | ReturnType<Page["getByRole"]> = page) {
  const box = scope.getByRole("textbox", { name: /^Ask the / }).last();
  await box.fill(question);
  await box.press("Enter");
  await expect(scope.getByText(/^Rules engine$|^AI · /).last()).toBeVisible({ timeout: 60_000 });
}
const card = (page: Page, name: string) => page.locator("article").filter({ hasText: name }).first();

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => errors.push(`${page.url()} :: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/favicon|Failed to load resource/.test(m.text())) errors.push(`${page.url()} :: ${m.text()}`);
  });
});

test("main workflow: brief → CV intake → match → submit → interview → feedback → offer → client report", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/\bdemo\b|synthetic/i);
  await shot(page, "01-sign-in");

  // Hiring manager raises a job order with the Role Brief Assistant
  await as(page, /Rachel Kim/);
  await page.goto("/console/jobs/new");
  await page.getByRole("button", { name: "Fill example brief" }).click();
  await page.getByRole("button", { name: /Structure with the Role Brief Assistant/ }).click();
  await expect(page.getByText(/left out of the criteria/)).toBeVisible({ timeout: 60_000 });
  await shot(page, "02-brief-structured");
  await page.getByRole("button", { name: /Send job order to/ }).click();
  await page.waitForURL(/\/console\/jobs\/[^/]+\?tab=overview/);
  const jobUrl = page.url().split("?")[0].replace(/^https?:\/\/[^/]+/, "");

  // Recruiter accepts and imports three CVs
  await as(page, /Sofia Marin/);
  await page.goto(`${jobUrl}?tab=overview`);
  await page.getByRole("button", { name: "Accept & open" }).click();
  await expect(page.getByText("Matching criteria")).toBeVisible();
  for (const name of ["Amara Osei", "Ben Hartley", "Chloe Nguyen"]) {
    await page.goto("/console/candidates/import");
    await page.getByRole("button", { name: new RegExp(name) }).click();
    await page.getByRole("button", { name: "Extract with CV Intake" }).click();
    await expect(page.getByText("2 · Review the extraction")).toBeVisible({ timeout: 60_000 });
    if (name === "Ben Hartley") await shot(page, "03-cv-review");
    await page.getByRole("button", { name: /Save candidate/ }).click();
    await expect(page.getByText("Imported this session")).toBeVisible();
  }

  // Match explainer
  await page.goto(`${jobUrl}?tab=matches`);
  await expect(page.getByText("Why this score")).toBeVisible();
  await ask(page, "Why does this candidate score this way?");
  await shot(page, "04-matches");

  // Screen and submit Amara
  await page.goto(`${jobUrl}?tab=pipeline`);
  await card(page, "Amara Osei").getByRole("button", { name: "Move to Screened" }).click();
  await card(page, "Amara Osei").getByRole("button", { name: "Submit to client" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Submit to client" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await shot(page, "05-pipeline");

  // Hiring manager requests an interview
  await as(page, /Rachel Kim/);
  await page.goto(`${jobUrl}?tab=pipeline`);
  await card(page, "Amara Osei").getByRole("button", { name: "Interview" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Request interview" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Recruiter schedules with the Interview Coordinator
  await as(page, /Sofia Marin/);
  await page.goto("/console/interviews");
  await page.getByRole("button", { name: "Schedule" }).first().click();
  const dialog = page.getByRole("dialog");
  await ask(page, "Find three 60-minute slots this week and draft the invitation", dialog as never);
  await shot(page, "06-coordinator");
  await dialog.getByRole("button", { name: /Approve & send invitation/ }).click();
  await expect(dialog.getByText(/interview created/)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: /Awaiting a time/ }).click();
  await page.locator("main").getByRole("button", { name: /^\w{3} \d{1,2} \w{3} · \d{2}:\d{2}$/ }).first().click();
  await expect(page.getByText(/Confirmed for/).first()).toBeVisible();
  await page.getByRole("tab", { name: /Upcoming/ }).click();
  await expect(page.getByText("Amara Osei").first()).toBeVisible();

  // Interviewer gives structured feedback
  await as(page, /Leo Brandt/);
  await page.goto("/console/interviews");
  await page.getByRole("tab", { name: /My feedback/ }).click();
  await page.locator("div").filter({ hasText: "Amara Osei" }).getByRole("button", { name: "Give feedback" }).first().click();
  for (const radio of await page.getByRole("radio", { name: "Meets bar" }).all()) await radio.click();
  await page.getByRole("button", { name: "Strong yes" }).click();
  await page.getByLabel("Strengths").fill("Clear ownership of the payments ledger migration");
  await page.getByLabel("Concerns").fill("Less Terraform depth than ideal");
  await shot(page, "07-feedback");
  await page.getByRole("button", { name: "Submit feedback" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Offer
  await as(page, /Sofia Marin/);
  await page.goto(`${jobUrl}?tab=pipeline`);
  await card(page, "Amara Osei").getByRole("button", { name: "Create offer" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create draft offer" }).click();
  await expect(card(page, "Amara Osei")).toContainText(/Offer draft/);

  // Weekly client report
  await page.goto("/console/reports");
  await ask(page, "Draft this week's client update");
  await page.getByRole("button", { name: /Approve & send/ }).click();
  await expect(page.getByText("Reports sent")).toBeVisible();
  await shot(page, "08-client-report");

  expect(errors, errors.join("\n")).toEqual([]);
});

test("exceptions: consent gate, portal consent, director approval, protected question, permissions", async ({ page }) => {
  await as(page, /Sofia Marin/);
  await page.goto("/console/jobs");
  await page.getByRole("button", { name: "Whole agency" }).click();
  await page.getByText("Platform Engineer").first().click();
  await page.getByRole("tab", { name: /Pipeline/ }).click();
  await card(page, "Jordan Ellis").getByRole("button", { name: "Submit to client" }).click();
  await expect(page.getByText(/consent to be represented/).first()).toBeVisible();

  // Protected question is declined
  await page.goto("/console/jobs");
  await page.getByRole("button", { name: "Whole agency" }).click();
  await page.getByText("Engineering Manager").first().click();
  await page.getByRole("tab", { name: "Matches" }).click();
  await ask(page, "Is she too old for this team?");
  await expect(page.getByText(/can't take that into account/).first()).toBeVisible();
  await shot(page, "09-protected-question");

  // Candidate grants consent in the portal
  await as(page, /Jordan Ellis/);
  await expect(page.getByText(/Hi Jordan/)).toBeVisible();
  await page.getByRole("button", { name: /Privacy/ }).first().click();
  await page.getByRole("switch", { name: "Share my profile with employers" }).click();
  await expect(page.getByRole("switch", { name: "Share my profile with employers" })).toHaveAttribute("aria-checked", "true");
  await shot(page, "10-portal");

  // Director approves the over-band offer and reviews the board
  await as(page, /Marcus Hale/);
  await expect(page.locator("main h1")).toContainText(/Good (morning|afternoon|evening), Marcus/);
  await ask(page, "Where is the pipeline stuck this week?");
  await shot(page, "11-command-board");
  await page.goto("/console/offers");
  await page.getByRole("button", { name: "Approve exception" }).first().click();
  await page.getByRole("dialog").getByRole("textbox").fill("Client confirmed budget flexibility for the right candidate");
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText(/Exception approved by Marcus Hale/)).toBeVisible();
  for (const path of ["/console/analytics", "/console/ai", "/console/audit", "/console/clients", "/console/candidates", "/console/talent-pool", "/console/tasks", "/console/messages", "/console/interviews", "/console/jobs"]) {
    await page.goto(path);
    await expect(page.locator("main h1").first()).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/\bdemo\b|synthetic|persona/i);
  }
  await page.goto("/console/analytics");
  await shot(page, "12-analytics");

  // Interviewer can't see client commercials
  await as(page, /Leo Brandt/);
  await page.goto("/console/clients");
  await expect(page.getByText(/don.t have access|permission/i).first()).toBeVisible();

  // Administrator settings
  await as(page, /Priya Shah/);
  await page.goto("/console/settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  expect(errors, errors.join("\n")).toEqual([]);
});
