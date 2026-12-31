import type { IconName } from "@ui/Icon";
import { PIPE_KINDS } from "@features/pipes/rules/config";
import { formatAmount } from "@/lib/format";
import type { SettlementEntry } from "@features/transactions/history/events/event-groups";

const causes: Record<SettlementEntry["cause"], string> = {
  manual: "Manually settled",
  spend_overflow: "Settled on spending limit",
  cron: "Scheduled settlement",
  self_destruct: "Settled before self-destruct",
};
type SettlementCoveragePresentation = {
  amountCents: number; name: string; icon: string; direction: "received" | "provided";
};

export function settlementPresentation(event: SettlementEntry) {
  if (event.type === "settlement_coverage") {
    return { marker: event.type, title: "Coverage provided", coverageOnly: true };
  }
  // Older self-destruct events also settled the source. Keep their recorded outcome.
  if (event.cause === "self_destruct" && event.coverage &&
      event.after.fed === event.before.fed &&
      event.after.pendingFedAdjustment === event.before.pendingFedAdjustment &&
      event.after.spent === event.before.spent - event.coverage.amountCents) {
    return { marker: "coverage_received", title: "Coverage before self-destruct", coverageOnly: true } as const;
  }
  return { marker: event.type, title: causes[event.cause], coverageOnly: false };
}

export function causeIcon(event: SettlementEntry): IconName {
  return event.cause === "manual" ? "gesture-tap-hold"
    : PIPE_KINDS[event.cause].icon;
}

export function coverageDescription(coverage: SettlementCoveragePresentation) {
  return `${formatAmount(coverage.amountCents)} covered ${coverage.direction === "received" ? "by" : "for"} ${coverage.name}`;
}

export function storedCoverage(event: SettlementEntry): SettlementCoveragePresentation | undefined {
  return event.coverage ? { ...event.coverage, direction: event.type === "settlement_coverage" ? "provided" : "received" } : undefined;
}
