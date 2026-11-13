import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/faq")({
  head: () => ({
    meta: [
      { title: "FAQ — WatchWave" },
      {
        name: "description",
        content:
          "Frequently asked questions about WatchWave, streaming, accounts, data, and copyright.",
      },
      { property: "og:title", content: "FAQ — WatchWave" },
      {
        property: "og:description",
        content:
          "Frequently asked questions about WatchWave, streaming, accounts, data, and copyright.",
      },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "FAQ — WatchWave" },
      {
        name: "twitter:description",
        content:
          "Frequently asked questions about WatchWave, streaming, accounts, data, and copyright.",
      },
    ],
  }),
  component: FAQPage,
});

const EMAIL = "watchwave.app@gmail.com";
const LEGAL_LINK = "text-[var(--brand)] hover:underline";

function Mail() {
  return (
    <a href={`mailto:${EMAIL}`} className={LEGAL_LINK}>
      {EMAIL}
    </a>
  );
}

function Category({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="mb-4 text-2xl font-bold text-white md:text-3xl">{title}</h2>
      <div className="space-y-5">{children}</div>
    </section>
  );
}

function QA({ q, children }: { q: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-1 text-lg font-semibold text-white">{q}</h3>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function FAQPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 pb-12 pt-24 leading-relaxed text-white/80 md:px-8 md:pt-28">
      <h1 className="mb-6 font-display text-4xl font-bold text-white md:text-5xl">WatchWave FAQ</h1>

      <Category title="General">
        <QA q="What is WatchWave?">
          <p>
            WatchWave is a content aggregator that lets you discover and watch movies, TV shows,
            anime, live TV, and live sports by linking to third-party hosting services. We don’t host
            any video files or streams ourselves. We simply organize and link to content hosted
            elsewhere.
          </p>
        </QA>
        <QA q="Is WatchWave free to use?">
          <p>Yes, WatchWave is free to use.</p>
        </QA>
        <QA q="Do I need an account to use WatchWave?">
          <p>
            Yes, an account is required to use WatchWave. Signing up lets us provide access to the
            Service, save your watchlist, track your viewing progress, and sync your preferences
            across devices.
          </p>
        </QA>
      </Category>

      <Category title="Content & Streaming">
        <QA q="Why is a video not loading or buffering?">
          <p>
            Since content is hosted by third-party providers, playback issues are sometimes on their
            end rather than ours. Try refreshing the page, switching to a different source/server
            if available, or trying again later.
          </p>
        </QA>
        <QA q="Why is a movie, show, or live channel missing or removed?">
          <p>
            Third-party sources occasionally take content down or move it. If something you were
            watching disappears, it’s usually due to changes on the hosting provider’s side, not
            WatchWave. Live TV and sports streams in particular can go offline or change without
            notice.
          </p>
        </QA>
        <QA q="Can I request a movie or show be added?">
          <p>
            We’re always looking to expand what’s available. Feel free to email us at <Mail /> with
            requests.
          </p>
        </QA>
        <QA q="Does WatchWave host the videos?">
          <p>
            No. WatchWave does not host, upload, or store any video files or live streams. All
            content is provided and hosted by third-party services not affiliated with WatchWave.
          </p>
        </QA>
      </Category>

      <Category title="Account & Data">
        <QA q="What data does WatchWave collect?">
          <p>
            We use Supabase to handle account sign-in and to save things like your watchlist and
            viewing progress. See our{" "}
            <Link to="/privacy" className={LEGAL_LINK}>
              Privacy Policy
            </Link>{" "}
            for full details.
          </p>
        </QA>
        <QA q="How do I delete my account or data?">
          <p>
            Email us at <Mail /> and we’ll take care of it.
          </p>
        </QA>
        <QA q="Is my information safe?">
          <p>
            We rely on Supabase’s security infrastructure for authentication and data storage. No
            online service can guarantee absolute security, but we take reasonable steps to keep
            things safe.
          </p>
        </QA>
      </Category>

      <Category title="Copyright & Legal">
        <QA q="I’m a copyright holder and want content removed. What do I do?">
          <p>
            Email <Mail /> with a description of the copyrighted work, the URL(s) on WatchWave in
            question, and your contact info. See our{" "}
            <Link to="/disclaimer" className={LEGAL_LINK}>
              Copyright and DMCA Notice
            </Link>{" "}
            for the full process.
          </p>
        </QA>
        <QA q="Is WatchWave legal?">
          <p>
            WatchWave operates as a content aggregator that links to third-party sources, and does
            not host any content itself. Responsibility for the legality of specific content lies
            with the third-party hosts. Users are responsible for ensuring their own use complies
            with the laws of their jurisdiction.
          </p>
        </QA>
      </Category>

      <Category title="Ads">
        <QA q="Why am I seeing ads / getting redirected?">
          <p>
            WatchWave may display ads from third-party providers. We’re not responsible for
            redirects or issues caused by interacting with these ads. Closing the tab/pop-up and
            returning to WatchWave usually resolves it.
          </p>
        </QA>
      </Category>

      <Category title="Contact">
        <QA q="How do I get in touch?">
          <p>
            For any questions, issues, or requests, email us at <Mail />.
          </p>
        </QA>
      </Category>
    </article>
  );
}
