import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { View } from 'react-native';

import { PronunciationList } from '@/components/pronunciation/pronunciation-list';
import { PronunciationPractice } from '@/components/pronunciation/pronunciation-practice';
import { getPronunciationPhrase, pronunciationPhrases } from '@/data/pronunciation-phrases';
import { usePronunciationProgress } from '@/lib/pronunciation-progress-store';
import { useSharedStyles } from '@/theme';

export { RouteErrorBoundary as ErrorBoundary } from '@/components/app-error-boundary';

/** `/pronunciation` lists the phrases; `/pronunciation?phrase=g1` practices one. */
function practiceHref(id: string) {
  return { pathname: '/pronunciation', params: { phrase: id } } as unknown as Href;
}

export default function PronunciationScreen() {
  const router = useRouter();
  const sharedStyles = useSharedStyles();
  const params = useLocalSearchParams<{ phrase?: string | string[] }>();
  const phraseId = Array.isArray(params.phrase) ? params.phrase[0] : params.phrase;
  const phrase = phraseId ? getPronunciationPhrase(phraseId) : undefined;
  const { progress, saveFailed } = usePronunciationProgress();

  if (!phrase) {
    return (
      <View style={sharedStyles.screen}>
        <Stack.Screen options={{ title: 'Pronunciation', headerLargeTitle: true }} />
        <PronunciationList onSelect={(selected) => router.push(practiceHref(selected.id))} progress={progress} saveFailed={saveFailed} />
      </View>
    );
  }

  const index = pronunciationPhrases.findIndex((item) => item.id === phrase.id);
  const next = pronunciationPhrases[(index + 1) % pronunciationPhrases.length] ?? phrase;

  return (
    <View style={sharedStyles.screen}>
      <Stack.Screen options={{ title: 'Practice', headerLargeTitle: false }} />
      {/* Keyed by phrase so an attempt, its audio and its microphone session never carry over. */}
      <PronunciationPractice key={phrase.id} onNext={() => router.replace(practiceHref(next.id))} phrase={phrase} progress={progress[phrase.id]} />
    </View>
  );
}
