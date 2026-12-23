// Each cron tick is a separate Worker invocation with its own subrequest quota.
// Two triggers cover three workloads because Workers Free allows only five
// cron triggers per account.
export const DISCOVERY_CRON = "0 1,7,13,19 * * *";
export const SOURCE_AND_POLICY_CRON = "10,30,50 * * * *";

const POLICY_HOURS = [2, 8, 14, 20];
const POLICY_MINUTE = 30;
const SOURCE_MINUTES = [10, 30, 50];

export type CronWorkload = "discovery" | "sources" | "policy";

export function cronWorkload(cron: string, scheduledTime: number): CronWorkload {
  if (cron === DISCOVERY_CRON) return "discovery";
  return isPolicySlot(new Date(scheduledTime)) ? "policy" : "sources";
}

export function nextSourceRun(now: Date): Date {
  const candidate = new Date(now);
  candidate.setUTCSeconds(0, 0);
  do {
    candidate.setUTCMinutes(candidate.getUTCMinutes() + 1);
  } while (!SOURCE_MINUTES.includes(candidate.getUTCMinutes()) || isPolicySlot(candidate));
  return candidate;
}

function isPolicySlot(date: Date): boolean {
  return POLICY_HOURS.includes(date.getUTCHours()) && date.getUTCMinutes() === POLICY_MINUTE;
}
