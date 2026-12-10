import type { Session, Spool } from '../types';
import type { WidgetState } from './model';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';

// Match the .ts extension of service.android.ts so Metro selects Android first.
export async function syncWidgets(_session: Session | null, _spools: Spool[] = [], _updatedAt: number | null = null, _state: WidgetState = 'ready'): Promise<boolean> {
  return true;
}

export async function redrawWidgets(_refreshing = false, _task?: Pick<WidgetTaskHandlerProps, 'widgetInfo' | 'renderWidget'>): Promise<boolean> {
  return true;
}
