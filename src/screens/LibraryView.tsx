import {
  AlertTriangle,
  Check,
  ChevronDown,
  History,
  Layers3,
  LayoutGrid,
  List,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SpoolCard } from '../components/SpoolCard';
import { colors, radii, type } from '../theme';
import type { Spool, SpoolEditorTab, SyncStatus } from '../types';

export type Filter = 'all' | 'loaded' | 'low' | 'depleted';
export type SortMode = 'default' | 'weightAsc' | 'weightDesc' | 'name';
export type ViewMode = 'grid' | 'list';

export type LibraryViewState = {
  collapsedGroups: string[];
  query: string;
  filter: Filter;
  material: string;
  sort: SortMode;
  viewMode: ViewMode;
};

export const defaultLibraryViewState: LibraryViewState = {
  collapsedGroups: [],
  query: '',
  filter: 'all',
  material: 'all',
  sort: 'default',
  viewMode: 'grid',
};

const sortOptions: { id: SortMode; label: string }[] = [
  { id: 'default', label: '默认排序' },
  { id: 'weightAsc', label: '余量从少到多' },
  { id: 'weightDesc', label: '余量从多到少' },
  { id: 'name', label: '名称排序' },
];

const materialOrder = ['PLA', 'PETG', 'ABS', 'ASA', 'TPU', 'PC', 'PA', '其他'];

function materialGroup(spool: Spool) {
  const value = `${spool.filamentType || ''} ${spool.filamentName || ''}`.toUpperCase();
  if (value.includes('PLA')) return 'PLA';
  if (value.includes('PETG')) return 'PETG';
  if (value.includes('ABS')) return 'ABS';
  if (value.includes('ASA')) return 'ASA';
  if (value.includes('TPU')) return 'TPU';
  if (value.includes('PC')) return 'PC';
  if (value.includes('PA')) return 'PA';
  return '其他';
}

type Props = {
  state: LibraryViewState;
  spools: Spool[];
  loading: boolean;
  refreshing: boolean;
  error: string;
  syncStatus: SyncStatus;
  onRefresh: () => void;
  onOpenPrintHistory: () => void;
  onOpenSpool: (spool: Spool, tab?: SpoolEditorTab) => void;
  onStateChange: (state: LibraryViewState) => void;
};

export function LibraryView({
  state,
  spools,
  loading,
  refreshing,
  error,
  syncStatus,
  onRefresh,
  onOpenSpool,
  onOpenPrintHistory,
  onStateChange,
}: Props) {
  const { width } = useWindowDimensions();
  const contentWidth = Math.min(width - 48, 1200);
  const columns = contentWidth >= 1000 ? 3 : contentWidth >= 680 ? 2 : 1;
  const compact = contentWidth < 680;
  const { collapsedGroups, filter, material, query, sort, viewMode } = state;
  const [sortOpen, setSortOpen] = useState(false);
  const syncing = loading || refreshing;
  const updateState = (patch: Partial<LibraryViewState>) => {
    onStateChange({ ...state, ...patch });
  };
  const toggleGroup = (group: string) => {
    const collapsed = collapsedGroups.includes(group);
    updateState({
      collapsedGroups: collapsed
        ? collapsedGroups.filter((item) => item !== group)
        : [...collapsedGroups, group],
    });
  };
  const availableMaterials = useMemo(
    () => materialOrder.filter((item) => spools.some((spool) => materialGroup(spool) === item)),
    [spools],
  );

  useEffect(() => {
    if (material !== 'all' && !availableMaterials.includes(material)) {
      onStateChange({ ...state, material: 'all' });
    }
  }, [availableMaterials, material, onStateChange, state]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return spools.filter((spool) => {
      const depleted = (spool.netWeight || 0) <= 0;
      if (filter === 'depleted' && !depleted) return false;
      if (filter !== 'depleted' && depleted) return false;
      if (filter === 'loaded' && !spool.inPrinter) return false;
      if (filter === 'low' && (spool.netWeight || 0) > 250) return false;
      if (material !== 'all' && materialGroup(spool) !== material) return false;
      if (!normalized) return true;
      return [
        spool.displayName,
        spool.filamentName,
        spool.filamentVendor,
        spool.filamentType,
        spool.color,
        ...(spool.colors || []),
        spool.note,
        spool.deviceName,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(normalized));
    });
  }, [filter, material, query, spools]);

  const grouped = useMemo(() => {
    const map = new Map<string, Spool[]>();
    const sorted = [...filtered].sort((left, right) => {
      if (sort === 'weightAsc') return (left.netWeight || 0) - (right.netWeight || 0);
      if (sort === 'weightDesc') return (right.netWeight || 0) - (left.netWeight || 0);
      if (sort === 'name') {
        return (left.displayName || left.filamentName || '').localeCompare(
          right.displayName || right.filamentName || '',
          'zh-CN',
        );
      }
      return 0;
    });
    for (const spool of sorted) {
      const group = materialGroup(spool);
      map.set(group, [...(map.get(group) || []), spool]);
    }
    return [...map.entries()].sort(([left], [right]) => {
      const leftIndex = materialOrder.indexOf(left);
      const rightIndex = materialOrder.indexOf(right);
      if (leftIndex >= 0 || rightIndex >= 0) {
        return (leftIndex < 0 ? 999 : leftIndex) - (rightIndex < 0 ? 999 : rightIndex);
      }
      return left.localeCompare(right);
    });
  }, [filtered, sort]);

  const activeSpools = spools.filter((spool) => (spool.netWeight || 0) > 0);
  const depletedCount = spools.length - activeSpools.length;
  const total = activeSpools.reduce((sum, spool) => sum + (spool.netWeight || 0), 0);
  const loadedCount = activeSpools.filter((spool) => spool.inPrinter).length;
  const lowCount = activeSpools.filter((spool) => (spool.netWeight || 0) <= 250).length;
  const materials = new Set(activeSpools.map(materialGroup)).size;
  const sortLabel = sortOptions.find((option) => option.id === sort)?.label || '排序';

  return (
    <ScrollView
      contentContainerStyle={styles.scroll}
      refreshControl={
        <RefreshControl
          colors={[colors.primary]}
          enabled={!syncing}
          onRefresh={onRefresh}
          refreshing={refreshing}
          tintColor={colors.primary}
        />
      }
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.content}>
        <View style={styles.headingRow}>
          <View>
            <Text style={styles.breadcrumb}>耗材管理</Text>
            <Text style={styles.title}>耗材库</Text>
          </View>
          <View style={styles.headingActions}>
            {!compact ? (
              <View style={styles.search}>
                <Search color={colors.muted} size={17} strokeWidth={1.7} />
                <TextInput
                  accessibilityLabel="搜索耗材"
                  onChangeText={(query) => updateState({ query })}
                  placeholder="搜索品牌、类型或颜色"
                  placeholderTextColor={colors.muted}
                  returnKeyType="search"
                  selectionColor={colors.primary}
                  style={styles.searchInput}
                  underlineColorAndroid="transparent"
                  value={query}
                />
              </View>
            ) : null}
            <Pressable
              accessibilityLabel="刷新耗材库"
              accessibilityRole="button"
              aria-busy={syncing}
              disabled={syncing}
              onPress={onRefresh}
              style={({ pressed }) => [styles.iconButton, syncing && styles.disabled, pressed && styles.pressed]}
            >
              <RefreshCw color={colors.ink} size={18} strokeWidth={1.7} />
            </Pressable>
            <Pressable
              accessibilityLabel="同步云端"
              accessibilityRole="button"
              aria-busy={syncing}
              disabled={syncing}
              onPress={onRefresh}
              style={({ pressed }) => [
                styles.syncButton,
                pressed && styles.syncButtonPressed,
                syncing && styles.disabled,
              ]}
            >
              {syncing ? (
                <ActivityIndicator color={colors.white} size="small" />
              ) : (
                <RefreshCw color={colors.white} size={18} strokeWidth={1.8} />
              )}
              <Text style={styles.syncText}>{syncing ? '同步中…' : '同步云端'}</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.statusRow}>
          <Text accessibilityLiveRegion="polite" style={[
            styles.syncStatus,
            syncStatus.state === 'error' && styles.syncStatusError,
          ]}>
            {syncStatus.label}
          </Text>
          <Pressable accessibilityRole="button" onPress={onOpenPrintHistory}
            style={({ pressed }) => [styles.history, pressed && styles.pressed]}>
            <History color={colors.primary} size={16} />
            <Text style={styles.historyText}>打印记录</Text>
          </Pressable>
        </View>

        {compact ? (
          <View style={[styles.search, styles.searchMobile]}>
            <Search color={colors.muted} size={17} strokeWidth={1.7} />
            <TextInput
              accessibilityLabel="搜索耗材"
              onChangeText={(query) => updateState({ query })}
              placeholder="搜索品牌、类型或颜色"
              placeholderTextColor={colors.muted}
              returnKeyType="search"
              selectionColor={colors.primary}
              style={styles.searchInput}
              underlineColorAndroid="transparent"
              value={query}
            />
          </View>
        ) : null}

        {error ? (
          <View accessibilityLiveRegion="polite" style={styles.errorBanner}>
            <AlertTriangle color={colors.danger} size={17} />
            <Text style={styles.errorText}>{error}</Text>
            <Pressable accessibilityRole="button" disabled={syncing} onPress={onRefresh}>
              <Text style={styles.retry}>重试</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={[styles.overview, compact && styles.overviewCompact]}>
          <View style={styles.overviewMain}>
            <Text style={styles.overviewLabel}>当前剩余总量</Text>
            <View style={styles.overviewValueRow}>
              <Text style={styles.overviewValue}>{(total / 1000).toFixed(2)}</Text>
              <Text style={styles.overviewUnit}>kg</Text>
            </View>
            <Text style={styles.overviewMeta}>
              {activeSpools.length} 盘可用，{lowCount} 盘低于 250 g
              {depletedCount ? `，${depletedCount} 盘已用尽` : ''}
            </Text>
          </View>
          <View style={[styles.overviewStats, compact && styles.overviewStatsCompact]}>
            <Stat compact={compact} value={loadedCount} label="已装入设备" />
            <Stat compact={compact} value={lowCount} label="低余量" />
            <Stat compact={compact} value={materials} label="材料类型" />
          </View>
        </View>

        <View style={[styles.toolbar, compact && styles.toolbarCompact]}>
          <View style={[styles.filters, compact && styles.filtersCompact]}>
            <FilterChip
              count={activeSpools.length}
              label="全部"
              active={filter === 'all'}
              onPress={() => updateState({ filter: 'all' })}
            />
            <FilterChip
              count={loadedCount}
              label="已装入"
              active={filter === 'loaded'}
              onPress={() => updateState({ filter: 'loaded' })}
            />
            <FilterChip
              count={lowCount}
              label="低余量"
              active={filter === 'low'}
              onPress={() => updateState({ filter: 'low' })}
            />
            <FilterChip
              count={depletedCount}
              label="已用尽"
              active={filter === 'depleted'}
              onPress={() => updateState({ filter: 'depleted' })}
            />
          </View>
          <View style={[styles.toolControls, compact && styles.toolControlsCompact]}>
            <Pressable
              accessibilityLabel={`排序方式：${sortLabel}`}
              onPress={() => setSortOpen(true)}
              style={({ pressed }) => [styles.sortButton, pressed && styles.pressed]}
            >
              <Text style={styles.sortText}>{sortLabel}</Text>
              <ChevronDown color={colors.muted} size={15} strokeWidth={1.7} />
            </Pressable>
            <View style={styles.viewToggle}>
              <Pressable
                accessibilityLabel="卡片视图"
                accessibilityRole="button"
                accessibilityState={{ selected: viewMode === 'grid' }}
                hitSlop={4}
                onPress={() => updateState({ viewMode: 'grid' })}
                style={[
                  styles.viewButton,
                  viewMode === 'grid' && styles.viewButtonActive,
                ]}
              >
                <LayoutGrid
                  color={viewMode === 'grid' ? colors.primary : colors.muted}
                  size={17}
                  strokeWidth={1.7}
                />
              </Pressable>
              <Pressable
                accessibilityLabel="列表视图"
                accessibilityRole="button"
                accessibilityState={{ selected: viewMode === 'list' }}
                hitSlop={4}
                onPress={() => updateState({ viewMode: 'list' })}
                style={[
                  styles.viewButton,
                  viewMode === 'list' && styles.viewButtonActive,
                ]}
              >
                <List
                  color={viewMode === 'list' ? colors.primary : colors.muted}
                  size={17}
                  strokeWidth={1.7}
                />
              </Pressable>
            </View>
          </View>
        </View>

        <View style={styles.materialChips}>
          {['all', ...availableMaterials].map((item) => (
            <FilterChip
              key={item}
              label={item === 'all' ? '全部材料' : item}
              active={material === item}
              onPress={() => updateState({ material: item })}
              subtle
            />
          ))}
        </View>

        {loading && !spools.length ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} size="large" />
            <Text style={styles.loadingText}>正在读取云端耗材库</Text>
          </View>
        ) : (
          <View style={styles.groups}>
            {grouped.map(([group, items]) => {
              const remaining = items.reduce(
                (sum, item) => sum + Math.max(0, item.netWeight || 0),
                0,
              );
              const collapsed = collapsedGroups.includes(group);
              return (
                <View key={group} style={styles.group}>
                  <Pressable
                    accessibilityHint={collapsed ? '展开该分类' : '收起该分类'}
                    accessibilityLabel={`${group} 分类`}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: !collapsed }}
                    onPress={() => toggleGroup(group)}
                    style={({ pressed }) => [
                      styles.groupHeader,
                      pressed && styles.groupHeaderPressed,
                    ]}
                  >
                    <View style={styles.groupTitleRow}>
                      <Layers3 color={colors.muted} size={17} strokeWidth={1.7} />
                      <Text style={styles.groupTitle}>{group}</Text>
                      <Text style={styles.groupCount}>{items.length} 盘</Text>
                    </View>
                    <View style={styles.groupActions}>
                      <Text style={styles.groupMeta}>
                        剩余 {(remaining / 1000).toFixed(2)} kg
                      </Text>
                      <View
                        style={[
                          styles.groupChevron,
                          collapsed && styles.groupChevronCollapsed,
                        ]}
                      >
                        <ChevronDown color={colors.muted} size={16} strokeWidth={1.7} />
                      </View>
                    </View>
                  </Pressable>
                  {!collapsed ? (
                    <View style={[styles.grid, viewMode === 'list' && styles.list]}>
                      {items.map((spool) => (
                        <SpoolCard
                          key={spool.id}
                          layout={viewMode}
                          onEdit={() => onOpenSpool(spool, 'basic')}
                          onPress={() => onOpenSpool(spool)}
                          onConsume={() => onOpenSpool(spool, 'consume')}
                          onWeigh={() => onOpenSpool(spool, 'weight')}
                          spool={spool}
                          style={
                            viewMode === 'list'
                              ? styles.listCard
                              : { width: `${100 / columns - 1.2}%` }
                          }
                        />
                      ))}
                    </View>
                  ) : null}
                </View>
              );
            })}
            {!filtered.length ? (
              <View style={styles.empty}>
                <SlidersHorizontal color={colors.muted} size={28} strokeWidth={1.5} />
                <Text style={styles.emptyTitle}>没有匹配的耗材</Text>
                <Text style={styles.emptyText}>
                  {filter === 'all' && depletedCount
                    ? '已用尽耗材默认隐藏，请切换到“已用尽”查看'
                    : '调整搜索或筛选条件'}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    updateState({
                      query: '',
                      filter: 'all',
                      material: 'all',
                    });
                  }}
                  style={styles.clearButton}
                >
                  <Text style={styles.clearText}>清除筛选</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        )}
      </View>
      <SortModal
        onClose={() => setSortOpen(false)}
        onSelect={(value) => {
          updateState({ sort: value });
          setSortOpen(false);
        }}
        selected={sort}
        visible={sortOpen}
      />
    </ScrollView>
  );
}

function Stat({
  compact,
  value,
  label,
}: {
  compact: boolean;
  value: number;
  label: string;
}) {
  return (
    <View style={[styles.stat, compact && styles.statCompact]}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function SortModal({
  onClose,
  onSelect,
  selected,
  visible,
}: {
  onClose: () => void;
  onSelect: (value: SortMode) => void;
  selected: SortMode;
  visible: boolean;
}) {
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.sortOverlay}>
        <Pressable accessibilityLabel="关闭排序" onPress={onClose} style={styles.sortBackdrop} />
        <View style={styles.sortMenu}>
          <Text style={styles.sortTitle}>排序方式</Text>
          {sortOptions.map((option) => {
            const active = option.id === selected;
            return (
              <Pressable
                accessibilityLabel={option.label}
                key={option.id}
                onPress={() => onSelect(option.id)}
                style={({ pressed }) => [
                  styles.sortOption,
                  active && styles.sortOptionActive,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.sortOptionText, active && styles.sortOptionTextActive]}>
                  {option.label}
                </Text>
                {active ? <Check color={colors.primary} size={17} strokeWidth={1.8} /> : null}
              </Pressable>
            );
          })}
        </View>
      </View>
    </Modal>
  );
}

function FilterChip({
  label,
  active,
  onPress,
  count,
  subtle,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  count?: number;
  subtle?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        subtle && styles.chipSubtle,
        active && styles.chipActive,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.chipContent}>
        <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
        {count !== undefined ? (
          <Text style={[styles.chipCount, active && styles.chipCountActive]}>{count}</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  history: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 40 },
  historyText: { ...type.label, color: colors.primary },
  syncStatus: {
    flexShrink: 1,
    color: colors.muted,
    fontFamily: 'Inter_400Regular',
    fontSize: 12,
    marginTop: 6,
  },
  syncStatusError: { color: colors.danger },
  scroll: {
    paddingBottom: 40,
  },
  content: {
    alignSelf: 'center',
    paddingHorizontal: 24,
    paddingTop: 10,
    width: '100%',
    maxWidth: 1200,
  },
  headingRow: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    gap: 20,
    justifyContent: 'space-between',
    minHeight: 76,
  },
  breadcrumb: {
    color: colors.muted,
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
  },
  title: {
    ...type.display,
    color: colors.ink,
    fontFamily: 'Inter_700Bold',
  },
  headingActions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingBottom: 3,
  },
  search: {
    alignItems: 'center',
    backgroundColor: colors.glass,
    borderColor: colors.line,
    borderRadius: radii.input,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 8,
    height: 40,
    paddingHorizontal: 12,
    width: 264,
  },
  searchMobile: {
    marginTop: 12,
    width: '100%',
  },
  searchInput: {
    color: colors.ink,
    flex: 1,
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    outlineWidth: 0,
    padding: 0,
  },
  iconButton: {
    alignItems: 'center',
    backgroundColor: colors.glass,
    borderColor: colors.line,
    borderRadius: radii.control,
    borderWidth: 1,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  syncButton: {
    alignItems: 'center',
    backgroundColor: colors.buttonPrimary,
    borderRadius: radii.control,
    flexDirection: 'row',
    gap: 7,
    height: 44,
    paddingHorizontal: 15,
  },
  syncButtonPressed: {
    backgroundColor: colors.buttonPrimaryPressed,
  },
  syncText: {
    color: colors.white,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
  },
  disabled: {
    opacity: 0.55,
  },
  pressed: {
    opacity: 0.65,
  },
  errorBanner: {
    alignItems: 'center',
    backgroundColor: colors.dangerSoft,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 9,
    marginTop: 12,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  errorText: {
    color: colors.danger,
    flex: 1,
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
  },
  retry: {
    color: colors.danger,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
  },
  overview: {
    backgroundColor: colors.glassStrong,
    borderColor: colors.line,
    borderRadius: radii.medium,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 28,
    marginTop: 18,
    padding: 22,
  },
  overviewMain: {
    flex: 1,
  },
  overviewCompact: {
    flexDirection: 'column',
    gap: 16,
    padding: 18,
  },
  overviewLabel: {
    color: colors.muted,
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
  },
  overviewValueRow: {
    alignItems: 'baseline',
    flexDirection: 'row',
    marginTop: 2,
  },
  overviewValue: {
    color: colors.ink,
    fontFamily: 'Inter_700Bold',
    fontSize: 42,
    letterSpacing: -0.03,
    lineHeight: 46,
  },
  overviewUnit: {
    color: colors.muted,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
    marginLeft: 4,
  },
  overviewMeta: {
    color: colors.muted,
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    marginTop: 3,
  },
  overviewStats: {
    flexDirection: 'row',
    gap: 8,
  },
  overviewStatsCompact: {
    gap: 6,
    width: '100%',
  },
  stat: {
    backgroundColor: colors.background,
    borderRadius: 12,
    justifyContent: 'center',
    minWidth: 92,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  statCompact: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 8,
  },
  statValue: {
    color: colors.ink,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 22,
    lineHeight: 27,
  },
  statLabel: {
    color: colors.muted,
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    marginTop: 2,
  },
  toolbar: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'space-between',
    marginTop: 16,
  },
  toolbarCompact: {
    alignItems: 'stretch',
  },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  filtersCompact: {
    width: '100%',
  },
  chip: {
    backgroundColor: colors.control,
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipSubtle: {
    backgroundColor: 'transparent',
    borderColor: colors.line,
    borderWidth: 1,
  },
  chipActive: {
    backgroundColor: colors.buttonPrimary,
  },
  chipText: {
    color: colors.muted,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
  },
  chipTextActive: {
    color: colors.white,
  },
  chipContent: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  chipCount: {
    color: colors.muted,
    fontFamily: 'Inter_500Medium',
    fontSize: 13,
  },
  chipCountActive: {
    color: 'rgba(255,255,255,0.76)',
  },
  toolControls: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  toolControlsCompact: {
    justifyContent: 'space-between',
    width: '100%',
  },
  sortButton: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: radii.control,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 7,
    minHeight: 44,
    paddingHorizontal: 11,
  },
  sortText: {
    color: colors.ink,
    fontFamily: 'Inter_500Medium',
    fontSize: 13,
  },
  viewToggle: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: radii.control,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 2,
    padding: 3,
  },
  viewButton: {
    alignItems: 'center',
    borderRadius: 7,
    height: 36,
    justifyContent: 'center',
    width: 40,
  },
  viewButtonActive: {
    backgroundColor: colors.mint,
  },
  materialChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    paddingTop: 10,
  },
  grid: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 14,
  },
  list: {
    flexDirection: 'column',
    gap: 8,
  },
  listCard: {
    width: '100%',
  },
  groups: {
    gap: 24,
    marginTop: 18,
  },
  group: {
    gap: 2,
  },
  groupHeader: {
    alignItems: 'center',
    borderRadius: radii.small,
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    paddingVertical: 8,
  },
  groupHeaderPressed: {
    opacity: 0.68,
  },
  groupTitleRow: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: 7,
    minWidth: 0,
  },
  groupTitle: {
    color: colors.ink,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 16,
  },
  groupCount: {
    color: colors.muted,
    fontFamily: 'Inter_500Medium',
    fontSize: 13,
  },
  groupMeta: {
    color: colors.muted,
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
  },
  groupActions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 5,
  },
  groupChevron: {
    alignItems: 'center',
    height: 20,
    justifyContent: 'center',
    transform: [{ rotate: '0deg' }],
    width: 20,
  },
  groupChevronCollapsed: {
    transform: [{ rotate: '-90deg' }],
  },
  loading: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 280,
  },
  loadingText: {
    color: colors.muted,
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    marginTop: 12,
  },
  empty: {
    alignItems: 'center',
    borderColor: colors.line,
    borderRadius: radii.medium,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 220,
    width: '100%',
  },
  emptyTitle: {
    color: colors.ink,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 16,
    marginTop: 10,
  },
  emptyText: {
    color: colors.muted,
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    marginTop: 3,
  },
  clearButton: {
    justifyContent: 'center',
    marginTop: 14,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  clearText: {
    color: colors.primary,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
  },
  sortOverlay: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  sortBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.overlay,
  },
  sortMenu: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: radii.medium,
    borderWidth: 1,
    maxWidth: 340,
    padding: 8,
    width: '100%',
  },
  sortTitle: {
    color: colors.muted,
    fontFamily: 'Inter_500Medium',
    fontSize: 13,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  sortOption: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 44,
    paddingHorizontal: 10,
  },
  sortOptionActive: {
    backgroundColor: colors.mint,
  },
  sortOptionText: {
    color: colors.ink,
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
  },
  sortOptionTextActive: {
    color: colors.primary,
    fontFamily: 'Inter_600SemiBold',
  },
});
