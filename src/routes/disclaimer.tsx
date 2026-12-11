import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/disclaimer")({
  head: () => ({
    meta: [
      { title: "Disclaimer — WatchWave" },
      {
        name: "description",
        content: "WatchWave disclaimer, terms of use, DMCA policy, and contact information.",
      },
      { property: "og:title", content: "Disclaimer — WatchWave" },
      {
        property: "og:description",
        content: "WatchWave disclaimer, terms of use, DMCA policy, and contact information.",
      },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "Disclaimer — WatchWave" },
      {
        name: "twitter:description",
        content: "WatchWave disclaimer, terms of use, DMCA policy, and contact information.",
      },
    ],
  }),
  component: DisclaimerPage,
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

function ContactEmail() {
  return (
    <a href={`mailto:${EMAIL}`} className="text-[var(--brand)] hover:underline">
      {EMAIL}
    </a>
  );
}

function DisclaimerPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 pb-32 pt-24 leading-relaxed text-foreground/80 md:px-8 md:pt-28">
      <h1 className="mb-2 font-display text-4xl font-bold text-foreground md:text-5xl">
        WatchWave Disclaimer
      </h1>
      <p className="mb-6 text-muted-foreground">Last updated: December 11, 2026</p>

      <Section title="Disclaimer">
        <p>WatchWave does not host third-party movie, episode or broadcast files. Media playback and download files come from external providers; WatchWave hosts its own app and assets.</p>
      </Section>

      <Section title="Important Notice">
        <p>
          WatchWave is a content aggregator that solely links to third-party services and providers.
        </p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            We do not host, upload, stream, or distribute any videos, films, live TV channels, live
            sports broadcasts, or other media files on our platform.
          </li>
          <li>
            All media content displayed on WatchWave, including movies, TV shows, anime, live TV,
            and live sports, is hosted by external services that are not affiliated with WatchWave.
          </li>
          <li>
            WatchWave is not a broadcaster, network, league, or licensed distributor, and holds no
            broadcasting, streaming, or distribution rights to any content available through
            third-party links.
          </li>
          <li>
            Any legal concerns regarding the content should be directed to the respective file
            hosts and providers, or to us using the contact information below.
          </li>
          <li>
            To the extent permitted by law, WatchWave disclaims liability for third-party media
            content and hosting. Non-excludable legal rights remain unaffected.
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

      <Section title="Terms of Use">
        <ul className="list-disc space-y-1 pl-6">
          <li>
            By using WatchWave, you acknowledge and agree that we have no control over the content
            displayed through third-party services.
          </li>
          <li>
            Users are solely responsible for ensuring their use of third-party services complies
            with applicable laws and regulations.
          </li>
          <li>
            WatchWave reserves the right to modify, suspend, or discontinue any aspect of the
            service at any time without prior notice.
          </li>
        </ul>
      </Section>

      <Section title="Copyright and DMCA">
        <p>
          If you believe that your copyrighted work has been linked without authorization, please
          contact us directly at <ContactEmail /> with the details of your claim, and we will act on
          valid takedown requests promptly.
        </p>
        <p>
          Any statutory safe-harbour protection depends on applicable law and compliance with
          its requirements; aggregator status alone does not establish eligibility.
        </p>
      </Section>

      <Section title="DMCA Takedown Requests">
        <p>
          To submit a takedown request, please email <ContactEmail /> with the following
          information:
        </p>
        <ul className="list-disc space-y-1 pl-6">
          <li>A description of the copyrighted work you claim has been infringed.</li>
          <li>The specific URL(s) on WatchWave where the allegedly infringing link appears.</li>
          <li>Your contact information (name and email address).</li>
          <li>A statement that you have a good-faith belief the use is unauthorized.</li>
          <li>
            A statement, under penalty of perjury, that the information you provided is accurate
            and that you are the copyright owner or authorized to act on their behalf.
          </li>
        </ul>
        <p>Valid requests are reviewed and acted on as quickly as possible.</p>
      </Section>

      <Section title="Limitation of Liability">
        <p>
          To the fullest extent permitted by applicable law, WatchWave, its operators, affiliates, and licensors disclaim liability for any
          direct, indirect, incidental, special, consequential, or exemplary damages resulting
          from:
        </p>
        <ul className="list-disc space-y-1 pl-6">
          <li>Your use or inability to use the service</li>
          <li>Any content, including live TV and live sports, accessed through third-party services</li>
          <li>Unauthorized access to or alteration of your transmissions or data</li>
          <li>Statements or conduct of any third party on the service</li>
          <li>Redirects or damages caused by advertisements displayed on the site</li>
        </ul>
      </Section>

      <Section title="Advertising Disclaimer">
        <p>
          WatchWave may display advertisements from third-party providers. By interacting with
          these advertisements, you acknowledge that WatchWave is not responsible for any redirects,
          damages, or actions that may result from engaging with these advertisements.
        </p>
      </Section>

      <Section title="Contact">
        <p>
          For any questions, concerns, or takedown requests, please email <ContactEmail />.
        </p>
      </Section>
    </article>
  );
}
