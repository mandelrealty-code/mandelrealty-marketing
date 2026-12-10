import { useMemo } from "react";
import { DesignWorkspace, type DesignApi } from "../design/DesignWorkspace";

async function teamGet<T>(op: string, extra?: Record<string, string>): Promise<T> {
  const params = new URLSearchParams({ op, ...extra });
  const res = await fetch(`/api/team?${params}`, { credentials: "include" });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

async function teamPost<T>(op: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`/api/team?op=${encodeURIComponent(op)}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, op }),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

type Props = { user: { display_name: string; first_name: string } };

/** The designer sees only the projects assigned to them. No owner contact, billing or other clients. */
export function DesignerPortal({ user }: Props) {
  const api = useMemo<DesignApi>(
    () => ({
      list: () => teamGet("design_projects"),
      project: (id) => teamGet("design_project", { id }),
      inputs: (id) => teamGet("design_inputs", { id }),
      // "op" routes the request; the design action travels as "action".
      run: (action, body) => teamPost("design_do", { ...body, action }),
    }),
    [],
  );
  return (
    <div>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 20px", borderBottom: "1px solid rgb(0 0 0 / .11)", fontFamily: "Inter,system-ui,sans-serif" }}>
        <b style={{ color: "#18181b" }}>Mandel Realty Group</b>
        <span style={{ color: "#71717a", fontSize: 13 }}>{user.display_name || user.first_name} — Designer</span>
      </header>
      <DesignWorkspace role="designer" api={api} />
    </div>
  );
}
