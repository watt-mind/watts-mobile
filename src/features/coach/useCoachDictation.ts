import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { friendlyError } from '@/src/api/errors';

import { MICROPHONE_BLOCKED, requestAccess } from '@/src/lib/permissionAccess';

import { deleteRecording, transcribeChatAudio } from './api';
import { appendTranscript } from './dictation';
import { t } from '@/src/i18n';

type ExpoAudioModule = typeof import('expo-audio');

type UseCoachDictationOptions = {
  /** When false, block starting a new recording. Stop remains available while recording. */
  canStart: boolean;
  /** A voice note belongs to the chat it was started in and is dropped when that changes. */
  roomId: string | null;
  input: string;
  setInput: (value: string) => void;
};

type UseCoachDictationResult = {
  isRecording: boolean;
  isTranscribing: boolean;
  statusLine: string | null;
  error: string | null;
  clearError: () => void;
  toggleRecording: () => Promise<void>;
};

const UNAVAILABLE_MESSAGE = t(
  'Dictation needs a rebuilt native app. Run pnpm ios (or pnpm android) after adding expo-audio.',
);

function getExpoAudio(): ExpoAudioModule | null {
  try {
    // Resolves native ExpoAudio at require time; missing binary throws.
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- graceful missing-binary fallback
    return require('expo-audio') as ExpoAudioModule;
  } catch {
    return null;
  }
}

const ExpoAudio = getExpoAudio();

function useCoachDictationUnavailable(): UseCoachDictationResult {
  const [error, setError] = useState<string | null>(null);
  const clearError = useCallback(() => setError(null), []);
  const toggleRecording = useCallback(async () => {
    setError(UNAVAILABLE_MESSAGE);
  }, []);

  return {
    isRecording: false,
    isTranscribing: false,
    statusLine: null,
    error,
    clearError,
    toggleRecording,
  };
}

function useCoachDictationNative(options: UseCoachDictationOptions): UseCoachDictationResult {
  const {
    RecordingPresets,
    getRecordingPermissionsAsync,
    requestRecordingPermissionsAsync,
    setAudioModeAsync,
    useAudioRecorder,
    useAudioRecorderState,
  } = ExpoAudio!;
  const { canStart, roomId, input, setInput } = options;
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef(input);
  const roomIdRef = useRef(roomId);
  const busyRef = useRef(false);
  const ownsRecordingModeRef = useRef(false);
  /** Changes when a recording is dropped, also while it is still being prepared. */
  const recordingRef = useRef(0);

  useEffect(() => {
    inputRef.current = input;
  }, [input]);

  const discardRecording = useCallback(() => {
    recordingRef.current += 1;
    if (!ownsRecordingModeRef.current) return;
    ownsRecordingModeRef.current = false;
    void (async () => {
      try {
        await recorder.stop();
        if (recorder.uri) deleteRecording(recorder.uri);
      } catch {
        // Not recording yet or anymore.
      }
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    })();
  }, [recorder, setAudioModeAsync]);

  // The tab stays mounted when the athlete leaves it.
  useFocusEffect(useCallback(() => discardRecording, [discardRecording]));

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      // Android also reports the permission dialog, when there is nothing to drop yet.
      if (state === 'background' && ownsRecordingModeRef.current) discardRecording();
    });
    return () => subscription.remove();
  }, [discardRecording]);

  useEffect(() => {
    if (roomIdRef.current === roomId) return;
    roomIdRef.current = roomId;
    // The Stop button isn't reachable in every room, so the recording can't go on there.
    discardRecording();
  }, [discardRecording, roomId]);

  const clearError = useCallback(() => setError(null), []);

  const startRecording = useCallback(async () => {
    setError(null);
    const recording = (recordingRef.current += 1);
    const isAbandoned = () => recordingRef.current !== recording;
    const granted = await requestAccess(
      getRecordingPermissionsAsync,
      requestRecordingPermissionsAsync,
      MICROPHONE_BLOCKED,
    );
    if (isAbandoned()) return;
    if (!granted) {
      setError(t('Allow microphone access to use dictation.'));
      return;
    }

    const restorePlayback = () => setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    ownsRecordingModeRef.current = true;
    try {
      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: true,
      });
      if (isAbandoned()) {
        await restorePlayback();
        return;
      }
      await recorder.prepareToRecordAsync();
      if (isAbandoned()) {
        // Again, in case it was dropped before the recorder was ready.
        await restorePlayback();
        return;
      }
      recorder.record();
    } catch (err) {
      ownsRecordingModeRef.current = false;
      // Preserves the original recording error.
      await restorePlayback();
      if (isAbandoned()) return;
      throw err;
    }
  }, [getRecordingPermissionsAsync, recorder, requestRecordingPermissionsAsync, setAudioModeAsync]);

  const stopAndTranscribe = useCallback(async () => {
    setError(null);
    const recordedInRoom = roomIdRef.current;
    // From here on it is a finished voice note, which leaving the screen doesn't drop.
    ownsRecordingModeRef.current = false;
    try {
      await recorder.stop();
    } finally {
      // `setAudioModeAsync` is app-global. Restore playback mode before the
      // network transcription so Coach chat does not retain play-and-record.
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {
        // A mode-reset failure must not discard an otherwise valid recording.
      });
    }
    if (roomIdRef.current !== recordedInRoom) return;
    const uri = recorder.uri;
    if (!uri) {
      setError(t('Could not capture your voice note.'));
      return;
    }

    setIsTranscribing(true);
    try {
      const transcript = await transcribeChatAudio({
        uri,
        mediaType: 'audio/mp4',
        filename: 'dictation.m4a',
      });
      if (roomIdRef.current !== recordedInRoom) return;
      setInput(appendTranscript(inputRef.current, transcript));
    } catch (err) {
      if (roomIdRef.current !== recordedInRoom) return;
      setError(friendlyError(err, t('Could not transcribe your voice note.')));
    } finally {
      deleteRecording(uri);
      setIsTranscribing(false);
    }
  }, [recorder, setAudioModeAsync, setInput]);

  const toggleRecording = useCallback(async () => {
    if (busyRef.current || isTranscribing) return;
    busyRef.current = true;
    try {
      if (recorderState.isRecording) {
        // Always allow stop — even if canStart flipped false mid-recording (e.g. send/stream).
        await stopAndTranscribe();
      } else if (canStart) {
        await startRecording();
      }
    } catch (err) {
      setError(friendlyError(err, t('Could not start microphone recording.')));
    } finally {
      busyRef.current = false;
    }
  }, [canStart, isTranscribing, recorderState.isRecording, startRecording, stopAndTranscribe]);

  const statusLine = recorderState.isRecording
    ? t('Recording voice note…')
    : isTranscribing
      ? t('Transcribing your voice note…')
      : null;

  return {
    isRecording: recorderState.isRecording,
    isTranscribing,
    statusLine,
    error,
    clearError,
    toggleRecording,
  };
}

/** Soft-fails when the installed binary lacks ExpoAudio (stale dev client). */
export const useCoachDictation = ExpoAudio ? useCoachDictationNative : useCoachDictationUnavailable;
