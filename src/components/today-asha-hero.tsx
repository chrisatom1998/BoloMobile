import { Image } from 'expo-image';
import { ChevronRight } from 'lucide-react-native';
import { Platform, Text, View } from 'react-native';

import { TapPressable as Pressable } from '@/components/tap-pressable';
import type { RealtimeVoiceStatus } from '@/hooks/use-realtime-conversation';
import { ashaStatusCopy } from '@/lib/asha-status-copy';
import { layout, makeStyles, radius, spacing, type, useTheme } from '@/theme';

const ashaPortrait = require('../../assets/images/asha-portrait.png');

type Props = {
  onPress: () => void;
  /** Read from the shared voice session. This card never starts or stops it. */
  status: RealtimeVoiceStatus;
  welcome?: boolean;
};

export function TodayAshaHero({ onPress, status, welcome = false }: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const copy = ashaStatusCopy(status);
  const live = status !== 'disconnected';
  const title = welcome && !live ? 'Welcome to Bolo' : copy.title;

  return (
    <View testID="today-asha-hero">
      <Pressable accessibilityLabel={`Talk with Asha, ${title}`} accessibilityRole="button" onPress={onPress} style={styles.card} testID="today-talk-with-asha">
        <View style={styles.portraitFrame} testID="today-asha-portrait">
          <Image accessible={Platform.OS === 'web' ? undefined : false} aria-hidden importantForAccessibility="no" cachePolicy="memory-disk" contentFit="cover" source={ashaPortrait} style={[styles.portrait, live && styles.portraitLive, status === 'recording' && styles.portraitRecording]} transition={0} />
        </View>
        <View style={styles.copy}>
          <Text style={styles.action}>Talk with Asha</Text>
          <Text accessibilityLiveRegion="polite" style={styles.title}>{title}</Text>
          {live ? <Text style={styles.status} testID="today-asha-status">{copy.kicker}</Text> : null}
        </View>
        <ChevronRight color={colors.brandText} size={layout.arrowIconSize} />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { minHeight: layout.nextRowMinHeight, flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, backgroundColor: c.backgroundWarm, borderColor: c.line, borderWidth: 1, borderRadius: radius.lg, borderCurve: 'continuous' },
  portraitFrame: { padding: spacing.xs, borderRadius: radius.pill, borderWidth: 1, borderColor: c.gold },
  portrait: { width: layout.ashaInvitePortraitSize, height: layout.ashaInvitePortraitSize, borderRadius: radius.pill, backgroundColor: c.brandSoft },
  portraitLive: { borderWidth: 2, borderColor: c.orbActive },
  portraitRecording: { borderColor: c.orbRecording },
  copy: { flex: 1, minWidth: 0, gap: spacing.xs },
  action: { ...type.headline, color: c.ink },
  title: { ...type.caption, color: c.muted },
  status: { ...type.eyebrow, color: c.brandText },
}));
