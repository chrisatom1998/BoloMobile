import { ExternalLink } from 'lucide-react-native';
import { Platform, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TapPressable as Pressable } from '@/components/tap-pressable';
import { showAppAlert } from '@/lib/app-alert';
import { openPublicPage, type PublicPage } from '@/lib/public-pages';
import { AI_CONSENT_VERSION } from '@/lib/storage';
import { makeStyles, radius, spacing, useSharedStyles, useTheme, type, lift } from '@/theme';

export default function PrivacyScreen() {
  const styles = useStyles();
  const sharedStyles = useSharedStyles();
  const insets = useSafeAreaInsets();
  function openPage(page: PublicPage, title: string) {
    void openPublicPage(page).catch((error: unknown) => {
      showAppAlert(`Could not open ${title}`, error instanceof Error ? error.message : 'Check your connection and try again.');
    });
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[styles.content, Platform.OS === 'android' && { paddingBottom: spacing.xxl + insets.bottom }]}
      style={sharedStyles.screen}
      testID="privacy-scroll"
    >
      <Text style={sharedStyles.eyebrow}>Effective December 9, 2026</Text>
      <Text style={sharedStyles.heading}>Privacy & data use</Text>
      <Text style={sharedStyles.body}>AI data-use consent notice version {AI_CONSENT_VERSION}</Text>
      <Text style={sharedStyles.body}>Bolo&apos;s core scenarios work without an account. Connected AI coaching is optional and requires consent to the current notice.</Text>

      <Section title="Data stored on your device">
        Saved phrases, daily goal, practice time, challenge status, consent record, and a random app identifier are stored locally. They are not encrypted, so do not use Bolo to store sensitive information. Up to 100 recent typed and transcribed Asha chat messages are encrypted on this device. When you start a new chat or a new voice call, the chat before it moves to Chat history, which keeps your 30 most recent past chats (up to 100 messages each) encrypted on this device until you delete them or newer chats replace them. Chat history holds no audio and is not uploaded. Bolo also keeps an encrypted Asha session log on this device. Last session shows your latest conversation. Up to two older conversations are kept briefly for crash recovery but hidden. All saved conversations expire within 30 days. Each saved session holds its start and end time, how it ended, the reply language, mode, lesson, the final transcript lines (up to 200 per session), and any phrases or lessons Asha saved during the call. The session log holds no audio and is not uploaded. If a report on a generated reply could not be sent because there was no connection, the reply text and your reason are kept on this device in a send queue and sent once Bolo is reachable again under your existing AI consent, for up to 7 days; queued reports are not sent while consent is withdrawn. Export progress in Settings creates an unencrypted backup file of your learning progress, without chat history, past chats, the session log, queued reports, your consent record, or the random app identifier, and saves it only where you choose; Bolo does not upload it.
      </Section>
      <Section title="Data processed for AI coaching">
        Fixed lesson and saved-phrase audio is bundled in the app and plays offline without sending text anywhere. After consent, Bolo sends selected replies to OpenAI to generate Asha&apos;s voice. If you also choose to hear your name in lessons and saved phrases, Bolo sends the sentence containing your name to OpenAI. These voice requests do not include the random app identifier. Typed coaching sends your message, a short recent conversation history, and the random app identifier to Bolo&apos;s backend. Live voice sends a WebRTC connection offer, selected reply language, short recent chat history, and random identifier through the backend to start a GPT-Live session, then exchanges microphone audio and Asha&apos;s spoken response directly with OpenAI over WebRTC. During a live voice call, after each spoken turn Bolo also sends the caption text of what you said and of Asha&apos;s reply, with the random app identifier, through Bolo&apos;s backend to OpenAI. This checks whether Asha corrected you, so the correction can be underlined in your transcript. One such check can be sent in the few seconds after a call ends. Bolo&apos;s backend does not keep this text. Pronunciation checks also send a temporary recording through Bolo&apos;s backend. OpenAI transcribes audio and generates speech or coaching. Normal connected content is not intentionally added to Bolo&apos;s report database. Bolo does not send contacts, location, photos, advertising identifiers, or background microphone audio.
      </Section>
      <Section title="Reports and retention">
        If you tap Report on a generated reply or pronunciation response, Bolo stores that response, your selected reason, the random app identifier, and the report time so the developer can investigate safety or quality problems. Reports are retained for up to 90 days. OpenAI does not use API data to train models unless the developer opts in and may keep abuse-monitoring logs for up to 30 days unless different data controls apply; the hosting provider may process limited operational logs.
      </Section>
      <Section title="Microphone behavior">
        Starting live voice requests microphone permission and opens a peer media stream. Your microphone stays on continuously until you mute it by tapping the orb. Tap again to unmute; you can speak while Asha is speaking. The stream and its tracks are released when you tap End (the close control), leave the screen, or the app leaves the foreground. Minimizing Asha keeps that same live session while you browse other screens in Bolo; it still ends when you tap End or the app leaves the foreground. Live voice does not create a recording file or capture microphone audio in the background. To tailor a live session, Bolo also sends your learner level, the suggested lesson, and a few of its phrases and your saved phrases. During the call Asha can ask the app for your on-device lesson and progress summary, save a phrase only after you approve it in the app, and record lesson practice; those requests and their results pass through OpenAI. Pronunciation recording begins only after its record control and stops when you tap Stop, leave the screen, or after 15 seconds; its temporary file is deleted after each request or cleanup. Pronunciation practice (the word-by-word scorer in Phrases) listens only after you tap Record and stops when you tap Stop, leave the screen, or after 15 seconds. It uses {Platform.OS === 'android'
          ? 'Android speech recognition. Bolo requests offline recognition, but some devices may use a speech service.'
          : Platform.OS === 'ios'
            ? 'iOS speech recognition on your iPhone when Hindi is available there, otherwise through Apple’s speech service.'
            : 'your phone’s speech recognition when available.'} Bolo&apos;s backend and OpenAI are not involved, no recording file is kept, and your scores stay on this device until you delete Bolo data. Bolo does not record in the background.
      </Section>
      <Section title="Delete data or withdraw consent">
        Bolo keeps learning preferences, scene mastery, review schedules, reminder settings, saved phrases, and up to 30 days of content-free reliability counts on this device. Those counters never include content or identifiers and are never uploaded. You can withdraw AI consent in Settings. This disables generated AI voice playback and connected coaching and removes any reports still waiting in the send queue without sending them; written scenes, bundled lesson audio, saved phrases, review, and recent local chat history remain available offline. Clear chat in Practice with Asha removes only the saved typed and voice chat from this device; it does not delete reports already submitted. Clear chat also deletes every past chat in Chat history, and you can delete a single past chat from its own screen. Clear chat also removes the transcript lines and saved-phrase and lesson notes from every session in the Asha session log, keeping only each session&apos;s date, length, and how it ended, and it keeps reports still waiting to be sent so they go out under your existing consent. You can also use Delete Bolo data to delete reports associated with this installation, clear all local data including diagnostics, chat history, past chats, the Asha session log, and any reports still waiting in the send queue, and replace its random identifier; it also ends a live voice call in progress. If Bolo cannot reach its server, local data is still cleared and the identifier is replaced, and Bolo shows the old app ID so you can contact support to delete any remaining server reports. Uninstalling clears local data but does not itself send a report-deletion request, so use Settings before uninstalling if you have submitted reports.
      </Section>
      <Section title="Children">
        Bolo is a general-audience language-learning app and is not directed to children under 13. A parent or guardian who believes a child submitted personal information can use the Support page to request help or deletion.
      </Section>
      <Section title="Service providers and international processing">
        Connected coaching uses Bolo&apos;s hosted backend and OpenAI. These providers may process content in the United States and other countries, where data-protection rules may differ from those where you live. Their infrastructure handles content under their applicable service terms and safeguards.
      </Section>

      <View style={styles.links}>
        <PolicyLink label="Public Privacy Policy" onPress={() => openPage('privacy', 'Privacy Policy')} />
        <PolicyLink label="Support and privacy requests" onPress={() => openPage('support', 'Support')} />
        <PolicyLink label="Terms of Use" onPress={() => openPage('terms', 'Terms of Use')} />
      </View>
    </ScrollView>
  );
}

function Section({ children, title }: { children: React.ReactNode; title: string }) {
  const styles = useStyles();
  return <View style={styles.section}><Text accessibilityRole="header" style={styles.title}>{title}</Text><Text style={styles.body}>{children}</Text></View>;
}

function PolicyLink({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="link" onPress={onPress} style={styles.link}>
      <Text style={styles.linkText}>{label}</Text><ExternalLink color={colors.forest} size={17} />
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  content: { padding: spacing.xl, paddingBottom: spacing.xxl, gap: spacing.lg },
  section: { gap: spacing.sm },
  title: { ...type.label, color: c.ink, fontWeight: '700' },
  body: { ...type.body, color: c.muted },
  links: { gap: spacing.sm, paddingTop: spacing.sm },
  link: { minHeight: 48, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: c.paperRaised, ...lift(c), paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  linkText: { ...type.label, flex: 1, color: c.brandText, fontWeight: '700' },
}));
