import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Receipt,
  RefreshCw,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react-native';
import { CardShadow, Colors, Radius, Spacing } from '../../src/theme/tokens';
import { useDriverStore } from '../../src/store/useDriverStore';
import {
  DriverEarningDetailDto,
  DriverEarningHistoryItemDto,
  driverEarningsService,
  DriverEarningsOverviewDto,
  EarningsPeriodFilter,
} from '../../src/services/driverEarningsService';

const PERIOD_OPTIONS: Array<{ key: EarningsPeriodFilter; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This Week' },
  { key: 'month', label: 'This Month' },
  { key: 'all', label: 'All' },
];

function formatMoney(amount: number, currency = 'ETB'): string {
  return `${currency} ${amount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatAddisDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Addis_Ababa',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatTxTypeLabel(type: string): string {
  switch (type) {
    case 'TRIP_EARNING':
      return 'Trip Earning';
    case 'PLATFORM_COMMISSION':
      return 'Platform Fee';
    case 'ADJUSTMENT_CREDIT':
      return 'Adjustment Credit';
    case 'ADJUSTMENT_DEBIT':
      return 'Adjustment Debit';
    case 'REFUND_REVERSAL':
      return 'Refund Reversal';
    default:
      return type;
  }
}

function statusBadgeColors(status: string): { bg: string; text: string } {
  if (status === 'CONFIRMED') return { bg: '#DCFCE7', text: '#15803D' };
  if (status === 'PENDING') return { bg: '#FEF3C7', text: '#B45309' };
  return { bg: '#FEE2E2', text: '#B91C1C' };
}

export default function EarningsScreen() {
  const isAuthenticated = useDriverStore((s) => s.auth.isAuthenticated);
  const earningsInvalidationVersion = useDriverStore((s) => s.earningsInvalidationVersion);

  const [period, setPeriod] = useState<EarningsPeriodFilter>('all');
  const [overview, setOverview] = useState<DriverEarningsOverviewDto | null>(null);
  const [history, setHistory] = useState<DriverEarningHistoryItemDto[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [periodTotal, setPeriodTotal] = useState(0);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedDetail, setSelectedDetail] = useState<DriverEarningDetailDto | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);

  const inFlightRef = useRef(false);
  const isFirstFocusRef = useRef(true);

  const fetchEarnings = useCallback(
    async (targetPeriod: EarningsPeriodFilter, targetPage = 1, mode: 'initial' | 'refresh' | 'more' = 'initial') => {
      if (!isAuthenticated || inFlightRef.current) return;
      inFlightRef.current = true;
      if (mode === 'initial') setIsLoading(true);
      if (mode === 'refresh') setIsRefreshing(true);
      if (mode === 'more') setIsLoadingMore(true);
      if (mode !== 'more') setError(null);

      try {
        const [ovRes, histRes] = await Promise.all([
          mode === 'more' && overview ? Promise.resolve(overview) : driverEarningsService.getOverview(),
          driverEarningsService.getHistory({ period: targetPeriod, page: targetPage, limit: 15 }),
        ]);

        setOverview(ovRes);
        setPage(histRes.pagination.page);
        setTotalPages(histRes.pagination.totalPages);
        setPeriodTotal(histRes.periodTotal);
        setHistory((prev) => (targetPage === 1 ? histRes.items : [...prev, ...histRes.items]));
      } catch (err: any) {
        setError(err?.message || 'Unable to load earnings from the server.');
      } finally {
        inFlightRef.current = false;
        setIsLoading(false);
        setIsRefreshing(false);
        setIsLoadingMore(false);
      }
    },
    [isAuthenticated, overview]
  );

  // Initial load & period change
  useEffect(() => {
    void fetchEarnings(period, 1, 'initial');
  }, [period, earningsInvalidationVersion]);

  // Refresh when returning to tab focus (skip initial mount to avoid duplicate fetch)
  useFocusEffect(
    useCallback(() => {
      if (isFirstFocusRef.current) {
        isFirstFocusRef.current = false;
        return;
      }
      void fetchEarnings(period, 1, 'refresh');
    }, [period])
  );

  // Refresh when app returns to foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void fetchEarnings(period, 1, 'refresh');
      }
    });
    return () => sub.remove();
  }, [period]);

  const handleOpenDetail = async (itemId: string) => {
    setIsLoadingDetail(true);
    try {
      const detail = await driverEarningsService.getTransactionDetail(itemId);
      setSelectedDetail(detail);
    } catch {
      // Keep list intact if detail fetch fails
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const currency = overview?.currency || 'ETB';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void fetchEarnings(period, 1, 'refresh')}
            tintColor={Colors.primaryBlack}
          />
        }
      >
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.title}>Earnings Overview</Text>
            <Text style={styles.subtitle}>
              Verified ledger balances • Africa/Addis_Ababa
            </Text>
          </View>
          <Pressable
            onPress={() => void fetchEarnings(period, 1, 'refresh')}
            style={styles.refreshIconBtn}
            accessibilityLabel="Refresh earnings"
          >
            <RefreshCw size={17} color={Colors.primaryBlack} />
          </Pressable>
        </View>

        {isLoading && !overview ? (
          <View style={styles.stateCard}>
            <ActivityIndicator size="large" color={Colors.primaryBlack} />
            <Text style={styles.stateTitle}>Loading verified earnings...</Text>
          </View>
        ) : error && !overview ? (
          <View style={styles.stateCard}>
            <AlertTriangle size={28} color="#B91C1C" />
            <Text style={styles.stateTitle}>Unable to Load Earnings</Text>
            <Text style={styles.stateSubtitle}>{error}</Text>
            <Pressable
              onPress={() => void fetchEarnings(period, 1, 'initial')}
              style={styles.retryBtn}
            >
              <Text style={styles.retryBtnText}>Retry</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {error ? (
              <View style={styles.inlineErrorBanner}>
                <AlertTriangle size={16} color="#B91C1C" />
                <Text style={styles.inlineErrorText}>{error}</Text>
                <Pressable onPress={() => void fetchEarnings(period, 1, 'refresh')}>
                  <Text style={styles.inlineRetry}>Retry</Text>
                </Pressable>
              </View>
            ) : null}

            {/* Authoritative Hero Card */}
            <View style={styles.heroCard}>
              <View style={styles.heroTop}>
                <Text style={styles.heroLabel}>Available Confirmed Balance</Text>
                <Wallet size={20} color={Colors.lightSilver} />
              </View>
              <Text style={styles.heroValue}>
                {formatMoney(overview?.availableBalance ?? 0, currency)}
              </Text>
              <View style={styles.heroSplitRow}>
                <View style={styles.heroSplitItem}>
                  <Text style={styles.heroSplitLabel}>Total Net Confirmed</Text>
                  <Text style={styles.heroSplitValue}>
                    {formatMoney(overview?.totalEarnings ?? 0, currency)}
                  </Text>
                </View>
                <View style={styles.heroDivider} />
                <View style={styles.heroSplitItem}>
                  <Text style={styles.heroSplitLabel}>Pending Settlement</Text>
                  <Text style={styles.heroSplitValue}>
                    {formatMoney(overview?.pendingEarnings ?? 0, currency)}
                  </Text>
                </View>
              </View>
              <View style={styles.heroFooter}>
                <TrendingUp size={14} color={Colors.primarySilver} />
                <Text style={styles.heroMeta}>
                  {overview?.completedTrips ?? 0} confirmed trips
                  {(overview?.pendingTrips ?? 0) > 0
                    ? ` • ${overview?.pendingTrips} pending confirmation`
                    : ''}
                </Text>
              </View>
            </View>

            {/* Period Breakdown Cards */}
            <View style={styles.periodGrid}>
              <View style={styles.periodCard}>
                <Text style={styles.periodLabel}>Today</Text>
                <Text style={styles.periodValue}>
                  {formatMoney(overview?.todayEarnings ?? 0, currency)}
                </Text>
                <Text style={styles.periodTrips}>{overview?.todayTrips ?? 0} trips</Text>
              </View>
              <View style={styles.periodCard}>
                <Text style={styles.periodLabel}>This Week</Text>
                <Text style={styles.periodValue}>
                  {formatMoney(overview?.weekEarnings ?? 0, currency)}
                </Text>
                <Text style={styles.periodTrips}>{overview?.weekTrips ?? 0} trips</Text>
              </View>
              <View style={styles.periodCard}>
                <Text style={styles.periodLabel}>This Month</Text>
                <Text style={styles.periodValue}>
                  {formatMoney(overview?.monthEarnings ?? 0, currency)}
                </Text>
                <Text style={styles.periodTrips}>{overview?.monthTrips ?? 0} trips</Text>
              </View>
            </View>

            {/* Period Filter Tabs */}
            <View style={styles.filterRow}>
              {PERIOD_OPTIONS.map((opt) => {
                const active = period === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => setPeriod(opt.key)}
                    style={[styles.filterPill, active && styles.filterPillActive]}
                  >
                    <Text style={[styles.filterText, active && styles.filterTextActive]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Ledger History</Text>
              <Text style={styles.sectionTotal}>
                Period Net: {formatMoney(periodTotal, currency)}
              </Text>
            </View>

            {history.length > 0 ? (
              <>
                {history.map((item) => {
                  const badge = statusBadgeColors(item.status);
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => void handleOpenDetail(item.id)}
                      style={styles.txRow}
                    >
                      <View style={{ flex: 1, paddingRight: Spacing.sm }}>
                        <Text style={styles.txName}>
                          {formatTxTypeLabel(item.transactionType)}
                          {item.tripReference ? ` • ${item.tripReference}` : ''}
                        </Text>
                        <Text style={styles.txMeta} numberOfLines={1}>
                          {item.description}
                        </Text>
                        <View style={styles.txSubRow}>
                          <Text style={styles.txDate}>{formatAddisDateTime(item.effectiveAt)}</Text>
                          <View style={[styles.statusBadge, { backgroundColor: badge.bg }]}>
                            <Text style={[styles.statusBadgeText, { color: badge.text }]}>
                              {item.status}
                            </Text>
                          </View>
                        </View>
                      </View>
                      <Text
                        style={[
                          styles.txAmount,
                          item.netAmount < 0 && { color: '#B91C1C' },
                        ]}
                      >
                        {item.netAmount >= 0 ? '+' : ''}
                        {formatMoney(item.netAmount, item.currency)}
                      </Text>
                    </Pressable>
                  );
                })}

                {page < totalPages && (
                  <Pressable
                    onPress={() => void fetchEarnings(period, page + 1, 'more')}
                    disabled={isLoadingMore}
                    style={styles.loadMoreBtn}
                  >
                    {isLoadingMore ? (
                      <ActivityIndicator size="small" color={Colors.primaryBlack} />
                    ) : (
                      <Text style={styles.loadMoreText}>Load More Transactions</Text>
                    )}
                  </Pressable>
                )}
              </>
            ) : (
              <View style={styles.emptyCard}>
                <Receipt size={28} color={Colors.secondaryText} />
                <Text style={styles.emptyTitle}>No Earnings Recorded</Text>
                <Text style={styles.emptyText}>
                  Completed eligible trips for this period will appear here automatically.
                </Text>
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* Transaction Detail Modal */}
      <Modal
        visible={Boolean(selectedDetail) || isLoadingDetail}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedDetail(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Transaction Details</Text>
              <Pressable onPress={() => setSelectedDetail(null)} style={styles.closeBtn}>
                <X size={18} color={Colors.primaryBlack} />
              </Pressable>
            </View>
            {isLoadingDetail ? (
              <ActivityIndicator size="large" color={Colors.primaryBlack} style={{ marginVertical: 24 }} />
            ) : selectedDetail ? (
              <View style={styles.detailBody}>
                <Text style={styles.detailAmount}>
                  {formatMoney(selectedDetail.netAmount, selectedDetail.currency)}
                </Text>
                <Text style={styles.detailSub}>
                  {formatTxTypeLabel(selectedDetail.transactionType)} • {selectedDetail.status}
                </Text>

                <View style={styles.detailRow}>
                  <Text style={styles.detailKey}>Gross Fare</Text>
                  <Text style={styles.detailVal}>
                    {formatMoney(selectedDetail.grossAmount, selectedDetail.currency)}
                  </Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailKey}>Platform Commission</Text>
                  <Text style={styles.detailVal}>
                    {formatMoney(selectedDetail.commissionAmount, selectedDetail.currency)}
                  </Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailKey}>Payment Method</Text>
                  <Text style={styles.detailVal}>{selectedDetail.paymentMethod || 'N/A'}</Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailKey}>Effective Time</Text>
                  <Text style={styles.detailVal}>
                    {formatAddisDateTime(selectedDetail.effectiveAt)}
                  </Text>
                </View>
                {selectedDetail.tripSummary ? (
                  <>
                    <View style={styles.detailRow}>
                      <Text style={styles.detailKey}>Trip Reference</Text>
                      <Text style={styles.detailVal}>{selectedDetail.tripSummary.bookingReference}</Text>
                    </View>
                    <View style={styles.detailRow}>
                      <Text style={styles.detailKey}>Route</Text>
                      <Text style={[styles.detailVal, { maxWidth: '62%', textAlign: 'right' }]}>
                        {selectedDetail.tripSummary.pickupLocation} →{' '}
                        {selectedDetail.tripSummary.destinationLocation}
                      </Text>
                    </View>
                  </>
                ) : null}
              </View>
            ) : null}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: Colors.screenBg },
  content: { padding: Spacing.lg, paddingBottom: 32 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: Spacing.lg,
  },
  title: { fontSize: 21, fontWeight: '800', color: Colors.primaryBlack },
  subtitle: { fontSize: 12.5, color: Colors.secondaryText, marginTop: 2 },
  refreshIconBtn: {
    width: 38,
    height: 38,
    borderRadius: Radius.md,
    backgroundColor: Colors.cardWhite,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateCard: {
    backgroundColor: Colors.cardWhite,
    borderRadius: Radius.xl,
    padding: Spacing.xl,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 10,
  },
  stateTitle: { fontSize: 15, fontWeight: '700', color: Colors.primaryBlack },
  stateSubtitle: { fontSize: 13, color: Colors.secondaryText, textAlign: 'center' },
  retryBtn: {
    marginTop: 6,
    backgroundColor: Colors.primaryBlack,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: Radius.md,
  },
  retryBtnText: { color: Colors.cardWhite, fontWeight: '700', fontSize: 13 },
  inlineErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.md,
  },
  inlineErrorText: { flex: 1, fontSize: 12, color: '#991B1B' },
  inlineRetry: { fontSize: 12, fontWeight: '800', color: '#991B1B' },
  heroCard: {
    backgroundColor: Colors.primaryBlack,
    borderRadius: Radius.xl,
    padding: Spacing.xl,
    marginBottom: Spacing.md,
    ...CardShadow,
  },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroLabel: {
    color: Colors.primarySilver,
    fontSize: 12.5,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  heroValue: {
    color: Colors.cardWhite,
    fontSize: 30,
    fontWeight: '800',
    marginTop: Spacing.sm,
  },
  heroSplitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: '#262930',
  },
  heroSplitItem: { flex: 1 },
  heroSplitLabel: { color: Colors.primarySilver, fontSize: 11 },
  heroSplitValue: { color: Colors.cardWhite, fontSize: 14, fontWeight: '700', marginTop: 2 },
  heroDivider: { width: 1, height: 28, backgroundColor: '#262930', marginHorizontal: Spacing.md },
  heroFooter: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: Spacing.md },
  heroMeta: { color: Colors.lightSilver, fontSize: 12.5, fontWeight: '500' },
  periodGrid: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  periodCard: {
    flex: 1,
    backgroundColor: Colors.cardWhite,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  periodLabel: { fontSize: 11, fontWeight: '700', color: Colors.secondaryText },
  periodValue: { fontSize: 13.5, fontWeight: '800', color: Colors.primaryBlack, marginTop: 4 },
  periodTrips: { fontSize: 11, color: Colors.secondaryText, marginTop: 2 },
  filterRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    marginBottom: Spacing.md,
  },
  filterPill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: Radius.md,
    backgroundColor: Colors.cardWhite,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
  },
  filterPillActive: {
    backgroundColor: Colors.primaryBlack,
    borderColor: Colors.primaryBlack,
  },
  filterText: { fontSize: 12, fontWeight: '700', color: Colors.secondaryText },
  filterTextActive: { color: Colors.cardWhite },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: Colors.primaryBlack },
  sectionTotal: { fontSize: 12, fontWeight: '700', color: Colors.secondaryText },
  txRow: {
    backgroundColor: Colors.cardWhite,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  txName: { fontSize: 13.5, fontWeight: '700', color: Colors.primaryBlack },
  txMeta: { fontSize: 12, color: Colors.secondaryText, marginTop: 2 },
  txSubRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  txDate: { fontSize: 11, color: Colors.secondaryText },
  statusBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  statusBadgeText: { fontSize: 10, fontWeight: '800' },
  txAmount: { fontSize: 14.5, fontWeight: '800', color: Colors.primaryBlack },
  loadMoreBtn: {
    marginTop: Spacing.sm,
    paddingVertical: 12,
    borderRadius: Radius.md,
    backgroundColor: Colors.cardWhite,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
  },
  loadMoreText: { fontSize: 13, fontWeight: '700', color: Colors.primaryBlack },
  emptyCard: {
    backgroundColor: Colors.cardWhite,
    borderRadius: Radius.lg,
    padding: Spacing.xl,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 6,
  },
  emptyTitle: { fontSize: 14.5, fontWeight: '700', color: Colors.primaryBlack },
  emptyText: { color: Colors.secondaryText, fontSize: 12.5, textAlign: 'center' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,17,21,0.55)',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  modalCard: {
    backgroundColor: Colors.cardWhite,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: Colors.primaryBlack },
  closeBtn: { padding: 4 },
  detailBody: { gap: 10 },
  detailAmount: { fontSize: 24, fontWeight: '800', color: Colors.primaryBlack, textAlign: 'center' },
  detailSub: { fontSize: 12.5, color: Colors.secondaryText, textAlign: 'center', marginBottom: 8 },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  detailKey: { fontSize: 12.5, color: Colors.secondaryText, fontWeight: '600' },
  detailVal: { fontSize: 12.5, color: Colors.primaryBlack, fontWeight: '700' },
});
