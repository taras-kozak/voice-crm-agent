// What changed between two runs, call by call.
import { rates, type CallRate, type RunRecord } from "./run-record.ts";

function described(rate: CallRate | undefined): string {
  if (rate === undefined) {
    return "not played";
  }
  const failures = Object.entries(rate.failures)
    .map(([name, count]) => `${name} ${count}`)
    .toSorted()
    .join(", ");
  const apart = rate.notAsWritten > 0 ? `, ${rate.notAsWritten} not as written` : "";
  return `${rate.passes} of ${rate.plays}${apart}${failures === "" ? "" : ` (${failures})`}`;
}

function header(name: string, run: RunRecord): string {
  const stopped = run.stopped ? ", stopped" : "";
  return `${name}: ${run.time}, commit ${run.commit}, model ${run.model}, ${run.runs} plays${stopped}`;
}

export function comparisonOf(before: RunRecord, after: RunRecord): string[] {
  const earlier = new Map(rates(before).map((rate) => [rate.call, rate]));
  const later = new Map(rates(after).map((rate) => [rate.call, rate]));
  const changed = [...new Set([...earlier.keys(), ...later.keys()])].flatMap((call) => {
    const from = described(earlier.get(call));
    const to = described(later.get(call));
    return from === to ? [] : [`  ${call}: ${from} -> ${to}`];
  });
  return [
    header("Before", before),
    header("After", after),
    ...(changed.length === 0 ? ["No call changed."] : changed),
  ];
}
