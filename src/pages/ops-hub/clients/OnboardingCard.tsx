import { useEffect, useState } from "react";
import { pmGet } from "../../clients/api";
import { Icon } from "./icons";

type Unit = { id: string; address: string; stage: string; live: boolean; started_on: string };

/** The client's units in onboarding, linked by the client picker on the Onboarding screen. Hidden when none. */
export function OnboardingCard({ clientId }: { clientId: string }) {
  const [units, setUnits] = useState<Unit[]>([]);
  useEffect(() => {
    pmGet<{ units: Unit[] }>("onboarding", { op: "for_client", client_id: clientId })
      .then((d) => setUnits(d.units ?? []))
      .catch(() => setUnits([]));
  }, [clientId]);
  if (!units.length) return null;
  return (
    <div className="card">
      <div className="cardhead">
        <h3>
          <Icon name="clip" className="i sm" />
          Onboarding
        </h3>
      </div>
      {units.map((u) => (
        <a
          key={u.id}
          href="/onboarding"
          className="row"
          style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "12px 16px", textDecoration: "none", color: "inherit" }}
        >
          <b>{u.address}</b>
          <span className="meta">{u.live ? "Live" : u.stage}</span>
        </a>
      ))}
    </div>
  );
}
