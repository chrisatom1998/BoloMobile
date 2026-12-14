import { useCallback, useEffect, useRef, useState } from 'react';

import { speakText } from '@/lib/speech';
import type { VoiceAudioMode } from '@/lib/voice';
import type { AshaResponseLanguage } from '@/state/app-state-types';

// One canonical message for every screen that surfaces a failed voice playback.
const playbackFallbackMessage = 'Bolo could not play the voice.';

type SpeakOptions = [
  signal?: AbortSignal,
  playbackRate?: number,
  language?: AshaResponseLanguage,
  audioMode?: VoiceAudioMode,
  normalizeGeneratedChatReply?: boolean,
];

export function useSpeakText(approvedLessonName?: string | null) {
  const [audioError, setAudioError] = useState('');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const clearAudioError = useCallback(() => {
    setAudioError('');
  }, []);

  // Options are forwarded as a rest tuple so callers keep the exact `speakText`
  // argument shape they need instead of always pinning a language or rate.
  // True means the clip finished. False means it failed or was cancelled, so a
  // hint the learner never heard can be told apart from one that played.
  const speak = useCallback(async (text: string, ...options: SpeakOptions): Promise<boolean> => {
    setAudioError('');
    try {
      if (approvedLessonName !== undefined) {
        // Saved introductions can end in a danda, a period or no punctuation.
        // Match the name itself exactly so approval cannot carry to a different name.
        const line = text.trim().replace(/[।.!?…]+$/u, '').trimEnd();
        const name = (/^मेरा नाम (.+) है$/u.exec(line) ?? /^mera naam (.+) hai$/iu.exec(line))?.[1];
        if (name && name === approvedLessonName) {
          return await speakText({ lessonName: name }, ...options);
        }
        if (name && name.length <= 40 && name !== 'क्रिस' && name !== 'एक कमरा'
          && !/\s(?:है|hai)\s/iu.test(name)) {
          return await speakText('मेरा नाम ... है।', ...options);
        }
      }
      return await speakText(text, ...options);
    } catch (error) {
      if (mountedRef.current && !options[0]?.aborted) {
        setAudioError(error instanceof Error ? error.message : playbackFallbackMessage);
      }
      return false;
    }
  }, [approvedLessonName]);

  return { audioError, clearAudioError, speak };
}
