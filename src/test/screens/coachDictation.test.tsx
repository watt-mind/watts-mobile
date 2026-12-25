import { act, renderHook } from '@testing-library/react';
import { AppState } from 'react-native';
import { beforeEach, expect, it, vi } from 'vitest';

const audio = vi.hoisted(() => ({
  recorder: {
    uri: 'file:///note.m4a',
    prepareToRecordAsync: vi.fn(async () => {}),
    record: vi.fn(),
    stop: vi.fn(async () => {}),
  },
  state: { isRecording: false },
  setAudioModeAsync: vi.fn(async () => {}),
}));
// It is loaded with `require`, which `vi.mock` doesn't reach.
await vi.hoisted(async () => {
  const Module = (await import('node:module')).default as unknown as {
    _load: (id: string, ...rest: unknown[]) => unknown;
  };
  const load = Module._load;
  const access = async () => ({ granted: true });
  Module._load = (id, ...rest) =>
    id === 'expo-audio'
      ? {
          RecordingPresets: {},
          getRecordingPermissionsAsync: access,
          requestRecordingPermissionsAsync: access,
          setAudioModeAsync: audio.setAudioModeAsync,
          useAudioRecorder: () => audio.recorder,
          useAudioRecorderState: () => audio.state,
        }
      : load(id, ...rest);
});
const screenFocus = vi.hoisted(() => ({ blur: undefined as (() => void) | undefined }));
vi.mock('expo-router', async () => {
  const { useEffect } = await import('react');
  return {
    useFocusEffect: (effect: () => () => void) =>
      useEffect(() => (screenFocus.blur = effect()), [effect]),
  };
});
const api = vi.hoisted(() => ({ deleteRecording: vi.fn(), transcribeChatAudio: vi.fn() }));
vi.mock('@/src/features/coach/api', () => api);
const requestAccess = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/permissionAccess', () => ({ requestAccess, MICROPHONE_BLOCKED: {} }));

import { useCoachDictation } from '@/src/features/coach/useCoachDictation';

let changeAppState: (state: string) => void;
const setInput = vi.fn();
const show = () =>
  renderHook(() => useCoachDictation({ canStart: true, roomId: 'a', input: '', setInput }));

beforeEach(() => {
  audio.state.isRecording = false;
  requestAccess.mockResolvedValue(true);
  vi.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    changeAppState = listener as typeof changeAppState;
    return { remove: vi.fn() };
  });
});

it.each([
  ['the athlete leaves the tab', () => screenFocus.blur!()],
  ['the app goes to the background', () => changeAppState('background')],
])('drops the recording when %s', async (_name, leave) => {
  const { result } = show();
  await act(() => result.current.toggleRecording());
  expect(audio.recorder.record).toHaveBeenCalledOnce();
  await act(async () => leave());
  expect(audio.recorder.stop).toHaveBeenCalledOnce();
  expect(audio.setAudioModeAsync).toHaveBeenLastCalledWith({ allowsRecording: false });
  expect(api.deleteRecording).toHaveBeenCalledWith('file:///note.m4a');
  expect(api.transcribeChatAudio).not.toHaveBeenCalled();
});

it('does not start a recording that was still being prepared', async () => {
  let ready!: () => void;
  audio.recorder.prepareToRecordAsync.mockReturnValueOnce(
    new Promise((resolve) => (ready = resolve)),
  );
  const { result } = show();
  await act(async () => void result.current.toggleRecording());
  await act(async () => screenFocus.blur!());
  await act(async () => ready());
  expect(audio.recorder.record).not.toHaveBeenCalled();
  expect(audio.setAudioModeAsync).toHaveBeenLastCalledWith({ allowsRecording: false });
});

it('goes on after the permission dialog, which Android reports as the background', async () => {
  let allow!: (granted: boolean) => void;
  requestAccess.mockReturnValueOnce(new Promise((resolve) => (allow = resolve)));
  const { result } = show();
  await act(async () => void result.current.toggleRecording());
  await act(async () => changeAppState('background'));
  await act(async () => allow(true));
  expect(audio.recorder.record).toHaveBeenCalledOnce();
});

it('still writes down a voice note that was finished before', async () => {
  let finish!: (text: string) => void;
  api.transcribeChatAudio.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  audio.state.isRecording = true;
  const { result } = show();
  await act(async () => void result.current.toggleRecording());
  await act(async () => screenFocus.blur!());
  expect(api.deleteRecording).not.toHaveBeenCalled();
  await act(async () => finish('Easy ride'));
  expect(setInput).toHaveBeenCalledWith('Easy ride');
});
