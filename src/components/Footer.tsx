import { Link } from "@tanstack/react-router";
import { DiscordIcon } from "@/components/DiscordInviteModal";

export function Footer() {
  return (
    <footer className="mt-16 sm:mt-20 border-t border-white/10 px-4 sm:px-8 md:px-12 py-8 sm:py-10 text-sm text-white/60">
      <div className="flex flex-wrap items-center gap-x-6 sm:gap-x-8 gap-y-3 mb-6">
        {/* Discord lives in the footer (not an auto-popup on login): opens the
            invite modal owned by the navbar. */}
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent("pf-open-discord"))}
          aria-label="Join our Discord"
          title="Discord"
          className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#5865F2] hover:bg-[#4a55d9] text-white transition-colors flex-shrink-0"
        >
          <DiscordIcon className="w-[18px] h-[18px]" />
        </button>

        <Link to="/faq" className="hover:underline">
          FAQ
        </Link>
        <Link to="/disclaimer" className="hover:underline">
          Disclaimer
        </Link>
        <Link to="/terms" className="hover:underline">
          Terms of Use
        </Link>
        <Link to="/privacy" className="hover:underline">
          Privacy
        </Link>
        <a href="mailto:watchwave.app@gmail.com" className="hover:underline">
          Contact Us
        </a>
      </div>
      <p className="text-xs text-white/50 mb-4 max-w-3xl">
        Third-party playback and media downloads are hosted by external providers, not WatchWave.
        We do not own, store, supply or distribute their media files. Only access content you are
        legally authorised to use. Liability limits apply only to the extent permitted by law. See the{" "}
        <Link to="/disclaimer" className="underline hover:text-white">
          full disclaimer
        </Link>{" "}
        for details.
      </p>
      <p>© {new Date().getFullYear()} WatchWave — Data from TMDB.</p>
      <p className="mt-2 text-xs">
        This product uses the TMDB API but is not endorsed or certified by TMDB.
      </p>
      <div className="mt-4 pt-4 border-t border-white/10">
        <p className="text-xs text-white/50">
          Special thanks to{" "}
          <a
            href="https://vidrift.in"
            target="_blank"
            rel="noopener noreferrer"
            className="text-white/70 hover:text-white underline"
          >
            Vidrift
          </a>{" "}
          for its third-party playback interface.
        </p>
      </div>
    </footer>
  );
}
