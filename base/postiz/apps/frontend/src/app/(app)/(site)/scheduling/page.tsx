// SPDX-License-Identifier: AGPL-3.0-or-later
import { Metadata } from 'next';
import { ScheduleCalendarPanel } from '@gitroom/frontend/components/scheduling/calendar-panel';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Schedule · Somedia',
  description: 'Multi-account scheduled posts with anti-ban variation.',
};

export default function ScheduleRoute() {
  return (
    <div className="p-[20px] min-h-full overflow-y-auto">
      <ScheduleCalendarPanel />
    </div>
  );
}
