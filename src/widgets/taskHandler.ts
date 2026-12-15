import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { BambuApiError, getSpools } from '../api';
import { demoSpools } from '../demo';
import { readSession } from '../storage';
import { groupAmsSpools, sessionOwner, isFilamentWidget } from './model';
import { redrawWidgets, syncWidgets } from './service';
import { readWidgetSelection, readWidgetSnapshot, writeWidgetSelection } from './storage';

export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  const { widgetInfo: info, widgetAction, clickAction } = props;
  // Xiaomi renders from the native snapshot, never through renderWidget / drawWidgetById.
  const periodic = info.widgetName === 'MiFilamentWidget' && widgetAction === 'WIDGET_UPDATE';
  if (!periodic && !isFilamentWidget(info.widgetName)) return;
  if (widgetAction === 'WIDGET_DELETED') {
    await writeWidgetSelection(info.widgetId, null);
    return;
  }
  const session = await readSession();
  let snapshot = session ? await readWidgetSnapshot(session) : null;
  if (periodic && (!session || session.demo || snapshot?.state === 'expired')) return;
  const renderTask = periodic ? undefined : props;
  if (widgetAction === 'WIDGET_CLICK' && clickAction === 'NEXT_DEVICE') {
    let selection = await readWidgetSelection(info.widgetId);
    const groups = groupAmsSpools(snapshot?.spools || []);
    const index = groups.findIndex((group) => group.key === selection);
    selection = groups[(index < 0 ? 1 : index + 1) % groups.length]?.key || null;
    await writeWidgetSelection(info.widgetId, selection);
    await redrawWidgets(false, props);
    return;
  }
  if (!periodic) await redrawWidgets(Boolean(session) && widgetAction !== 'WIDGET_RESIZED', props);
  if (widgetAction === 'WIDGET_RESIZED' || !session) return;
  const startedAt = Date.now();
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    // Leave time to render offline data before Android's 30-second task limit.
    const spools = session.demo ? snapshot?.spools || demoSpools : await Promise.race([
      getSpools(session),
      new Promise<never>((_, reject) => { deadline = setTimeout(() => reject(new Error('刷新超时')), 25000); }),
    ]);
    const latest = await readWidgetSnapshot(session);
    if ((latest?.updatedAt || 0) > startedAt) return;
    await syncWidgets(session, spools, Date.now());
  } catch (error) {
    const active = await readSession();
    if (!active || active.token !== session.token || sessionOwner(active) !== sessionOwner(session)) {
      return;
    }
    snapshot = await readWidgetSnapshot(session);
    const expired = error instanceof BambuApiError && error.status === 401;
    await syncWidgets(session, expired ? [] : snapshot?.spools || [], snapshot?.updatedAt || null, expired ? 'expired' : 'offline');
  } finally {
    if (deadline !== undefined) clearTimeout(deadline);
    if (renderTask) await redrawWidgets(false, renderTask);
  }
}
