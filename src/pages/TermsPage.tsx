import { useEffect, type ReactNode } from "react";
import { MarketingFooter, MarketingHeader } from "../components/MarketingChrome";
import { EMAIL, EMAIL_HREF, PHONE_DISPLAY, PHONE_HREF } from "../lib/constants";

const LAST_UPDATED = "December 8, 2026";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-extrabold tracking-tight text-[#222222] sm:text-2xl">{title}</h2>
      <div className="space-y-3 text-[15px] leading-relaxed text-[#5e5e5e]">{children}</div>
    </section>
  );
}

export function TermsPage() {
  useEffect(() => {
    document.title = "Terms of Use | Mandel Realty Group";
    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) canonical.setAttribute("href", "https://www.mandelrealtygroup.com/terms");
    // Unlisted page: reachable by direct link (Intuit app listing) but kept out of search.
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex, nofollow";
    document.head.appendChild(robots);
    return () => robots.remove();
  }, []);

  return (
    <div
      className="min-h-dvh bg-white text-[#222222]"
      style={{ fontFamily: '"Plus Jakarta Sans", "Helvetica Neue", Helvetica, Arial, sans-serif' }}
    >
      <MarketingHeader />
      <main className="mx-auto max-w-3xl px-5 py-12 sm:py-16">
        <p className="text-[11.5px] font-extrabold uppercase tracking-[0.06em] text-[#8a6f2e]">
          Legal
        </p>
        <h1 className="mt-3 text-3xl font-extrabold tracking-[-0.04em] text-[#222222] sm:text-4xl">
          Terms of Use
        </h1>
        <p className="mt-3 text-sm font-medium text-[#717171]">Last updated: {LAST_UPDATED}</p>

        <div className="mt-10 space-y-10">
          <Section title="Overview">
            <p>
              These Terms of Use (&ldquo;Terms&rdquo;) govern your use of the Mandel Realty Group
              (&ldquo;MRG,&rdquo; &ldquo;we,&rdquo; &ldquo;us,&rdquo; or &ldquo;our&rdquo;) website at{" "}
              <a href="https://www.mandelrealtygroup.com" className="text-[#8a6f2e] hover:text-[#222222]">
                mandelrealtygroup.com
              </a>
              , our owner portal, and our internal administration software (together, the
              &ldquo;Services&rdquo;). By using the Services you agree to these Terms. If you do
              not agree, do not use the Services.
            </p>
            <p>
              Property management services for clients are governed by the separate management
              agreement signed with each client. If that agreement conflicts with these Terms, the
              management agreement applies.
            </p>
          </Section>

          <Section title="Who may use the Services">
            <ul className="list-disc space-y-2 pl-5">
              <li>The public website is available to anyone researching our services.</li>
              <li>The owner portal is available only to MRG clients and people they authorize.</li>
              <li>
                The MRG administration software is for internal use by MRG partners and authorized
                staff only. It is not offered, sold, or licensed to the public.
              </li>
            </ul>
            <p>
              You are responsible for keeping your login details confidential and for activity
              under your account. Tell us right away if you believe your account has been used
              without permission.
            </p>
          </Section>

          <Section title="Connected accounts and third-party services">
            <p>
              Our administration software can connect to third-party services we use to run our
              business, such as Hospitable, Airbnb, Google, and Intuit QuickBooks Online. When an
              MRG partner connects one of these accounts, MRG uses the access granted only to
              operate our own business: for example, to read reservation data, prepare owner
              statements, and create, attach documents to, and send invoices to our own clients.
            </p>
            <p>
              We do not sell data obtained through these connections, and we do not use it for any
              purpose other than providing our services. An authorized partner can disconnect any
              connected account at any time from the software&rsquo;s settings or from the
              third-party service. Use of each third-party service is also subject to that
              provider&rsquo;s own terms and privacy policy.
            </p>
          </Section>

          <Section title="Acceptable use">
            <p>When using the Services, you agree not to:</p>
            <ul className="list-disc space-y-2 pl-5">
              <li>Access accounts, data, or areas of the Services you are not authorized to use.</li>
              <li>Interfere with, disrupt, or try to break the security of the Services.</li>
              <li>Copy, scrape, resell, or reverse engineer the Services.</li>
              <li>Use the Services for anything unlawful, fraudulent, or misleading.</li>
            </ul>
          </Section>

          <Section title="Statements, reports, and estimates">
            <p>
              Owner statements and monthly reports are prepared from booking platform and
              accounting data available to us at the time. We work to make them accurate, and we
              will correct errors brought to our attention. Earnings estimates and projections on
              our website are illustrations only and are not a guarantee of future results.
            </p>
          </Section>

          <Section title="Intellectual property">
            <p>
              The Services, including their design, text, graphics, and software, are owned by MRG
              or its licensors and are protected by law. You may not use our name, logo, or content
              without our written permission, except to view and use the Services as intended.
            </p>
          </Section>

          <Section title="Disclaimers and limitation of liability">
            <p>
              The Services are provided &ldquo;as is&rdquo; and &ldquo;as available.&rdquo; To the
              extent permitted by law, MRG disclaims all warranties not expressly stated in these
              Terms, and is not liable for indirect, incidental, or consequential damages arising
              from use of the Services. Nothing in these Terms limits any liability that cannot be
              limited under applicable law, or any obligation in a signed management agreement.
            </p>
          </Section>

          <Section title="Privacy">
            <p>
              Our{" "}
              <a href="/privacy" className="text-[#8a6f2e] hover:text-[#222222]">
                Privacy Policy
              </a>{" "}
              explains how we collect, use, and protect personal information.
            </p>
          </Section>

          <Section title="Changes and termination">
            <p>
              We may update these Terms from time to time. The &ldquo;Last updated&rdquo; date at
              the top will change when we do. We may suspend or end access to the Services if
              these Terms are breached.
            </p>
          </Section>

          <Section title="Governing law">
            <p>
              These Terms are governed by the laws of the Province of Ontario and the federal laws
              of Canada that apply there.
            </p>
          </Section>

          <Section title="Contact us">
            <ul className="list-none space-y-2 pl-0">
              <li>
                <strong className="text-[#222222]">Mandel Realty Group</strong>
              </li>
              <li>
                Email:{" "}
                <a href={EMAIL_HREF} className="text-[#8a6f2e] hover:text-[#222222]">
                  {EMAIL}
                </a>
              </li>
              <li>
                Phone:{" "}
                <a href={PHONE_HREF} className="text-[#8a6f2e] hover:text-[#222222]">
                  {PHONE_DISPLAY}
                </a>
              </li>
            </ul>
          </Section>
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
