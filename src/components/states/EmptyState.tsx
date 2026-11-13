import { Inbox } from "lucide-react";
import type { ReactNode } from "react";

export function EmptyState({
  title = "Nothing here yet",
  message,
  icon,
  action,
}: {
  title?: string;
  message?: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="py-16 px-6 flex flex-col items-center text-center gap-4">
      <div className="grid place-items-center w-14 h-14 text-white">
        {icon ?? <Inbox size={26} />}
      </div>
      <div className="max-w-md">
        <p className="text-lg font-bold text-white">{title}</p>
        {message && <p className="text-sm text-white mt-1">{message}</p>}
      </div>
      {action}
    </div>
  );
}
