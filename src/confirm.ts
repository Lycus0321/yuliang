import { Alert, Platform } from 'react-native';

type ConfirmOptions = {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
};

export function confirmAction({
  title,
  message,
  confirmLabel,
  cancelLabel = '取消',
  destructive = false,
}: ConfirmOptions): Promise<boolean> {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  }

  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        {
          text: cancelLabel,
          style: 'cancel',
          onPress: () => resolve(false),
        },
        {
          text: confirmLabel,
          style: destructive ? 'destructive' : 'default',
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export function confirmWeightDraft(mode: 'weight' | 'consume') {
  return confirmAction({
    title: '另一种记录方式还有未保存的输入',
    message: mode === 'weight'
      ? '保存称重结果会放弃已输入的打印消耗。确认只保存称重结果？'
      : '保存消耗会放弃已输入的整盘总重。确认只记录本次消耗？',
    confirmLabel: mode === 'weight' ? '只保存称重' : '只记录消耗',
    cancelLabel: '继续编辑',
  });
}
