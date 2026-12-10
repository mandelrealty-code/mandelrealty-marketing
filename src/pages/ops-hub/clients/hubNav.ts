import type { AdminRoute } from "../../../lib/adminRoute";
import type { AdminProductMode } from "../../clients/mode";

/** Map sidebar item ids to the HubShell `active` highlight. */
export function hubActiveFromOpsTab(opsTab: AdminRoute["opsTab"] | string | null | undefined): string {
  if (opsTab === "employees") return "team";
  if (opsTab === "month") return "revenue";
  if (opsTab === "sops" || !opsTab) return "sops";
  if (opsTab === "clients") return "clients";
  if (opsTab === "properties") return "properties";
  if (opsTab === "settings") return "settings";
  return "sops";
}

/** Highlight for the persistent shell across OPS / CRM / Onboarding / Copilot / Dashboard. */
export function hubActiveFromRoute(route: Pick<AdminRoute, "mode" | "opsTab">): string {
  if (route.mode === "dashboard") return "dashboard";
  if (route.mode === "crm") return "crm";
  if (route.mode === "onboarding") return "onboarding";
  if (route.mode === "reports") return "reports";
  if (route.mode === "design") return "design";
  if (route.mode === "copilot") return "copilot";
  return hubActiveFromOpsTab(route.opsTab);
}

export type HubNavHost = {
  route: AdminRoute;
  setRoute: (next: AdminRoute, opts?: { push?: boolean }) => void;
  onModeChange: (mode: AdminProductMode, patch?: Partial<AdminRoute>) => void;
};

/** Shared sidebar navigation used by every OPS hub page. */
export function navigateHub(host: HubNavHost, id: string) {
  const { route, setRoute, onModeChange } = host;
  if (id === "dashboard") return onModeChange("dashboard");
  if (id === "crm") return onModeChange("crm");
  if (id === "copilot") return onModeChange("copilot");
  if (id === "onboarding") return onModeChange("onboarding");
  if (id === "reports") return onModeChange("reports");
  if (id === "design") return onModeChange("design");

  const opsTab: AdminRoute["opsTab"] =
    id === "sops"
      ? "sops"
      : id === "team"
        ? "employees"
        : id === "revenue"
          ? "month"
          : id === "properties"
            ? "properties"
            : id === "clients"
              ? "clients"
              : id === "settings"
                ? "settings"
                : "sops";

  setRoute(
    {
      ...route,
      mode: "ops",
      opsTab,
      propertyId: null,
      clientId: null,
      clientEdit: false,
      createClient: false,
      hstClientId: null,
      employeeId: null,
      monthEnd: false,
    },
    { push: true },
  );
}

export const OPS_SB_KEY = "mrg-ops-sb";
