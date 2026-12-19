import { CRON_ANCHOR_HOUR } from "../domain/scheduling";
import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.monthly(
  "cleanup expired sessions",
  { day: 1, hourUTC: 3, minuteUTC: 0 },
  internal.sessions.cleanupExpired,
  {},
);
crons.daily(
  "run daily accounting",
  { hourUTC: CRON_ANCHOR_HOUR, minuteUTC: 0 },
  internal.pipes.runDailyAccounting,
  {},
);
crons.daily(
  "cleanup stale transaction titles",
  { hourUTC: 4, minuteUTC: 0 },
  internal.transactions.cleanupStaleTitleUsage,
  {},
);
crons.daily(
  "cleanup orphaned profile pictures",
  { hourUTC: 4, minuteUTC: 0 },
  internal.profile.cleanupOrphanedProfilePictures,
  {},
);

export default crons;
