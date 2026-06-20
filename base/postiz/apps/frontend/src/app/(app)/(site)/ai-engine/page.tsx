// SPDX-License-Identifier: AGPL-3.0-or-later
// Somedia — AI generate page (workspace-scoped). Topic → 5 hooks → caption.

import { Metadata } from 'next';
import { GeneratePanel } from '@gitroom/frontend/components/ai-engine/generate-panel';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'AI Generate · Somedia',
  description: 'Generate hooks, captions, and images with AI.',
};

export default function GenerateRoute() {
  return (
    <div className="p-[20px] min-h-full overflow-y-auto">
      <GeneratePanel />
    </div>
  );
}
