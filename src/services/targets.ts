export type TargetProgress = { percent: number; completed: boolean };

/** Percent is rounded down so 99.6% never reads as finished. It can pass 100. */
export function targetProgress(target: number, completed: number): TargetProgress {
  if (target <= 0) return { percent: 0, completed: false };
  return { percent: Math.floor((completed / target) * 100 + 1e-9), completed: completed >= target };
}

/** Average of each target's percent (capped at 100), because products use different units. */
export function overallProgress(targets: { target: number; completed: number }[]): number {
  if (targets.length === 0) return 0;
  const total = targets.reduce(
    (sum, t) => sum + Math.min(100, targetProgress(t.target, t.completed).percent),
    0,
  );
  return Math.floor(total / targets.length);
}
