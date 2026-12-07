import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAuth } from "@/lib/authContext";

export const Route = createFileRoute("/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — WatchWave" },
      { name: "description", content: "View your WatchWave account overview." },
      { property: "og:title", content: "Dashboard — WatchWave" },
      { property: "og:description", content: "View your WatchWave account overview." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ] }),
  component: Dashboard,
});

function Dashboard() {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && !user) navigate({ to: "/auth" });
  }, [loading, user, navigate]);

  if (loading || !user) {
    return (
      <div className="min-h-screen grid place-items-center bg-black text-white/50 text-sm">
        Loading…
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white pt-24 px-6">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center justify-between mb-10">
          <div>
            <p className="text-xs tracking-widest text-white/40 mb-1">Signed in as</p>
            <h1 className="text-4xl md:text-5xl font-display font-semibold">{user.username}</h1>
            <p className="mt-1 text-sm text-white/50">
              {user.isGuest
                ? "Guest session — nothing is saved to the cloud."
                : "Registered account"}
            </p>
          </div>
          <button
            onClick={async () => {
              await logout();
              navigate({ to: "/auth" });
            }}
            className="text-sm border border-white/20 hover:border-white/40 rounded px-4 py-2 transition"
          >
            Sign out
          </button>
        </div>

        <div className="grid gap-3">
          <Link
            to="/"
            className="block bg-white/5 border border-white/10 hover:border-white/30 rounded-lg p-5 transition"
          >
            <div className="font-medium">Browse WatchWave</div>
            <div className="text-sm text-white/50 mt-0.5">Movies, TV, and anime.</div>
          </Link>
          <Link
            to="/my-list"
            className="block bg-white/5 border border-white/10 hover:border-white/30 rounded-lg p-5 transition"
          >
            <div className="font-medium">My List</div>
            <div className="text-sm text-white/50 mt-0.5">Everything you've saved.</div>
          </Link>
        </div>
      </div>
    </div>
  );
}
