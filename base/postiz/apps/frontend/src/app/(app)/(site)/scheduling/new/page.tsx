// SPDX-License-Identifier: AGPL-3.0-or-later
import { Metadata } from 'next';
import { ScheduleNewPanel } from '@gitroom/frontend/components/scheduling/schedule-new-panel';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'New schedule · Somedia',
  description: 'Schedule a multi-account post with anti-ban variation.',
};

export default function ScheduleNewRoute() {
  return (
    <div className="p-[20px] min-h-full overflow-y-auto">
      <ScheduleNewPanel />
    </div>
  );
}
