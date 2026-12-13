// Two-way Pinboard sync every 5 minutes (cron runs in UTC; the interval is the same in any zone).
import { runSync } from '../../server/pinboard/index.js';

export default async () => {
  const status = await runSync();
  if (status.lastError) console.error('Pinboard sync failed:', status.lastError);
};

export const config = { schedule: '*/5 * * * *' };
