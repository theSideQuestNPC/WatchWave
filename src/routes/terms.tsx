import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms of Use — WatchWave" },
      {
        name: "description",
        content: "WatchWave Terms of Use governing access to and use of the WatchWave service.",
      },
      { property: "og:title", content: "Terms of Use — WatchWave" },
      {
        property: "og:description",
        content: "WatchWave Terms of Use governing access to and use of the WatchWave service.",
      },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "Terms of Use — WatchWave" },
      {
        name: "twitter:description",
        content: "WatchWave Terms of Use governing access to and use of the WatchWave service.",
      },
    ],
  }),
  component: TermsPage,
});

const EMAIL = "watchwave.app@gmail.com";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 font-display text-2xl font-bold text-foreground md:text-3xl">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function TermsPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 pb-32 pt-24 leading-relaxed text-foreground/80 md:px-8 md:pt-28">
      <h1 className="mb-2 font-display text-4xl font-bold text-foreground md:text-5xl">
        WatchWave Terms of Use
      </h1>
      <p className="mb-6 text-muted-foreground">Last updated: December 11, 2026</p>
      <p>
        Welcome to WatchWave. These Terms of Use (“Terms”) govern your access to and use of the
        WatchWave website and services (the “Service”). By accessing or using WatchWave, you agree
        to be bound by these Terms. If you do not agree, please do not use the Service.
      </p>

      <Section title="1. Nature of the Service">
        <p>
          WatchWave is a content aggregator and discovery interface. This includes movies, TV
          shows, anime, live TV, and live sports. We do not host, upload, store, stream, or
          distribute any video files, films, live broadcasts, or other media content on our own
          servers. All media and live streams displayed or linked through WatchWave are hosted by
          third-party services that are not affiliated with, owned by, or controlled by WatchWave.
          We simply provide links and an interface for discovering content hosted elsewhere.
        </p>
        <p>
          WatchWave is not a broadcaster, network, league, or licensed distributor, and holds no
          broadcasting, streaming, or distribution rights to any content available through
          third-party links. We are not affiliated with, endorsed by, or sponsored by any sports
          league, team, broadcaster, studio, or content owner whose name or content may appear
          through third-party sources.
        </p>
      </Section>

      <Section title="2. Acceptance of Terms">
        <p>By using WatchWave, you confirm that:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            You are at least 13 years of age, or the age of majority in your jurisdiction, whichever
            is greater.
          </li>
          <li>You have the legal capacity to enter into these Terms.</li>
          <li>
            You will use the Service in compliance with all applicable local, national, and
            international laws.
          </li>
        </ul>
      </Section>

      <Section title="3. User Responsibilities">
        <ul className="list-disc space-y-1 pl-6">
          <li>
            You are solely responsible for your use of any third-party services accessed through
            WatchWave, including ensuring that your use complies with applicable copyright,
            licensing, broadcasting, and content laws in your jurisdiction.
          </li>
          <li>
            You agree not to use WatchWave for any unlawful purpose or in any way that could damage,
            disable, or impair the Service.
          </li>
          <li>
            You agree not to attempt to gain unauthorized access to any part of the Service, other
            user accounts, or connected systems.
          </li>
        </ul>
      </Section>

      <Section title="4. Third-Party Content and Services">
        <ul className="list-disc space-y-1 pl-6">
          <li>
            WatchWave has no control over, and assumes no responsibility for, the content,
            accuracy, legality, quality, or availability of any third-party services linked through
            the platform, including live TV channels and live sports streams. Live streams may be
            interrupted, delayed, blocked in your region, or removed at any time without notice.
          </li>
          <li>
            Links to third-party content do not imply endorsement by WatchWave of that content or
            its source.
          </li>
          <li>
            Third-party services may have their own terms of use and privacy policies, which you are
            responsible for reviewing and complying with.
          </li>
        </ul>
      </Section>

      <Section title="Third-Party Media Downloads">
        <p>
          Third-party media downloads: WatchWave does not own, host, upload, store, supply or
          distribute the movie, episode or other media files offered by external providers.
          Download options are links to those providers, not files supplied by WatchWave.
          A link does not grant permission or a copyright licence. Download only content you
          are legally authorised to access and comply with the provider’s terms and applicable law.
        </p>
        <p>
          We do not guarantee the legality, safety, accuracy or availability of third-party files.
          To the fullest extent permitted by applicable law, WatchWave and its operators disclaim
          liability for third-party downloads, including infringement, malware, data loss and
          interrupted transfers. Nothing here excludes liability or consumer rights that cannot
          lawfully be excluded. This notice is not a guarantee of legal immunity.
        </p>
      </Section>

      <Section title="5. Intellectual Property and Copyright">
        <ul className="list-disc space-y-1 pl-6">
          <li>
            WatchWave respects the intellectual property rights of others and expects users to do
            the same.
          </li>
          <li>
            We do not claim ownership of any media content displayed through third-party links. All
            trademarks, logos, team names, channel names, and event names that appear through the
            Service belong to their respective owners.
          </li>
          <li>
            If you believe your copyrighted work has been linked without authorization, please
            refer to our Copyright and DMCA Notice for how to submit a takedown request. Requests
            can be sent to{" "}
            <a href={`mailto:${EMAIL}`} className="text-[var(--brand)] hover:underline">
              {EMAIL}
            </a>
            .
          </li>
        </ul>
      </Section>

      <Section title="6. Advertising">
        <p>
          WatchWave may display advertisements from third-party providers. We do not control the
          content of these advertisements and are not responsible for any redirects, damages,
          malware, or other consequences resulting from your interaction with them.
        </p>
      </Section>

      <Section title="7. Disclaimer of Warranties">
        <p>
          The Service is provided “as is” and “as available,” without warranties of any kind,
          whether express or implied, including but not limited to warranties of merchantability,
          fitness for a particular purpose, non-infringement, or uninterrupted and error-free
          operation. We do not guarantee that any movie, show, live channel, or sports event will be
          available, accurate, or playable at any given time.
        </p>
      </Section>

      <Section title="8. Limitation of Liability">
        <p>
          To the fullest extent permitted by law, WatchWave, its operators, affiliates, and
          licensors shall not be liable for any direct, indirect, incidental, special,
          consequential, or exemplary damages arising from:
        </p>
        <ul className="list-disc space-y-1 pl-6">
          <li>Your use of, or inability to use, the Service</li>
          <li>Any content, including live TV and live sports, accessed through third-party services</li>
          <li>Unauthorized access to or alteration of your transmissions or data</li>
          <li>Statements or conduct of any third party using the Service</li>
          <li>Interactions with advertisements displayed on the Service</li>
        </ul>
      </Section>

      <Section title="9. Indemnification">
        <p>
          You agree to indemnify and hold harmless WatchWave, its operators, and affiliates from
          any claims, damages, losses, liabilities, and expenses (including legal fees) arising
          from your use of the Service or violation of these Terms.
        </p>
      </Section>

      <Section title="10. Modifications to the Service and Terms">
        <p>
          WatchWave reserves the right to modify, suspend, or discontinue any part of the Service at
          any time without prior notice. We may also update these Terms from time to time; continued
          use of the Service after changes constitutes acceptance of the revised Terms.
        </p>
      </Section>

      <Section title="11. Termination">
        <p>
          We reserve the right to suspend or terminate your access to the Service at our discretion,
          without notice, for conduct that violates these Terms or is otherwise harmful to other
          users or the Service.
        </p>
      </Section>

      <Section title="12. Governing Law">
        <p>
          These Terms shall be governed by and construed in accordance with applicable law, without
          regard to conflict of law principles. Any disputes arising from these Terms or use of the
          Service shall be resolved in accordance with that governing framework.
        </p>
      </Section>

      <Section title="13. Contact Us">
        <p>
          If you have any questions about these Terms, please contact us at{" "}
          <a href={`mailto:${EMAIL}`} className="text-[var(--brand)] hover:underline">
            {EMAIL}
          </a>
          .
        </p>
      </Section>
    </article>
  );
}
