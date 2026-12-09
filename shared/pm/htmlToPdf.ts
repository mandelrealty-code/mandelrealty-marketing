/** HTML → PDF on a throwaway Browserbase browser (the same service Copilot uses), so no Chromium ships with the server. */
import Browserbase from "@browserbasehq/sdk";
import { chromium } from "playwright-core";

export async function htmlToPdf(html: string): Promise<Buffer> {
  const apiKey = process.env.BROWSERBASE_API_KEY?.trim();
  if (!apiKey) throw new Error("Browserbase isn’t connected on the server, so the PDF couldn’t be made.");
  const bb = new Browserbase({ apiKey });
  const session = await bb.sessions.create({ api_timeout: 120 } as never);
  try {
    const browser = await chromium.connectOverCDP(session.connectUrl);
    try {
      const context = browser.contexts()[0];
      if (!context) throw new Error("The PDF browser had no page.");
      const page = await context.newPage();
      await page.setContent(html, { waitUntil: "networkidle", timeout: 45_000 });
      await page.emulateMedia({ media: "print" });
      const pdf = await page.pdf({ format: "Letter", printBackground: true, preferCSSPageSize: true });
      if (!pdf.length) throw new Error("The PDF came out empty.");
      return Buffer.from(pdf);
    } finally {
      await browser.close().catch(() => undefined);
    }
  } finally {
    await bb.sessions.update(session.id, { status: "REQUEST_RELEASE" } as never).catch(() => undefined);
  }
}
