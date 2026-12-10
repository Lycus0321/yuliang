"use no memo";

import { FlexWidget, SvgWidget, TextWidget, type WidgetInfo } from 'react-native-android-widget';
import { groupAmsSpools, spoolColor, spoolName, type WidgetSnapshot } from './model';

const palettes = {
  light: { surface: '#F8FAF4', card: '#EDF2E7', ink: '#1D2924', muted: '#78827B', accent: '#236B55', line: '#D4DECC', track: '#DBE3D5', low: '#B96B3A' },
  dark: { surface: '#27392D', card: '#314635', ink: '#E9EFE8', muted: '#A1AFA2', accent: '#A4D5B3', line: '#486048', track: '#4B5D47', low: '#E4AD7B' },
} as const;

function icon(path: string, color: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
}

export function FilamentWidget({ info, snapshot, selection, dark = false, refreshing = false }: {
  info: WidgetInfo; snapshot: WidgetSnapshot | null; selection: string | null; dark?: boolean; refreshing?: boolean;
}) {
  const p = dark ? palettes.dark : palettes.light;
  const strip = info.height < 110;
  const compact = info.height < 220;
  const groups = groupAmsSpools(snapshot?.spools || []);
  const group = groups.find((item) => item.key === selection) || groups[0];
  const expired = !snapshot || snapshot.state === 'expired';
  const slots = expired ? [] : group?.slots || [];
  const count = slots.filter(Boolean).length;
  const slotWidth = Math.max(42, (info.width - 48) / 4);
  const status = refreshing ? '正在刷新…' : expired ? '请登录后同步'
    : snapshot.state === 'offline' ? '离线 · 显示上次数据'
    : snapshot.updatedAt ? `更新于 ${new Date(snapshot.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}` : '尚未同步';

  if (compact) return (
    <FlexWidget style={{ width: 'match_parent', height: 'match_parent', padding: 8, borderRadius: 18, backgroundColor: p.surface }}>
      <FlexWidget style={{ width: 'match_parent', height: 22, flexDirection: 'row', alignItems: 'center' }}>
        <TextWidget text="余量" clickAction="OPEN_APP" style={{ color: p.accent, fontSize: 11, fontWeight: 'bold', marginRight: 8 }} />
        <FlexWidget clickAction={!expired && groups.length > 1 ? 'NEXT_DEVICE' : 'OPEN_APP'} accessibilityLabel="切换打印机或打开余量" style={{ flex: 1, width: 0 }}>
          <TextWidget text={expired ? '请登录余量' : `${group?.label || 'AMS 中暂无耗材'}${groups.length > 1 ? ' ▾' : ''}`} maxLines={1} truncate="END" style={{ fontSize: 10, color: p.ink }} />
        </FlexWidget>
        <TextWidget text={refreshing ? '刷新中' : snapshot?.state === 'offline' ? '离线 ↻' : '↻'} clickAction={expired ? 'OPEN_APP' : 'REFRESH'} accessibilityLabel={expired ? '登录余量' : '刷新耗材'} style={{ color: p.muted, fontSize: 12, paddingHorizontal: 8 }} />
      </FlexWidget>
      {expired || !group ? (
        <FlexWidget clickAction="OPEN_APP" style={{ flex: 1, height: 0, width: 'match_parent', justifyContent: 'center' }}>
          <TextWidget text={expired ? '重新登录余量' : 'AMS 中暂无耗材 · 打开余量同步'} maxLines={1} style={{ fontSize: 11, color: p.muted }} />
        </FlexWidget>
      ) : (
        <FlexWidget style={{ flex: 1, height: 0, width: 'match_parent', flexDirection: 'row', flexGap: 5 }}>
          {slots.map((spool, index) => {
            const weight = spool && Number.isFinite(spool.netWeight) ? Math.max(0, Math.round(spool.netWeight!)) : null;
            return (
              <FlexWidget key={index} clickAction={spool ? 'OPEN_URI' : undefined}
                clickActionData={spool ? { uri: `yuliang:///widget-weight?spoolId=${spool.id}` } : undefined}
                accessibilityLabel={`${index + 1} 号位，${spool ? `${spoolName(spool)}，剩余 ${weight ?? '未知'} 克` : '未装载'}`}
                style={{ flex: 1, width: 0, height: 'match_parent', backgroundColor: p.card, borderRadius: 8, padding: strip ? 4 : 5, flexDirection: strip ? 'row' : 'column', justifyContent: 'center' }}>
                {strip ? (
                  <FlexWidget style={{ width: 4, height: 14, borderRadius: 2, backgroundColor: spool ? spoolColor(spool) : p.line, marginRight: 4 }} />
                ) : (
                  <FlexWidget style={{ width: 'match_parent', height: 3, borderRadius: 2, backgroundColor: spool ? spoolColor(spool) : p.line, marginBottom: 4 }} />
                )}
                {!strip ? <TextWidget text={String(index + 1) + ' · ' + (spool ? spoolName(spool) : '未装载')} maxLines={1} truncate="END" style={{ width: 'match_parent', fontSize: 10, color: p.muted }} /> : null}
                <FlexWidget style={strip ? { flex: 1, width: 0, justifyContent: 'center' } : { width: 'match_parent' }}>
                  <TextWidget text={spool ? `${weight ?? '—'} g` : strip ? `${index + 1} 空` : '—'} maxLines={1} style={{ width: 'match_parent', fontSize: strip ? 13 : 18, color: weight !== null && weight <= 250 ? p.low : p.ink, fontWeight: '600', adjustsFontSizeToFit: true }} />
                </FlexWidget>
              </FlexWidget>
            );
          })}
        </FlexWidget>
      )}
      {!strip ? <TextWidget text={status} maxLines={1} style={{ fontSize: 9, color: p.muted, height: 14 }} /> : null}
    </FlexWidget>
  );

  return (
    <FlexWidget style={{ width: 'match_parent', height: 'match_parent', padding: compact ? 8 : 12, borderRadius: 26, backgroundColor: p.surface }}>
      <FlexWidget style={{ width: 'match_parent', height: compact ? 24 : 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <FlexWidget clickAction="OPEN_APP" accessibilityLabel="打开余量" style={{ flexDirection: 'row', alignItems: 'center', flexGap: 6 }}>
          <SvgWidget svg={icon('M12 3v17M6 20h12M3 7h18M6 7l-4 8h8L6 7ZM18 7l-4 8h8l-4-8Z', p.accent)} style={{ width: 20, height: 20 }} />
          <TextWidget text="余量" style={{ color: p.accent, fontSize: 15, fontWeight: 'bold' }} />
        </FlexWidget>
        <FlexWidget clickAction={expired ? 'OPEN_APP' : 'REFRESH'} accessibilityLabel={expired ? '登录余量' : '刷新耗材'} style={{ width: 40, height: 30, alignItems: 'center', justifyContent: 'center' }}>
          <SvgWidget svg={icon('M20 7v5h-5M4 17v-5h5M6 6a8 8 0 0 1 13 3M18 18a8 8 0 0 1-13-3', p.muted)} style={{ width: 19, height: 19 }} />
        </FlexWidget>
      </FlexWidget>
      <FlexWidget style={{ width: 'match_parent', height: compact ? 20 : 32, flexDirection: 'row', alignItems: 'center' }}>
        <FlexWidget clickAction={!expired && groups.length > 1 ? 'NEXT_DEVICE' : 'OPEN_APP'} accessibilityLabel={groups.length > 1 ? '切换打印机或 AMS' : '打开耗材库'} style={{ flex: 1, width: 0 }}>
          <TextWidget text={`${expired ? 'AMS 耗材' : group?.label || 'AMS 耗材'}${!expired && groups.length > 1 ? '  ▾' : ''}`} maxLines={1} truncate="END" style={{ fontSize: 11, color: p.ink, fontWeight: '600' }} />
        </FlexWidget>
        <TextWidget text={expired ? '' : `${count} 盘已装载`} style={{ fontSize: 9, color: p.muted, marginLeft: 4 }} />
      </FlexWidget>
      {expired || !group ? (
        <FlexWidget style={{ flex: 1, height: 0, width: 'match_parent', alignItems: 'center', justifyContent: 'center', flexGap: 8 }}>
          <TextWidget text={expired ? '请登录余量' : 'AMS 中暂无耗材'} style={{ color: p.ink, fontSize: 13, fontWeight: '600' }} />
          {expired ? <TextWidget text="重新登录余量" clickAction="OPEN_APP" style={{ color: p.accent, backgroundColor: p.card, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 7, fontSize: 11 }} />
            : <TextWidget text="装载耗材后，点右上角刷新" style={{ color: p.muted, fontSize: 10 }} />}
        </FlexWidget>
      ) : (
        <FlexWidget style={{ flex: 1, height: 0, width: 'match_parent', flexDirection: 'row', flexGap: 6 }}>
          {slots.map((spool, index) => {
            const weight = spool && Number.isFinite(spool.netWeight) ? Math.max(0, Math.round(spool.netWeight!)) : null;
            const color = spool ? spoolColor(spool) : p.line;
            const disc = compact ? 22 : 38;
            const progress = weight === null ? 0 : Math.min(1, weight / Math.max(1, spool?.totalNetWeight || 1000));
            return (
              <FlexWidget key={index} clickAction={spool ? 'OPEN_URI' : undefined}
                clickActionData={spool ? { uri: `yuliang:///widget-weight?spoolId=${spool.id}` } : undefined}
                accessibilityLabel={`${index + 1} 号位，${spool ? `${spoolName(spool)}，剩余 ${weight ?? '未知'} 克` : '未装载'}`}
                style={{ flex: 1, width: 0, height: 'match_parent', padding: compact ? 6 : 8, borderRadius: 13, backgroundColor: spool ? p.card : p.surface, borderWidth: spool ? 0 : 1, borderColor: p.line }}>
                <TextWidget text={`${index + 1}${spool ? '  ↗' : ''}`} style={{ fontSize: 9, color: p.muted }} />
                <FlexWidget style={{ flex: 1, height: 0, width: 'match_parent', justifyContent: 'center' }}>
                  <SvgWidget svg={`<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="${spool ? color : p.surface}" stroke="${color}" stroke-width="2"/><circle cx="24" cy="24" r="16" fill="none" stroke="${p.surface}" stroke-opacity=".35" stroke-width="2"/>${spool ? `<circle cx="24" cy="24" r="6" fill="${p.card}"/>` : `<path d="M18 24h12M24 18v12" stroke="${p.muted}"/>`}</svg>`} style={{ width: disc, height: disc, marginVertical: 3 }} />
                </FlexWidget>
                <TextWidget text={spool ? spoolName(spool) : '未装载'} maxLines={1} truncate="END" style={{ width: 'match_parent', fontSize: 10, color: spool ? p.ink : p.muted }} />
                <TextWidget text={spool ? `${weight ?? '—'} g` : ' '} maxLines={1} style={{ fontSize: compact ? 17 : 20, color: weight !== null && weight <= 250 ? p.low : p.ink, fontWeight: '600', adjustsFontSizeToFit: true }} />
                {!compact ? <FlexWidget style={{ width: 'match_parent', height: 3, marginTop: 6, borderRadius: 2, backgroundColor: p.track }}>
                  <FlexWidget style={{ width: Math.max(0, Math.round((slotWidth - 16) * progress)), height: 3, backgroundColor: spool ? color : p.track, borderRadius: 2 }} />
                </FlexWidget> : null}
              </FlexWidget>
            );
          })}
        </FlexWidget>
      )}
      <FlexWidget style={{ width: 'match_parent', height: compact ? 18 : 22, paddingTop: compact ? 2 : 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <TextWidget text={status} style={{ fontSize: 9, color: snapshot?.state === 'offline' ? p.low : p.muted }} />
        <TextWidget text={info.width >= 300 ? '点按料盘改重量 ↗' : '点按改重 ↗'} style={{ fontSize: 9, color: p.muted }} />
      </FlexWidget>
    </FlexWidget>
  );
}

export function widgetRepresentation(info: WidgetInfo, snapshot: WidgetSnapshot | null, selection: string | null, refreshing = false) {
  return {
    light: <FilamentWidget info={info} snapshot={snapshot} selection={selection} refreshing={refreshing} />,
    dark: <FilamentWidget info={info} snapshot={snapshot} selection={selection} refreshing={refreshing} dark />,
  };
}
