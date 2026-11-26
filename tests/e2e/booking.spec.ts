import { expect, test } from "@playwright/test";

// The Reel journey end to end. The server runs with LLM_PROVIDER=mock (see playwright.config.ts):
// a scripted model chooses the tools, and every tool runs for real against the live calendar.
test("customer books a cleaning: slots, selection, details, booking, calendar, owner alert", async ({
  page,
  request,
}) => {
  await request.post("/api/demo/reset");
  await page.goto("/demo");

  const input = page.getByTestId("chat-input");
  const send = async (text: string) => {
    await input.fill(text);
    await input.press("Enter");
  };

  // 1-3. ask, then see only the genuinely free slots
  await send("Hi, do you have teeth cleaning tomorrow?");
  await expect(page.getByTestId("slot")).toHaveCount(2, { timeout: 20_000 });
  await expect(page.getByTestId("slot").nth(0)).toContainText("12:00");
  await expect(page.getByTestId("slot").nth(1)).toContainText("4:30");
  await expect(page.getByTestId("availability-card")).toContainText("Waiting for the patient");
  await expect(page.getByTestId("chat-thread")).toContainText("Which one works better", {
    timeout: 20_000,
  });

  // 4. select 4:30 PM
  await send("4:30 PM works.");
  await expect(page.locator('[data-testid="slot"][data-selected="true"]')).toContainText("4:30");
  await expect(page.getByTestId("chat-thread")).toContainText("mobile number", { timeout: 20_000 });

  // 5-6. name and phone, then the booking is confirmed in the chat
  await send("Hemanth Kumar, 9876543210.");
  await expect(page.getByTestId("chat-thread")).toContainText("All booked", { timeout: 20_000 });

  // 7. lead becomes Booked
  await expect(page.getByTestId("lead-status")).toHaveAttribute("data-status", "booked");
  await expect(page.getByTestId("lead-card")).toContainText("Hemanth Kumar");
  await expect(page.getByTestId("lead-card")).toContainText("9876543210");

  // 8. calendar shows the new appointment
  await expect(page.getByTestId("calendar-new-event")).toContainText(
    "Teeth Cleaning — Hemanth Kumar",
  );
  await expect(page.getByTestId("calendar-new-event")).toContainText("4:30 PM");

  // 9. owner notification
  await expect(page.getByTestId("owner-notification").first()).toContainText("New booking");

  // the slot is gone for the next customer
  const res = await request.get("/api/appointments");
  const { appointments } = (await res.json()) as {
    appointments: { customerName: string; status: string }[];
  };
  expect(
    appointments.filter((a) => a.customerName === "Hemanth Kumar" && a.status === "confirmed"),
  ).toHaveLength(1);
});
