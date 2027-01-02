import { RecordingPresets, useAudioRecorder, useAudioRecorderState } from 'expo-audio';

export type VoiceTurnRecorder = {
  uri: string | null;
  prepareToRecordAsync: () => Promise<void>;
  record: () => void;
  stop: () => Promise<void>;
  discard?: () => void;
};

export function useVoiceTurnRecorder(_recordingStartedAt: number | null) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);
  const adaptedRecorder: VoiceTurnRecorder = recorder;
  return { recorder: adaptedRecorder, recorderState };
}

export function useVoiceTurnFocusCleanup(_discard: () => void) {}
