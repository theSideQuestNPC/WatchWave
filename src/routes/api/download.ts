import { createFileRoute } from "@tanstack/react-router";
import { handleDownloadRequest } from "@/lib/vidsrc-party";

export const Route = createFileRoute("/api/download")({
  server: {
    handlers: {
      GET: async ({ request }) => handleDownloadRequest(request),
    },
  },
});