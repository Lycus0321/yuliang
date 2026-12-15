import { getWidgetInfo, requestWidgetUpdateById, type WidgetTaskHandlerProps, type WidgetInfo } from 'react-native-android-widget';
import { readSession } from '../storage';
import type { Session, Spool } from '../types';
import { WIDGET_NAMES, sameSession, sessionOwner, type WidgetState } from './model';
import { readWidgetSelection, readWidgetSnapshot, writeWidgetSnapshot } from './storage';
import { widgetRepresentation } from './FilamentWidget';

let redrawQueue: Promise<boolean> = Promise.resolve(true);

type TaskRender = Pick<WidgetTaskHandlerProps, 'widgetInfo' | 'renderWidget'>;

async function currentRepresentation(info: WidgetInfo, refreshing: boolean) {
  // Read after native lookups and retry if an account changed during the reads.
  for (;;) {
    const session = await readSession();
    const [snapshot, selection] = await Promise.all([
      session ? readWidgetSnapshot(session) : null,
      readWidgetSelection(info.widgetId),
    ]);
    if (sameSession(session, await readSession())) {
      return widgetRepresentation(info, snapshot, selection, refreshing && Boolean(session) && snapshot?.state !== 'expired');
    }
  }
}

async function drawCurrentWidgets(refreshing: boolean, task?: TaskRender): Promise<boolean> {
  try {
    // The add callback already has an ID and size. Draw it without relying on
    // launcher enumeration, which may lag behind the initial add broadcast.
    if (task) task.renderWidget(await currentRepresentation(task.widgetInfo, refreshing));
    const widgets = (await Promise.all(WIDGET_NAMES.map((name) => getWidgetInfo(name)))).flat();
    await Promise.all(widgets.filter((widget) => widget.widgetId !== task?.widgetInfo.widgetId).map(async (widget) => {
      await requestWidgetUpdateById({
        widgetName: widget.widgetName, widgetId: widget.widgetId,
        renderWidget: (info) => currentRepresentation(info, refreshing),
      });
    }));
    return true;
  } catch (error) {
    console.warn('更新桌面小组件失败', error);
    return false;
  }
}

export function redrawWidgets(refreshing = false, task?: TaskRender): Promise<boolean> {
  // A later logout render must always follow every earlier native draw.
  const operation = redrawQueue.catch(() => false).then(() => drawCurrentWidgets(refreshing, task));
  redrawQueue = operation;
  return operation;
}

export async function syncWidgets(session: Session | null, spools: Spool[] = [], updatedAt: number | null = null, state: WidgetState = 'ready'): Promise<boolean> {
  try {
    const written = await writeWidgetSnapshot(
      session ? { owner: sessionOwner(session), spools, updatedAt, state } : null,
      async () => sameSession(session, await readSession()),
    );
    if (written === 'skipped') return false;
    const redrawn = await redrawWidgets();
    return redrawn && written === 'synced';
  } catch (error) {
    console.warn('缓存桌面小组件数据失败', error);
    return false;
  }
}
