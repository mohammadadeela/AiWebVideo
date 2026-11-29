import { DashboardClient } from '@/components/dashboard/DashboardClient';
import { useSeo } from '@/lib/useSeo';

import { BRAND } from '@/lib/brand';
export function DashboardPage() {
  useSeo({ title: 'Workspace', description: `Your ${BRAND.name} production workspace.`, path: '/dashboard', noindex: true });
  return <DashboardClient />;
}
