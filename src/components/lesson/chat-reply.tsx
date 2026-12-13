import { Volume2 } from 'lucide-react-native';
import { Text, useWindowDimensions, View } from 'react-native';

import { AshaPoseImage } from '@/components/asha-pose-image';
import { SceneIllustration } from '@/components/lesson/scene-illustration';
import { TapPressable as Pressable } from '@/components/tap-pressable';
import { splitAtWord, type GapWord, type LessonGap } from '@/lib/lesson-gap';
import type { ScriptPreference } from '@/state/app-state-types';
import { hindiType, layout, lift, makeStyles, radius, spacing, type, useTheme } from '@/theme';

export type ChatLine = { hi: string; latin: string; en: string };
/** One finished back-and-forth from earlier in the lesson. */
export type ChatExchange = { opener?: ChatLine; reply: ChatLine; praise: ChatLine };

/** Where the learner's reply stands: still open, a wrong word in the gap, or the whole line shown. */
export type ReplyState = 'open' | 'wrong' | 'correct' | 'revealed';

type ThreadProps = {
  /** Earlier exchanges of this lesson. They stay on screen, faded, so the chat reads as one conversation. */
  history: readonly ChatExchange[];
  /** The moment the reply is for, in English. */
  scene: string;
  opener?: ChatLine;
  reply: ChatLine;
  gap: LessonGap;
  /** The word sitting in the gap after a wrong pick. */
  placed?: GapWord;
  state: ReplyState;
  /** Asha's answer once the reply is right. */
  praise?: ChatLine;
  scriptPreference: ScriptPreference;
  sceneAudioDisabled: boolean;
  sceneAudioHint: string;
  onListenScene: () => void;
  openerAudioDisabled: boolean;
  onListenOpener: () => void;
  /** Scene artwork shown edge to edge on top of the scene card. */
  illustration?: number;
};

// Non-breaking spaces hold the gap open; the underline on them draws the blank.
const BLANK = '       ';

function AshaBubble({ line, faded = false, scriptPreference, onListen, audioDisabled = true, testID }: { line: ChatLine; faded?: boolean; scriptPreference: ScriptPreference; onListen?: () => void; audioDisabled?: boolean; testID?: string }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={[styles.ashaRow, faded && styles.faded]} testID={testID}>
      <AshaPoseImage style={styles.avatar} />
      <View style={styles.ashaBubble}>
        {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={styles.bubbleHindi}>{line.hi}</Text> : null}
        <Text style={styles.bubbleMeta}>
          {scriptPreference !== 'devanagari' ? <Text style={scriptPreference === 'latin' ? styles.bubbleLatinOnly : undefined}>{line.latin}{'  ·  '}</Text> : null}
          {line.en}
        </Text>
      </View>
      {onListen ? (
        <Pressable accessibilityLabel={`Hear ${line.latin}`} accessibilityRole="button" accessibilityState={{ disabled: audioDisabled }} disabled={audioDisabled} onPress={onListen} style={[styles.listen, audioDisabled && styles.disabled]} testID="scene-chat-opener-listen">
          <Volume2 color={colors.brandText} size={16} />
        </Pressable>
      ) : null}
    </View>
  );
}

function ReplyBubble({ line, faded = false, scriptPreference }: { line: ChatLine; faded?: boolean; scriptPreference: ScriptPreference }) {
  const styles = useStyles();
  return (
    <View style={[styles.replyRow, faded && styles.faded]}>
      <View style={styles.replyDone}>
        {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={[styles.bubbleHindi, styles.replyDoneText]}>{line.hi}</Text> : null}
        <Text style={[styles.bubbleMeta, styles.replyDoneText]}>
          {scriptPreference !== 'devanagari' ? <Text style={scriptPreference === 'latin' ? [styles.bubbleLatinOnly, styles.replyDoneText] : undefined}>{line.latin}{'  ·  '}</Text> : null}
          {line.en}
        </Text>
      </View>
    </View>
  );
}

/**
 * The chat part of a lesson: a short conversation with Asha in which the learner's own line has
 * one word missing. Earlier lines stay above, faded, and each finished reply joins them.
 */
export function ChatThread({ history, scene, opener, reply, gap, placed, state, praise, scriptPreference, sceneAudioDisabled, sceneAudioHint, onListenScene, openerAudioDisabled, onListenOpener, illustration }: ThreadProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { height: windowHeight } = useWindowDimensions();
  const compact = windowHeight < 700;
  const done = state === 'correct' || state === 'revealed';
  const hindi = splitAtWord(reply.hi, gap.word.hi);
  const latin = splitAtWord(reply.latin, gap.word.latin);
  const slotStyle = state === 'wrong' ? styles.slotWrong : styles.slot;
  // Read the reply with its gap in place, so the tiles make sense without seeing the screen.
  const spoken = scriptPreference === 'devanagari' ? hindi : latin ?? hindi;
  const placedWord = state === 'wrong' && placed ? (scriptPreference === 'devanagari' ? placed.hi : placed.latin) : null;
  const replyLabel = `Your reply${spoken ? `: ${spoken.before}${placedWord ?? 'blank'}${spoken.after}` : ', one word missing'}. ${placedWord ? `“${placedWord}” does not fit. ` : ''}It means: ${reply.en}`;

  return (
    <View style={styles.thread} testID="scene-chat">
      {history.map((exchange, index) => (
        <View key={`${exchange.reply.hi}-${index}`} style={styles.exchange} testID={`scene-chat-history-${index}`}>
          {exchange.opener ? <AshaBubble faded line={exchange.opener} scriptPreference={scriptPreference} /> : null}
          <ReplyBubble faded line={exchange.reply} scriptPreference={scriptPreference} />
          <AshaBubble faded line={exchange.praise} scriptPreference={scriptPreference} />
        </View>
      ))}

      <View style={styles.sceneCard} testID="scene-asha-card">
        {illustration !== undefined ? (
          <SceneIllustration source={illustration} style={[styles.sceneArt, compact && styles.sceneArtCompact]} testID="scene-chat-illustration" />
        ) : null}
        <View style={styles.sceneRow}>
          <Text style={styles.sceneText} testID="scene-chat-scene">{scene}</Text>
          <Pressable accessibilityHint={sceneAudioHint} accessibilityLabel="Hear Asha" accessibilityRole="button" accessibilityState={{ disabled: sceneAudioDisabled }} disabled={sceneAudioDisabled} onPress={onListenScene} style={[styles.listen, sceneAudioDisabled && styles.disabled]} testID="scene-listen">
            <Volume2 color={colors.brandText} size={16} />
          </Pressable>
        </View>
      </View>

      {opener ? <AshaBubble audioDisabled={openerAudioDisabled} line={opener} onListen={onListenOpener} scriptPreference={scriptPreference} testID="scene-chat-opener" /> : null}

      {done ? (
        <View testID="scene-chat-reply-done"><ReplyBubble line={reply} scriptPreference={scriptPreference} /></View>
      ) : (
        <View style={styles.replyRow}>
          <View
            accessible
            accessibilityLabel={replyLabel}
            style={[styles.replyOpen, state === 'wrong' && styles.replyOpenWrong]}
            testID="scene-chat-reply"
          >
            {scriptPreference !== 'latin' && hindi ? (
              <Text accessibilityLanguage="hi-IN" style={styles.bubbleHindi}>
                {hindi.before}
                <Text style={slotStyle}>{state === 'wrong' && placed ? placed.hi : BLANK}</Text>
                {hindi.after}
              </Text>
            ) : null}
            {scriptPreference !== 'devanagari' && latin ? (
              <Text style={scriptPreference === 'latin' ? styles.bubbleLatinOnly : styles.bubbleMeta}>
                {latin.before}
                <Text style={scriptPreference === 'latin' ? slotStyle : undefined}>{state === 'wrong' && placed ? placed.latin : scriptPreference === 'latin' ? BLANK : '___'}</Text>
                {latin.after}
              </Text>
            ) : null}
            <Text style={styles.bubbleMeta}>{reply.en}</Text>
          </View>
        </View>
      )}

      {state === 'correct' && praise ? <AshaBubble line={praise} scriptPreference={scriptPreference} testID="scene-chat-praise" /> : null}
    </View>
  );
}

type TrayProps = {
  /** Tiles in the order they are shown; `sourceIndex` is the choice each one answers as. */
  tiles: readonly { word: GapWord; sourceIndex: number; correct: boolean }[];
  /** The choice already picked this try, if any. */
  picked: number | null;
  disabled: boolean;
  scriptPreference: ScriptPreference;
  onPick: (sourceIndex: number) => void;
};

/** The word tiles for the missing word, pinned to the bottom edge where the thumb already is. */
export function GapTray({ tiles, picked, disabled, scriptPreference, onPick }: TrayProps) {
  const styles = useStyles();
  return (
    <View style={styles.tray} testID="scene-gap-tray">
      <Text style={styles.trayLabel}>Pick the missing word</Text>
      <View style={styles.tiles}>
        {tiles.map(({ word, sourceIndex, correct }) => {
          const selected = picked === sourceIndex;
          return (
            <Pressable
              accessibilityLabel={scriptPreference === 'latin' ? word.latin : scriptPreference === 'devanagari' ? word.hi : `${word.hi}, ${word.latin}`}
              accessibilityRole="button"
              accessibilityState={{ disabled, selected }}
              disabled={disabled}
              key={word.hi}
              onPress={() => onPick(sourceIndex)}
              style={[styles.tile, picked !== null && !selected && styles.tileDimmed, selected && (correct ? styles.tileCorrect : styles.tileWrong)]}
              testID={`scene-choice-${sourceIndex}`}
            >
              {scriptPreference !== 'latin' ? <Text accessibilityLanguage="hi-IN" style={[styles.tileHindi, selected && correct && styles.tileOnCorrect, selected && !correct && styles.tileOnWrong]}>{word.hi}</Text> : null}
              {scriptPreference !== 'devanagari' ? <Text style={[scriptPreference === 'latin' ? styles.tileLatinOnly : styles.tileLatin, selected && correct && styles.tileOnCorrect, selected && !correct && styles.tileOnWrong]}>{word.latin}</Text> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const AVATAR_SIZE = 36;

const useStyles = makeStyles((c) => ({
  thread: { gap: spacing.md },
  exchange: { gap: spacing.md },
  faded: { opacity: 0.55 },
  sceneCard: { backgroundColor: c.backgroundWarm, borderRadius: radius.lg, borderCurve: 'continuous', overflow: 'hidden' },
  sceneRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: spacing.lg, paddingRight: spacing.sm, paddingVertical: spacing.sm },
  sceneArt: { width: '100%', height: 132 },
  sceneArtCompact: { height: 116 },
  sceneText: { ...type.body, color: c.ink, flex: 1 },
  listen: { width: layout.touchTarget, height: layout.touchTarget, borderRadius: radius.pill, backgroundColor: c.brandSoft, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  ashaRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, paddingRight: spacing.xl },
  avatar: { width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: radius.pill, backgroundColor: c.brandSoft },
  // Chat bubbles: three round corners and one tight corner on the speaker's side.
  ashaBubble: { flexShrink: 1, backgroundColor: c.paperRaised, ...lift(c), borderRadius: radius.lg, borderBottomLeftRadius: spacing.xs, borderCurve: 'continuous', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: 2 },
  bubbleHindi: { ...hindiType(20), color: c.ink },
  bubbleMeta: { ...type.caption, color: c.muted },
  bubbleLatinOnly: { ...type.label, color: c.ink },
  replyRow: { flexDirection: 'row', justifyContent: 'flex-end', paddingLeft: spacing.xxl },
  replyDone: { flexShrink: 1, backgroundColor: c.brandSoft, borderRadius: radius.lg, borderBottomRightRadius: spacing.xs, borderCurve: 'continuous', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: 2 },
  replyDoneText: { color: c.brandText },
  replyOpen: { flexShrink: 1, minWidth: 168, backgroundColor: c.paperRaised, borderWidth: 2, borderStyle: 'dashed', borderColor: c.brand, borderRadius: radius.lg, borderBottomRightRadius: spacing.xs, borderCurve: 'continuous', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: 2 },
  replyOpenWrong: { borderColor: c.danger, backgroundColor: c.dangerSoft },
  slot: { textDecorationLine: 'underline', textDecorationColor: c.brand, color: c.brand },
  slotWrong: { textDecorationLine: 'underline', textDecorationColor: c.danger, color: c.danger },
  tray: { gap: spacing.md },
  trayLabel: { ...type.eyebrow, color: c.muted },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tile: { minHeight: 56, minWidth: 88, flexGrow: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.paperRaised, borderWidth: 1.5, borderColor: c.lineStrong, borderRadius: radius.lg, borderCurve: 'continuous', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  tileDimmed: { opacity: 0.55 },
  tileCorrect: { backgroundColor: c.forest, borderColor: c.forest },
  tileWrong: { backgroundColor: c.dangerSoft, borderColor: c.danger },
  tileHindi: { ...hindiType(20), color: c.ink, textAlign: 'center' },
  tileLatin: { ...type.caption, color: c.muted, textAlign: 'center' },
  tileLatinOnly: { ...type.label, color: c.ink, textAlign: 'center' },
  tileOnCorrect: { color: c.white },
  tileOnWrong: { color: c.danger },
}));
