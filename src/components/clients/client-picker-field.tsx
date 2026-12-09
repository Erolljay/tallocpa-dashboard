"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pick } from "@/components/books/pick";
import { LAST_CLIENT_COOKIE, switchClientHref } from "@/lib/clients/switch";
import { cx } from "@/utils/cx";

export interface PickerClient {
  id: string;
  name: string;
  code: string;
}

/**
 * The client picker on Books, Returns and Year-end: type part of a name or code and
 * pick; the same screen opens for that client (period kept, one record's page dropped).
 * Opening the screen also remembers the client for the sidebar's Books, Returns and
 * Year-end (LAST_CLIENT_COOKIE). With one client there is nothing to pick: the name shows.
 */
export function ClientPickerField({ clientId, clients, alone, className }: { clientId: string; clients: PickerClient[]; alone: "name" | "none"; className?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  useEffect(() => {
    document.cookie = `${LAST_CLIENT_COOKIE}=${encodeURIComponent(clientId)}; path=/app; max-age=31536000; samesite=lax`;
  }, [clientId]);

  if (clients.length < 2) {
    const me = clients.find((c) => c.id === clientId);
    return alone === "name" && me ? <p className={cx("text-body-regular text-text-secondary", className)}>{me.name}</p> : null;
  }

  return (
    <Pick
      ariaLabel="Switch client"
      value={clientId}
      onChange={(id) => {
        if (!id || id === clientId) return;
        const href = switchClientHref(window.location.pathname, window.location.search, id);
        start(() => router.push(href));
      }}
      options={clients.map((c) => ({ id: c.id, label: c.code ? `${c.name} · ${c.code}` : c.name }))}
      placeholder="Search clients"
      size="sm"
      className={cx("w-72 max-w-full", pending && "opacity-60", className)}
    />
  );
}
