import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy — WatchWave" },
      {
        name: "description",
        content: "How WatchWave handles information when you use our website and services.",
      },
      { property: "og:title", content: "Privacy Policy — WatchWave" },
      {
        property: "og:description",
        content: "How WatchWave handles information when you use our website and services.",
      },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "Privacy Policy — WatchWave" },
      {
        name: "twitter:description",
        content: "How WatchWave handles information when you use our website and services.",
      },
    ],
  }),
  component: PrivacyPage,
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

function PrivacyPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 pb-32 pt-24 leading-relaxed text-foreground/80 md:px-8 md:pt-28">
      <h1 className="mb-2 font-display text-4xl font-bold text-foreground md:text-5xl">
        WatchWave Privacy Policy
      </h1>
      <p className="mb-6 text-muted-foreground">Last updated: December 11, 2026</p>
      <p>
        Your privacy matters to us. This Privacy Policy explains how WatchWave handles information
        when you use our website and services.
      </p>

      <Section title="1. Overview">
        <p>
          WatchWave is designed with privacy in mind. We do not sell, rent, or share your personal
          information with third parties for marketing purposes. WatchWave is a content aggregator:
          we do not host the movies, shows, anime, live TV, or live sports streams available through
          our platform, and we save viewing progress reported to WatchWave so you can resume watching.
        </p>
      </Section>

      <Section title="2. Information We Collect">
        <p>
          WatchWave uses Lovable Cloud to power core
          functionality such as account authentication and data storage. Through Lovable Cloud, the
          following may be collected:
        </p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            <strong className="text-foreground">Account information:</strong> such as your email address,
            if you create an account or sign in.
          </li>
          <li>
            <strong className="text-foreground">Basic usage data:</strong> such as watchlist entries,
            viewing progress, or preferences you save within the app, so your experience syncs
            across sessions.
          </li>
          <li>
            <strong className="text-foreground">Technical data:</strong> such as IP address and
            device/browser information, which Lovable Cloud and standard web infrastructure collect
            automatically to keep the service secure and functioning.
          </li>
        </ul>
        <p>
          We do not independently collect, sell, or share additional personal data beyond what is
          necessary for the Service to function.
        </p>
      </Section>

      <Section title="3. How We Use Information">
        <p>Any information collected through Lovable Cloud is used solely to:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>Authenticate your account and keep you signed in</li>
          <li>Save your preferences, watchlist, and viewing progress</li>
          <li>Maintain the security and reliability of the Service</li>
        </ul>
        <p>
          We do not use your information for advertising profiling, and we do not sell your data to
          third parties.
        </p>
      </Section>

      <Section title="4. Third-Party Services">
        <ul className="list-disc space-y-1 pl-6">
          <li>
            WatchWave links to third-party content providers, including providers of movies, shows,
            anime, live TV, and live sports. We are not responsible for the privacy practices of
            these third parties, and we encourage you to review their respective privacy policies.
            When you open third-party content or download links, your browser contacts that provider,
            which may collect your IP address, browser information and cookies under its own policy.
            WatchWave does not store downloaded third-party media files; it may process link and
            source metadata to display download options.
          </li>
          <li>
            Lovable Cloud processes certain data on our behalf as described above. You can review
            Lovable’s Privacy Policy and terms for details on how it handles data at the
            infrastructure level.
          </li>
          <li>
            If WatchWave displays third-party advertisements, those ad providers may independently
            collect data through cookies or similar technologies; this is not controlled by
            WatchWave.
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

      <Section title="5. Data Security">
        <p>
          We rely on Lovable Cloud’s built-in security infrastructure (including authentication and
          encrypted data storage) to help protect your information. While we take reasonable steps
          to keep the Service safe, no method of transmission or storage is 100% secure, and we
          cannot guarantee absolute security.
        </p>
      </Section>

      <Section title="6. Data Retention">
        <p>
          Account and usage data (such as watchlist or sign-in information) is retained for as long
          as your account remains active. You may request deletion of your account and associated
          data at any time by contacting us.
        </p>
      </Section>

      <Section title="7. Your Choices">
        <ul className="list-disc space-y-1 pl-6">
          <li>
            Guest progress and history are stored in your browser on this device. When you sign
            in and select a profile, guest viewing data may be merged into that profile and synced.
            Clearing browser storage can erase device-only data.
          </li>
          <li>
            If you create an account, you can request access to, correction of, or deletion of your
            data at any time.
          </li>
          <li>
            You may stop using the Service at any time to opt out of any further data collection.
          </li>
        </ul>
      </Section>

      <Section title="8. Children’s Privacy">
        <p>
          WatchWave is not directed at children under 13, and we do not knowingly collect personal
          information from children under 13.
        </p>
      </Section>

      <Section title="9. Changes to This Policy">
        <p>
          We may update this Privacy Policy from time to time. Continued use of the Service after
          changes are posted constitutes acceptance of the updated policy.
        </p>
      </Section>

      <Section title="10. Contact Us">
        <p>
          If you have questions about this Privacy Policy or wish to request data deletion, contact
          us at{" "}
          <a href={`mailto:${EMAIL}`} className="text-[var(--brand)] hover:underline">
            {EMAIL}
          </a>
          .
        </p>
      </Section>
    </article>
  );
}
