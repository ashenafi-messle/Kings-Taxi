import {
  DashboardKPISummary,
  RevenueChartDataPoint,
  HourlyRideVolume,
  DriverStatusDistribution,
  RecentActivityItem,
  SystemServiceHealth,
} from '../types';
import { apiRequest } from './apiClient';

export interface DashboardOverviewResponse {
  kpis: DashboardKPISummary;
  trends: {
    revenue: RevenueChartDataPoint[];
    passengerRegistrations: Array<{ date: string; count: number }>;
    driverRegistrations: Array<{ date: string; count: number }>;
    rides: Array<{ date: string; day: string; requests: number; completed: number; cancelled: number }>;
    hourlyVolume: HourlyRideVolume[];
  };
  driverDistribution: DriverStatusDistribution[];
  recentActivity: RecentActivityItem[];
  systemHealth: SystemServiceHealth[];
  metadata: Record<string, unknown>;
}

export const dashboardService = {
  async getOverview(
    preset: 'today' | '7d' | '30d' | 'month' | 'custom' = '30d',
    from?: string,
    to?: string
  ): Promise<DashboardOverviewResponse> {
    const query = new URLSearchParams({ preset });
    if (from) query.set('from', from);
    if (to) query.set('to', to);

    const result = await apiRequest<DashboardOverviewResponse>(
      `/admin/dashboard/overview?${query.toString()}`
    );
    if (!result.success || !result.data) {
      throw new Error(result.error || 'Unable to retrieve dashboard overview');
    }
    return result.data;
  },
};
