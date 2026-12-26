import { expect, test, type Page } from '@playwright/test';

const testnet = process.env.E2E_NETWORK === 'testnet';
/** A week of the demo class. Testnet closes a ledger every 5 seconds, the local network faster. */
const DEMO_WEEK = testnet ? 60 : 30;

/** No errors in the console, on any page a test opens. */
function watch(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

test('the money shot: six weeks taught, two missed, one press refunds thirty families', async ({
  page,
}) => {
  const errors = watch(page);
  const started = await page.request.post('/api/demo', { data: { weekSeconds: DEMO_WEEK } });
  expect(started.ok()).toBe(true);
  await page.goto('/#/demo');

  const tiles = page.getByTestId('family');
  await expect(tiles).toHaveCount(30, { timeout: 180_000 });
  await expect(page.getByTestId('pot')).toHaveText('2,400');

  // Family 1's student is left for whoever is watching. Their account holds no money at all.
  const checkIn = page.getByRole('button', { name: /Check in Family 1's student/ });
  await expect(checkIn).toBeEnabled({ timeout: 120_000 });
  await checkIn.click();
  await expect(page.getByText('it cost you nothing')).toBeVisible();
  await page.getByRole('link', { name: 'Student' }).click();
  await expect(page.getByTestId('student-xlm')).toContainText('0 XLM');
  await page.getByRole('link', { name: 'Class page' }).click();

  // The teacher turns up for six weeks and then stops.
  const press = page.getByRole('button', { name: 'Class dismissed' });
  await expect(press).toBeVisible({ timeout: DEMO_WEEK * 10_000 });
  const weeks = page.getByRole('list', { name: 'Weeks of the term' }).locator('.dot');
  await expect(weeks).toHaveCount(8);
  await expect(weeks.locator('xpath=self::*[@data-state="paid"]')).toHaveCount(6);
  await expect(weeks.locator('xpath=self::*[@data-state="missed"]')).toHaveCount(2);
  await expect(page.getByTestId('pot')).toHaveText('600');
  await expect(page.getByTestId('paid')).toHaveText('1,800');

  await press.click();
  await expect(page.getByTestId('pot')).toHaveText('0');
  await expect(page.getByText('20 back')).toHaveCount(30);
  await expect(page.getByTestId('phase')).toHaveText('Dismissed');
  // The refund's transaction is named on this visit, and found again on the next. The local network
  // has no explorer to link to, so there the page shows it as text.
  const proof = page.getByText('Every share went back in one');
  const named = /transaction \w{4}…\w{4}/;
  await expect(proof).toContainText(named);
  if (testnet) await expect(proof.getByRole('link')).toBeVisible();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(proof).toContainText(named);
  expect(errors).toEqual([]);
});

test('a teacher, a parent and a student run a term of their own', async ({ browser }) => {
  const teacherContext = await browser.newContext();
  const familyContext = await browser.newContext();
  const teacher = await teacherContext.newPage();
  const family = await familyContext.newPage();
  const errors = [watch(teacher), watch(family)];

  await teacher.goto('/#/new');
  await teacher.getByLabel('Name').fill('Browser test batch');
  await teacher.getByLabel('Fee per family').fill('30');
  await teacher.getByLabel('Weeks the fee pays for').fill('3');
  await teacher.getByLabel('Make-up weeks').fill('0');
  await teacher.getByLabel('A week lasts').selectOption('60');
  await teacher.getByLabel('First week starts in').fill('2');
  await teacher.getByRole('button', { name: 'Create term' }).click();
  await teacher.waitForURL(/#\/term\/\d+\/teacher$/);
  const termUrl = teacher.url().replace('/teacher', '');

  // The parent pays; their child's key is made on the same device and costs nothing.
  await family.goto(`${termUrl}/parent`);
  await family.getByRole('button', { name: 'Join and pay 30' }).click();
  await expect(family.getByText('Joined as Family 1.')).toBeVisible();
  await expect(family.getByTestId('pot')).toHaveText('30');

  // Week 1: the teacher opens class, the student checks in, the week's fee reaches the teacher.
  const open = teacher.getByRole('button', { name: "Open week 1's class" });
  await expect(open).toBeEnabled({ timeout: 180_000 });
  await open.click();
  await expect(teacher.getByText('Week 1 is open.')).toBeVisible();
  await family.goto(`${termUrl}/student`);
  await expect(family.getByTestId('student-xlm')).toContainText('0 XLM');
  await family.getByRole('button', { name: /Check in Family 1's student/ }).click();
  await expect(family.getByText('it cost you nothing')).toBeVisible();
  await expect(family.getByTestId('paid')).toHaveText('10');
  await expect(family.getByTestId('pot')).toHaveText('20');

  // No more classes. Two weeks later the parent presses the button.
  await family.goto(`${termUrl}/parent`);
  const press = family.getByRole('button', { name: 'Class dismissed' });
  await expect(press).toBeVisible({ timeout: 300_000 });
  await press.click();
  await expect(family.getByTestId('pot')).toHaveText('0');
  await expect(family.getByText('20 back', { exact: true })).toBeVisible();
  expect(errors.flat()).toEqual([]);
});

test('the server pays for nothing but a proper check-in', async ({ request }) => {
  const nonsense = await request.post('/api/check-in', {
    data: { term: 0, family: 0, func: 'AAAA', auth: 'AAAA' },
  });
  expect(nonsense.status()).toBe(400);
  const elsewhere = await request.post('/api/demo', {
    headers: { origin: 'https://elsewhere.example' },
    data: {},
  });
  expect(elsewhere.status()).toBe(403);
});
