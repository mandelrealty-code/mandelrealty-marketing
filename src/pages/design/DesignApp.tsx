import { useMemo } from "react";
import { pmGet, pmPost } from "../clients/api";
import { DesignWorkspace, type DesignApi } from "./DesignWorkspace";

/** Partner side of the designer workspace (Shane and Ryan). Everything the designer sees, plus approval, client link, ordering and impact. */
export default function DesignApp() {
  const api = useMemo<DesignApi>(
    () => ({
      list: () => pmGet("design") as never,
      project: (id) => pmGet("design", { id }) as never,
      inputs: (id) => pmGet("design", { id, view: "inputs" }) as never,
      run: (op, body) => pmPost("design", { ...body, op }),
      ledger: () => pmGet("design", { view: "ledger" }) as never,
      units: () => pmGet("design", { view: "units" }) as never,
      designers: () => pmGet("design", { view: "designers" }) as never,
    }),
    [],
  );
  return (
    <div style={{ height: "100%", overflowY: "auto", background: "#fff" }}>
      <DesignWorkspace role="partner" api={api} />
    </div>
  );
}
