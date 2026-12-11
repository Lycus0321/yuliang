"use no memo";

import { FlexWidget, SvgWidget, TextWidget, type WidgetInfo } from 'react-native-android-widget';
import { groupAmsSpools, spoolColor, spoolName, type WidgetSnapshot } from './model';

const palettes = {
  light: {
    surface: '#F8FAF4',
    card: '#EDF2E7',
    ink: '#1D2924',
    muted: '#78827B',
    accent: '#236B55',
    line: '#D4DECC',
    low: '#B96B3A',
    onDark: '#F8FAF4',
    onLight: '#17231C',
  },
  dark: {
    surface: '#171A18',
    card: '#222724',
    ink: '#F1F4F1',
    muted: '#A5ACA7',
    accent: '#88C9AA',
    line: '#343A36',
    low: '#E0A074',
    onDark: '#F8FAF4',
    onLight: '#17231C',
  },
} as const;

type HexColor = `#${string}`;
type Palette = { [Key in keyof typeof palettes.light]: HexColor };

function icon(path: string, color: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
}

function contrastOn(color: string): HexColor {
  const channels = color.replace(/^#/, '').match(/[0-9a-f]{2}/gi);
  if (!channels) return palettes.light.onLight;
  const luminance = channels.reduce((total, channel, index) => {
    const value = Number.parseInt(channel, 16) / 255;
    return total + (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index];
  }, 0);
  return luminance > 0.179 ? palettes.light.onLight : palettes.light.onDark;
}

function remainingPercent(weight: number | null, totalNetWeight?: number) {
  if (weight === null) return null;
  const total = Number.isFinite(totalNetWeight) && Number(totalNetWeight) > 0 ? Number(totalNetWeight) : 1000;
  return Math.max(0, Math.min(100, Math.round((weight / total) * 100)));
}

function weightSize(base: number, digits: number) {
  if (digits >= 5) return Math.max(11, Math.round(base * 0.68));
  if (digits === 4) return Math.max(12, Math.round(base * 0.82));
  return base;
}

function statusText(snapshot: WidgetSnapshot | null, refreshing: boolean) {
  if (refreshing) return '正在刷新…';
  if (!snapshot || snapshot.state === 'expired') return '请登录后同步';
  if (snapshot.state === 'offline') return '离线 · 上次数据';
  if (!snapshot.updatedAt) return '尚未同步';
  return `更新于 ${new Date(snapshot.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
}

export function FilamentWidget({
  info,
  snapshot,
  selection,
  dark = false,
  refreshing = false,
}: {
  info: WidgetInfo;
  snapshot: WidgetSnapshot | null;
  selection: string | null;
  dark?: boolean;
  refreshing?: boolean;
}) {
  const p: Palette = dark ? palettes.dark : palettes.light;
  const strip = info.height < 90;
  const tightStrip = strip && info.height < 66;
  const compact = !strip && info.height < 160;
  const denseCompact = compact && info.height < 135;
  const shortExpanded = !strip && !compact && info.height < 220;
  const groups = groupAmsSpools(snapshot?.spools || []);
  const group = groups.find((item) => item.key === selection) || groups[0];
  const expired = !snapshot || snapshot.state === 'expired';
  const slots = expired ? [] : group?.slots || [];
  const count = slots.filter(Boolean).length;
  const status = statusText(snapshot, refreshing);
  const outerPadding = strip ? 4 : compact ? 5 : shortExpanded ? 9 : 12;
  const headerHeight = strip ? 14 : compact ? (denseCompact ? 18 : 20) : shortExpanded ? 22 : 28;
  const footerHeight = compact ? (denseCompact ? 10 : 12) : strip ? 0 : shortExpanded ? 12 : 15;
  const bodyGap = strip ? 2 : compact ? 3 : shortExpanded ? 6 : 8;
  const footerGap = strip ? 0 : compact ? 2 : shortExpanded ? 3 : 6;
  const slotGap = strip ? 4 : compact ? 5 : 7;
  const slotRadius = strip ? 7 : compact ? 10 : shortExpanded ? 12 : 14;
  const deviceLabel = expired ? '请登录余量' : group?.label || 'AMS 耗材';

  const message = (() => {
    if (expired || !group) {
      const title = expired ? '登录已过期' : 'AMS 中暂无耗材';
      const detail = expired ? '重新登录余量' : '装载耗材后，点右上角刷新';
      if (strip) {
        return (
          <FlexWidget clickAction="OPEN_APP" accessibilityLabel={expired ? '重新登录余量' : '打开余量同步耗材'}
            style={{ flex: 1, height: 0, width: 'match_parent', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: p.card, borderRadius: 8, paddingHorizontal: 8 }}>
            <TextWidget text={expired ? '重新登录余量' : 'AMS 中暂无耗材'} maxLines={1} allowFontScaling={false}
              style={{ color: p.ink, fontSize: 11, fontWeight: '600', marginRight: 7 }} />
            <TextWidget text="↗" maxLines={1} allowFontScaling={false} style={{ color: p.accent, fontSize: 11 }} />
          </FlexWidget>
        );
      }
      return (
        <FlexWidget clickAction="OPEN_APP" accessibilityLabel={expired ? '重新登录余量' : '打开余量同步耗材'}
          style={{ flex: 1, height: 0, width: 'match_parent', alignItems: 'center', justifyContent: 'center', backgroundColor: p.card, borderRadius: slotRadius, paddingHorizontal: 10 }}>
          <TextWidget text={title} maxLines={1} allowFontScaling={false}
            style={{ color: p.ink, fontSize: compact ? 11 : 13, fontWeight: '600', marginBottom: compact ? 3 : 7 }} />
          <TextWidget text={detail} maxLines={1} allowFontScaling={false}
            style={{ color: p.accent, fontSize: compact ? 9 : 10, fontWeight: '500' }} />
        </FlexWidget>
      );
    }
    return null;
  })();

  return (
    <FlexWidget style={{ width: 'match_parent', height: 'match_parent', padding: outerPadding, borderRadius: strip ? 18 : compact ? 19 : 26, backgroundColor: p.surface }}>
      <FlexWidget style={{ width: 'match_parent', height: headerHeight, flexDirection: 'row', alignItems: 'center', flexGap: strip ? 6 : 5 }}>
        <FlexWidget clickAction="OPEN_APP" accessibilityLabel="打开余量"
          style={{ height: 'match_parent', flexDirection: 'row', alignItems: 'center', flexGap: strip ? 3 : 5 }}>
          {!strip ? <SvgWidget svg={icon('M12 3v17M6 20h12M3 7h18M6 7l-4 8h8L6 7ZM18 7l-4 8h8l-4-8Z', p.accent)}
            style={{ width: compact ? 16 : 20, height: compact ? 16 : 20 }} /> : null}
          <TextWidget text="余量" maxLines={1} allowFontScaling={false}
            style={{ color: p.accent, fontSize: strip ? 11 : compact ? 11 : 14, fontWeight: '700' }} />
        </FlexWidget>
        <FlexWidget clickAction={!expired && groups.length > 1 ? 'NEXT_DEVICE' : 'OPEN_APP'}
          accessibilityLabel={groups.length > 1 && !expired ? '切换打印机或 AMS' : '打开耗材库'}
          style={{ flex: 1, width: 0, height: 'match_parent', flexDirection: 'row', alignItems: 'center' }}>
          <FlexWidget style={{ flex: 1, width: 0, height: 'match_parent', justifyContent: 'center' }}>
            <TextWidget text={deviceLabel} maxLines={1} truncate="END" allowFontScaling={false}
              style={{ width: 'match_parent', color: p.ink, fontSize: strip ? 10 : compact ? 9 : 11, fontWeight: '600' }} />
          </FlexWidget>
          {!expired && groups.length > 1 ? (
            <TextWidget text="⌄" maxLines={1} allowFontScaling={false}
              style={{ color: p.muted, fontSize: strip ? 10 : 12, marginLeft: 3 }} />
          ) : null}
        </FlexWidget>
        <FlexWidget clickAction={expired ? 'OPEN_APP' : 'REFRESH'} accessibilityLabel={expired ? '登录余量' : '刷新耗材'}
          style={{ width: strip ? 20 : 26, height: 'match_parent', alignItems: 'center', justifyContent: 'center' }}>
          <SvgWidget svg={icon('M20 7v5h-5M4 17v-5h5M6 6a8 8 0 0 1 13 3M18 18a8 8 0 0 1-13 3', p.muted)}
            style={{ width: strip ? 14 : compact ? 15 : 18, height: strip ? 14 : compact ? 15 : 18 }} />
        </FlexWidget>
      </FlexWidget>

      {expired || !group ? (
        <FlexWidget style={{ flex: 1, height: 0, width: 'match_parent', marginTop: bodyGap }}>
          {message}
        </FlexWidget>
      ) : (
        <FlexWidget style={{ flex: 1, height: 0, width: 'match_parent', flexDirection: 'row', flexGap: slotGap, marginTop: bodyGap }}>
          {slots.map((spool, index) => {
            const weight = spool && Number.isFinite(spool.netWeight) ? Math.max(0, Math.round(spool.netWeight!)) : null;
            const weightLabel = weight === null ? '—' : String(weight);
            const percent = remainingPercent(weight, spool?.totalNetWeight);
            const low = weight !== null && weight <= 250;
            const color = spool ? spoolColor(spool) : p.line;
            const onColor = spool ? contrastOn(color) : p.muted;
            const accessibilityLabel = `${index + 1} 号位，${spool ? `${spoolName(spool)}，剩余 ${weight ?? '未知'} 克` : '未装载'}`;
            const clickProps = spool ? {
              clickAction: 'OPEN_URI' as const,
              clickActionData: { uri: `yuliang:///widget-weight?spoolId=${spool.id}&mode=consume` },
            } : {};

            if (strip) {
              const stripInk = spool ? onColor : p.muted;
              const stripLow = onColor === palettes.light.onLight ? '#9F4F2D' : '#F0B27B';
              return (
                <FlexWidget key={index} {...clickProps} accessibilityLabel={accessibilityLabel}
                  style={{ flex: 1, width: 0, height: 'match_parent', flexDirection: 'row', backgroundColor: spool ? color : p.surface, borderWidth: 1, borderColor: spool ? color : p.line, borderRadius: slotRadius, overflow: 'hidden', paddingHorizontal: 4 }}>
                  <FlexWidget style={{ width: tightStrip ? 14 : 18, height: 'match_parent', alignItems: 'center', justifyContent: 'center' }}>
                    <TextWidget text={String(index + 1)} maxLines={1} allowFontScaling={false}
                      style={{ color: stripInk, fontSize: tightStrip ? 9.5 : 10, fontWeight: '700' }} />
                    {spool && !tightStrip ? <TextWidget text="↗" maxLines={1} allowFontScaling={false}
                      style={{ color: stripInk, fontSize: 8, marginTop: 1 }} /> : null}
                    {!spool ? <TextWidget text="+" maxLines={1} allowFontScaling={false}
                      style={{ color: p.line, fontSize: 10, marginTop: 1 }} /> : null}
                  </FlexWidget>
                  <FlexWidget style={{ flex: 1, width: 0, height: 'match_parent', justifyContent: 'center' }}>
                    <FlexWidget style={{ width: 'match_parent', height: 18, flexDirection: 'row', alignItems: 'center' }}>
                      <FlexWidget style={{ flex: 1, width: 0, height: 'match_parent', justifyContent: 'center' }}>
                        <TextWidget text={weightLabel} maxLines={1} allowFontScaling={false}
                          style={{ width: 'match_parent', height: 18, color: low ? stripLow : stripInk, fontSize: weightSize(tightStrip ? 14.5 : 15, weightLabel.length), fontWeight: '700', textAlign: 'left', lineHeight: 18, adjustsFontSizeToFit: true }} />
                      </FlexWidget>
                      {spool ? <TextWidget text="g" maxLines={1} allowFontScaling={false}
                        style={{ color: stripInk, fontSize: tightStrip ? 5.5 : 6, marginLeft: 1 }} /> : null}
                      {spool ? <TextWidget text={percent === null ? '—' : `${percent}%`} maxLines={1} allowFontScaling={false}
                        style={{ color: stripInk, fontSize: tightStrip ? 9 : 9, marginLeft: 3, fontWeight: '600' }} /> : null}
                    </FlexWidget>
                    <TextWidget text={spool ? spoolName(spool) : '未装载'} maxLines={1} truncate="END" allowFontScaling={false}
                      style={{ width: 'match_parent', height: 10, color: stripInk, fontSize: tightStrip ? 9 : 9, lineHeight: 10 }} />
                  </FlexWidget>
                </FlexWidget>
              );
            }

            return (
              <FlexWidget key={index} {...clickProps} accessibilityLabel={accessibilityLabel}
                style={{ flex: 1, width: 0, height: 'match_parent', backgroundColor: spool ? p.card : p.surface, borderWidth: 1, borderColor: spool ? p.card : p.line, borderRadius: slotRadius, overflow: 'hidden' }}>
                <FlexWidget style={{ flex: 1, height: 0, width: 'match_parent', backgroundColor: spool ? color : p.surface, paddingHorizontal: compact ? 4 : shortExpanded ? 6 : 8, paddingVertical: compact ? 2 : shortExpanded ? 5 : 8, justifyContent: 'space-between' }}>
                  <FlexWidget style={{ width: 'match_parent', height: compact ? 9 : shortExpanded ? 12 : 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <TextWidget text={String(index + 1)} maxLines={1} allowFontScaling={false}
                      style={{ color: onColor, fontSize: compact ? 7 : 10, fontWeight: '700' }} />
                    {spool ? <TextWidget text="↗" maxLines={1} allowFontScaling={false}
                      style={{ color: onColor, fontSize: compact ? 7 : shortExpanded ? 9 : 11 }} />
                      : <TextWidget text="+" maxLines={1} allowFontScaling={false}
                        style={{ color: p.line, fontSize: compact ? 12 : 18, fontWeight: '400' }} />}
                  </FlexWidget>
                  {spool ? (
                    <TextWidget text={percent === null ? '—' : `${percent}%`} maxLines={1} allowFontScaling={false}
                      style={{ color: onColor, fontSize: compact ? 7 : shortExpanded ? 8 : 10, lineHeight: compact ? 8 : shortExpanded ? 10 : 12 }} />
                  ) : null}
                </FlexWidget>
                <FlexWidget style={{ width: 'match_parent', backgroundColor: p.card, paddingHorizontal: compact ? 4 : shortExpanded ? 6 : 7, paddingTop: compact ? 1 : shortExpanded ? 2 : 4, paddingBottom: compact ? 2 : shortExpanded ? 3 : 5 }}>
                  <FlexWidget style={{ width: 'match_parent', height: compact ? (denseCompact ? 16 : 19) : shortExpanded ? 22 : 27, flexDirection: 'row', alignItems: 'flex-end' }}>
                    <FlexWidget style={{ flex: 1, width: 0, height: 'match_parent', justifyContent: 'center' }}>
                      <TextWidget text={weightLabel} maxLines={1} allowFontScaling={false}
                        style={{ width: 'match_parent', height: compact ? (denseCompact ? 16 : 19) : shortExpanded ? 22 : 27, color: low ? p.low : p.ink, fontSize: weightSize(denseCompact ? 15 : compact ? 18 : shortExpanded ? 22 : 27, weightLabel.length), fontWeight: '700', textAlign: 'left', lineHeight: compact ? (denseCompact ? 16 : 19) : shortExpanded ? 22 : 27, adjustsFontSizeToFit: true }} />
                    </FlexWidget>
                    {spool ? <TextWidget text="g" maxLines={1} allowFontScaling={false}
                      style={{ color: p.muted, fontSize: compact ? 6 : shortExpanded ? 8 : 10, marginLeft: 1, marginBottom: compact ? 1 : 2 }} /> : null}
                  </FlexWidget>
                  <TextWidget text={spool ? spoolName(spool) : '未装载'} maxLines={1} truncate="END" allowFontScaling={false}
                    style={{ width: 'match_parent', height: compact ? (denseCompact ? 8 : 10) : shortExpanded ? 11 : 14, color: spool ? p.ink : p.muted, fontSize: compact ? (denseCompact ? 7 : 8) : shortExpanded ? 9 : 10, lineHeight: compact ? (denseCompact ? 8 : 10) : shortExpanded ? 11 : 14 }} />
                  {!compact && spool ? (
                    <TextWidget text={spool.filamentName || spool.filamentType || 'FDM 耗材'} maxLines={1} truncate="END" allowFontScaling={false}
                      style={{ width: 'match_parent', height: shortExpanded ? 10 : 12, color: p.muted, fontSize: shortExpanded ? 7 : 8, lineHeight: shortExpanded ? 10 : 12, marginTop: 1 }} />
                  ) : null}
                </FlexWidget>
              </FlexWidget>
            );
          })}
        </FlexWidget>
      )}

      {!strip ? (
        <FlexWidget style={{ width: 'match_parent', height: footerHeight, flexDirection: 'row', alignItems: 'center', flexGap: 5, marginTop: footerGap }}>
          <FlexWidget style={{ flex: 1, width: 0, height: 'match_parent', flexDirection: 'row', alignItems: 'center' }}>
            <FlexWidget style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: expired ? p.low : snapshot?.state === 'offline' ? p.low : p.accent, marginRight: 4 }} />
            <FlexWidget style={{ flex: 1, width: 0, height: 'match_parent', justifyContent: 'center' }}>
              <TextWidget text={status} maxLines={1} truncate="END" allowFontScaling={false}
                style={{ width: 'match_parent', color: snapshot?.state === 'offline' ? p.low : p.muted, fontSize: denseCompact ? 7 : 8 }} />
            </FlexWidget>
          </FlexWidget>
          <TextWidget text={expired ? '' : `${count} 盘已装载`} maxLines={1} allowFontScaling={false}
            style={{ color: p.muted, fontSize: denseCompact ? 7 : 8 }} />
          <TextWidget text="点按记消耗 ↗" maxLines={1} allowFontScaling={false}
            style={{ color: p.muted, fontSize: denseCompact ? 7 : 8 }} />
        </FlexWidget>
      ) : null}
    </FlexWidget>
  );
}

export function widgetRepresentation(info: WidgetInfo, snapshot: WidgetSnapshot | null, selection: string | null, refreshing = false) {
  return {
    light: <FilamentWidget info={info} snapshot={snapshot} selection={selection} refreshing={refreshing} />,
    dark: <FilamentWidget info={info} snapshot={snapshot} selection={selection} refreshing={refreshing} dark />,
  };
}
