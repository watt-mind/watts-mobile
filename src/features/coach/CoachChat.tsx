/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActionSheetIOS,
  ActivityIndicator,
  FlatList,
  Image,
  Keyboard,
  Modal,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInRight,
  FadeOut,
  LinearTransition,
} from 'react-native-reanimated';
import { Button } from '@/src/components/Button';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { AnimatedView } from '@/src/components/AnimatedView';
import { AppIcon, type IconName } from '@/src/components/AppIcon';
import { hapticLight, hapticSuccess } from '@/src/lib/haptics';
import { CoachChatSkeleton } from '@/src/components/Skeleton';
import { Spinner } from '@/src/components/Spinner';
import { useAnnounce } from '@/src/hooks/useAnnounce';
import { useKeyboardOverlap } from '@/src/hooks/useKeyboardOverlap';
import type { ThemeColors } from '@/src/theme/colors';
import { useThemeColors } from '@/src/theme/useThemeColors';

import {
  approvalPreviewLine,
  extractPendingApprovals,
  humanizeToolName,
  isActiveTurnStatus,
  messageCompletedAction,
  messageImageParts,
  displayMessageText,
  resolveToolDomain,
  toolInProgressSummaries,
  toolOutcomeSummaries,
} from './mapMessages';
import { MarkdownLite } from './markdownLite';
import { askToReportAnswer } from './reportAnswer';
import { RoomListSheet } from './RoomListSheet';
import { takeSessionDiscuss } from './sessionDiscussStore';
import {
  COACH_STARTER_PROMPTS,
  DISCUSS_SESSION_PROMPT,
  DISCUSS_TODAY_PROMPT,
} from './starterPrompts';
import { filterSubmittedApprovals } from './toolApproval';
import type {
  CoachUIMessage,
  ToolDomain,
  ToolInProgressSummary,
  ToolOutcomeSummary,
} from './types';
import { TypingIndicator } from './TypingIndicator';
import { useCoachChat } from './useCoachChat';
import { useCoachDictation } from './useCoachDictation';
import { useTypingFloor } from './useTypingFloor';
import { QuotaLimitCard } from '@/src/features/subscriptions/QuotaLimitCard';
import { t } from '@/src/i18n';
import { SheetBody } from '@/src/components/SheetBody';

function ChatGlyph({ icon, size = 18, tint }: { icon: IconName; size?: number; tint?: string }) {
  const theme = useThemeColors();
  const color = tint ?? theme.textPrimary;
  return <AppIcon name={icon} size={size} tintColor={color} />;
}

/**
 * Domain glyph + tint. The tint comes from the caller's theme so each hue keeps
 * its meaning while staying legible on both surfaces — the raw accents these
 * replaced ran 1.84:1–2.46:1 on light `#fafafa`, well under the AA 4.5:1 floor.
 */
function domainGlyph(domain: ToolDomain, theme: ThemeColors): { icon: IconName; tint: string } {
  switch (domain) {
    case 'nutrition':
      return { icon: 'fork-knife', tint: theme.successOnSurface };
    case 'wellness':
      return { icon: 'heartbeat', tint: theme.dangerOnSurface };
    case 'planning':
      return { icon: 'calendar-dots', tint: theme.macroFatOnSurface };
    case 'workouts':
      return { icon: 'person-simple-run', tint: theme.recoveryOnSurface };
    default:
      return { icon: 'wrench', tint: theme.textMuted };
  }
}

function domainAccentBorder(domain: ToolDomain): string {
  switch (domain) {
    case 'nutrition':
      return 'border-success/40';
    case 'wellness':
      return 'border-border';
    case 'planning':
      return 'border-border';
    case 'workouts':
      return 'border-border';
    default:
      return 'border-border';
  }
}

function ToolProgressChip({ item }: { item: ToolInProgressSummary }) {
  const theme = useThemeColors();
  const glyph = domainGlyph(item.domain, theme);
  return (
    <View
      className={`mt-2 flex-row items-center gap-2 rounded-xl border bg-card px-3 py-2 ${domainAccentBorder(item.domain)}`}
    >
      {/* Not `<Spinner />`: the tint is data-driven, not semantic — it carries the
running tool's domain (one of five hues from `domainGlyph`) and must match
the glyph beside it. A closed brand/muted/danger union cannot express that,
and should not try to. Allowlisted in `spinnerUsage.test.ts`. */}
      <ActivityIndicator accessible={false} size="small" color={glyph.tint} />
      <ChatGlyph icon={glyph.icon} size={14} tint={glyph.tint} />
      <Text className="flex-1 text-sm text-text-muted">{item.label}</Text>
    </View>
  );
}

function ToolOutcomeCard({ outcome }: { outcome: ToolOutcomeSummary }) {
  const theme = useThemeColors();
  const glyph = domainGlyph(outcome.domain, theme);
  const containerClass =
    outcome.status === 'success'
      ? 'border-success/50 bg-tint-success'
      : outcome.status === 'denied'
        ? `bg-card ${domainAccentBorder(outcome.domain)}`
        : 'border-danger/50 bg-tint-error';
  const textClass =
    outcome.status === 'success'
      ? 'text-success'
      : outcome.status === 'denied'
        ? 'text-text-muted'
        : 'text-danger';
  const iconTint =
    outcome.status === 'success'
      ? glyph.tint
      : outcome.status === 'denied'
        ? theme.textMuted
        : theme.dangerOnSurface;
  return (
    <View
      className={`mt-2 flex-row items-start gap-2 rounded-xl border px-3 py-2 ${containerClass}`}
    >
      <View className="mt-0.5">
        <ChatGlyph icon={glyph.icon} size={14} tint={iconTint} />
      </View>
      <Text className={`flex-1 text-sm font-medium ${textClass}`}>{outcome.message}</Text>
    </View>
  );
}

/**
 * Stable 0–1 jitter seed from the message id. Deterministic on purpose:
 * `Math.random()` would reshuffle the spring on every re-render and make a
 * streaming bubble twitch mid-flight.
 */
function jitterSeed(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return ((hash >>> 0) % 1000) / 1000;
}

function Bubble({
  message,
  isFresh,
  submittedApprovalIds,
  onApprove,
}: {
  message: CoachUIMessage;
  /** Arrived during this session — replayed history must not re-animate on open. */
  isFresh: boolean;
  /** Approvals already sent — their cards go away the moment they are tapped. */
  submittedApprovalIds: string[];
  onApprove: (payload: { approvalId: string; approved: boolean }) => void;
}) {
  const theme = useThemeColors();
  const isUser = message.role === 'user';
  const seed = jitterSeed(message.id);
  const typing = Boolean(message.metadata?.syntheticTyping);
  // Only the live bubble morphs. Putting `layout` on every row makes FlatList's
  // recycled rows animate between sizes when the data swaps wholesale (room
  // change), which reads as the whole list flickering.
  const morphing = typing || (!isUser && isActiveTurnStatus(message.metadata?.turnStatus));
  const text = displayMessageText(message).trim();
  const images = messageImageParts(message);
  const approvals = filterSubmittedApprovals(
    extractPendingApprovals(message),
    submittedApprovalIds,
  );
  const toolNotes = toolOutcomeSummaries(message);
  const toolProgress = toolInProgressSummaries(message);

  return (
    <AnimatedView
      entering={
        isFresh
          ? (isUser ? FadeInRight : FadeInDown)
              .springify()
              // ±2 damping / ±20 stiffness — enough that consecutive bubbles
              // don't land in lockstep, too little to read as inconsistent.
              .damping(17 + seed * 2)
              .stiffness(210 + seed * 20)
          : undefined
      }
      className={`mb-3 max-w-[88%] ${isUser ? 'self-end' : 'self-start'}`}
    >
      <AnimatedView
        // damping ≈ 2·√stiffness keeps the morph critically damped, so the growing
        // edge settles instead of wobbling past its final width.
        layout={morphing ? LinearTransition.springify().damping(28).stiffness(200) : undefined}
        className={`rounded-2xl px-4 py-3 ${
          isUser ? 'bg-brand-action' : 'border border-border-strong bg-card'
        }`}
      >
        {typing ? (
          <AnimatedView exiting={FadeOut.duration(150)} className="flex-row items-center gap-2">
            <Text className="text-sm text-text-muted">{t('Coach is typing…')}</Text>
            <TypingIndicator />
          </AnimatedView>
        ) : (
          <Animated.View entering={isFresh ? FadeIn.duration(200) : undefined}>
            {images.map((image) => (
              <Image
                accessible
                accessibilityLabel={t('Photo')}
                key={image.url}
                source={{ uri: image.url }}
                className="mb-2 h-40 w-52 rounded-xl"
                resizeMode="cover"
              />
            ))}
            {text ? (
              isUser ? (
                <Text
                  accessibilityLabel={t('You: {text}', { text })}
                  className="text-base leading-6 text-on-brand"
                >
                  {text}
                </Text>
              ) : (
                <MarkdownLite text={text} className="text-base leading-6 text-text-primary" />
              )
            ) : null}
            {!text && images.length === 0 && !typing ? (
              <Text className={`text-base ${isUser ? 'text-on-brand' : 'text-text-primary'}`}>
                …
              </Text>
            ) : null}
          </Animated.View>
        )}
      </AnimatedView>

      {!isUser && !morphing && text ? (
        <Pressable
          testID="coach-report-answer"
          accessibilityRole="button"
          accessibilityLabel={t('Report this answer')}
          className="self-start px-1 py-1.5"
          hitSlop={8}
          onPress={() => askToReportAnswer(message.id)}
        >
          <Text className="text-xs text-text-muted">{t('Report')}</Text>
        </Pressable>
      ) : null}

      {toolProgress.map((item) => (
        <ToolProgressChip key={item.id} item={item} />
      ))}

      {toolNotes.map((note) => (
        <ToolOutcomeCard key={note.id} outcome={note} />
      ))}

      {approvals.map((approval) => {
        const preview = approvalPreviewLine(approval.args);
        const domain = resolveToolDomain(approval.toolName);
        const glyph = domainGlyph(domain, theme);
        return (
          <View
            key={approval.toolCallId}
            className={`mt-2 rounded-xl border border-modify/40 bg-modify/10 px-3 py-3 ${domainAccentBorder(domain)}`}
          >
            <View className="flex-row items-center gap-2">
              <ChatGlyph icon={glyph.icon} size={14} tint={glyph.tint} />
              <Text className="flex-1 text-sm font-semibold text-modify">
                {t('Approve {toolName}?', { toolName: humanizeToolName(approval.toolName) })}
              </Text>
            </View>
            {preview ? (
              <Text className="mt-1 text-xs text-modify/80" numberOfLines={2}>
                {preview}
              </Text>
            ) : null}
            <View className="mt-3 flex-row gap-2">
              <View className="flex-1">
                <Button
                  label={t('Approve')}
                  onPress={() => onApprove({ approvalId: approval.toolCallId, approved: true })}
                />
              </View>
              <View className="flex-1">
                <Button
                  label={t('Deny')}
                  variant="secondary"
                  onPress={() => onApprove({ approvalId: approval.toolCallId, approved: false })}
                />
              </View>
            </View>
          </View>
        );
      })}
    </AnimatedView>
  );
}

function AttachSheet({
  visible,
  onClose,
  onCamera,
  onLibrary,
}: {
  visible: boolean;
  onClose: () => void;
  onCamera: () => void;
  onLibrary: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessible={false} className="flex-1 justify-end bg-black/50" onPress={onClose}>
        <Pressable
          accessible={false}
          className="rounded-t-3xl border-t border-border-strong bg-card"
          onPress={(event) => event.stopPropagation()}
        >
          <SheetBody className="px-5 pb-10 pt-4">
            <View className="mb-4 items-center">
              <View className="h-1 w-10 rounded-full bg-border-strong" />
            </View>
            <Text accessibilityRole="header" className="text-lg font-semibold text-text-primary">
              {t('Attach photo')}
            </Text>
            <Text className="mt-1 text-sm text-text-muted">
              {t('Send a meal or context photo to Coach.')}
            </Text>
            <Pressable
              accessibilityRole="button"
              className="mt-5 rounded-xl border border-border-strong px-4 py-3.5 active:opacity-80"
              onPress={() => {
                onClose();
                onCamera();
              }}
            >
              <Text className="text-base font-semibold text-text-primary">{t('Camera')}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              className="mt-2 rounded-xl border border-border-strong px-4 py-3.5 active:opacity-80"
              onPress={() => {
                onClose();
                onLibrary();
              }}
            >
              <Text className="text-base font-semibold text-text-primary">
                {t('Photo library')}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              className="mt-3 px-4 py-3 active:opacity-80"
              onPress={onClose}
            >
              <Text className="text-center text-base font-semibold text-text-muted">
                {t('Cancel')}
              </Text>
            </Pressable>
          </SheetBody>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function CoachChat({
  targetRoomId,
  autoAttach,
  discussToday = false,
  discussSession = false,
  onActionHandled,
}: {
  targetRoomId?: string | null;
  autoAttach?: 'camera' | 'library' | null;
  /** When true, start (or open a new) chat seeded with today’s recommendation context. */
  discussToday?: boolean;
  /** When true, start chat seeded with staged planned/activity session context. */
  discussSession?: boolean;
  /** Clears the request above. The tab stays mounted, so the next one has to look new. */
  onActionHandled?: () => void;
}) {
  const theme = useThemeColors();
  const listRef = useRef<FlatList<CoachUIMessage>>(null);
  const autoAttachHandled = useRef(false);
  const discussHandled = useRef(false);
  const historyIds = useRef<Set<string>>(new Set());
  const historyCaptured = useRef(false);
  const capturedRoomId = useRef<string | null | undefined>(undefined);
  const wasStreaming = useRef(false);
  const [attachSheetOpen, setAttachSheetOpen] = useState(false);
  const { containerRef, overlap } = useKeyboardOverlap();
  const chat = useCoachChat({ targetRoomId });
  const followEnd = useRef(true);
  const dragging = useRef(false);
  useEffect(() => {
    followEnd.current = true;
    dragging.current = false;
  }, [chat.roomId]);
  useEffect(() => {
    // Whoever sends wants to see the message and its answer.
    if (chat.sending) followEnd.current = true;
  }, [chat.sending]);
  const trackScroll = ({
    nativeEvent: { contentOffset, contentSize, layoutMeasurement },
  }: NativeSyntheticEvent<NativeScrollEvent>) => {
    followEnd.current = contentSize.height - layoutMeasurement.height - contentOffset.y < 48;
    if (contentOffset.y < 80 && !followEnd.current) void chat.loadOlder();
  };
  const { failedDiscussion } = chat;
  const listMessages = useTypingFloor(chat.displayMessages, chat.roomId);
  const dictation = useCoachDictation({
    canStart: !chat.isReadOnly && !chat.sending,
    roomId: chat.roomId,
    input: chat.input,
    setInput: chat.setInput,
  });
  useAnnounce(chat.sendError);
  useAnnounce(chat.error);
  useAnnounce(dictation.error);
  useAnnounce(chat.notice);

  useEffect(() => {
    if (listMessages.length === 0) return;
    const timer = setTimeout(() => {
      if (followEnd.current) listRef.current?.scrollToEnd({ animated: true });
    }, 50);
    return () => clearTimeout(timer);
  }, [listMessages, chat.streaming]);

  // Snapshot the loaded history so only messages that arrive live animate in.
  // Re-armed per room: without this, switching or creating a room would replay
  // the entrance animation for every message in it, which reads as a flash.
  useEffect(() => {
    if (capturedRoomId.current === chat.roomId || chat.loading) return;
    capturedRoomId.current = chat.roomId;
    historyCaptured.current = true;
    historyIds.current = new Set(chat.displayMessages.map((message) => message.id));
  }, [chat.roomId, chat.loading, chat.displayMessages]);

  // Reward only replies where the coach actually did something (logged, planned,
  // rescheduled). Plain answers and read-only lookups stay silent so the haptic
  // keeps meaning "that landed" instead of firing on every message.
  useEffect(() => {
    if (wasStreaming.current && !chat.streaming) {
      const last = chat.displayMessages[chat.displayMessages.length - 1];
      if (last && messageCompletedAction(last)) hapticSuccess();
      // A live region would read every token, so both platforms announce the finished answer once.
      const answer = last?.role === 'assistant' ? displayMessageText(last).trim() : '';
      const questions = last
        ? extractPendingApprovals(last).map((approval) =>
            t('Approve {toolName}?', { toolName: humanizeToolName(approval.toolName) }),
          )
        : [];
      const spoken = [answer, ...questions].filter(Boolean).join(' ');
      if (spoken) AccessibilityInfo.announceForAccessibility(spoken);
    }
    wasStreaming.current = chat.streaming;
    // Latest message is read only on the streaming edge, not tracked as a dep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.streaming]);

  // Keep the newest messages visible above the composer when the keyboard opens.
  useEffect(() => {
    if (overlap === 0) return;
    const timer = setTimeout(() => {
      listRef.current?.scrollToEnd({ animated: true });
    }, 50);
    return () => clearTimeout(timer);
  }, [overlap]);

  useEffect(() => {
    const willShowSub = Keyboard.addListener('keyboardWillShow', () => {
      listRef.current?.scrollToEnd({ animated: true });
    });
    const didShowSub = Keyboard.addListener('keyboardDidShow', () => {
      setTimeout(() => {
        listRef.current?.scrollToEnd({ animated: true });
      }, 50);
    });

    return () => {
      willShowSub.remove();
      didShowSub.remove();
    };
  }, []);

  useEffect(() => {
    if (!autoAttach) autoAttachHandled.current = false;
    if (!autoAttach || autoAttachHandled.current || !chat.roomId) return;
    if (chat.loading || chat.error || chat.isReadOnly) return;
    autoAttachHandled.current = true;
    onActionHandled?.();
    if (autoAttach === 'camera') {
      void chat.attachFromCamera();
    } else {
      void chat.attachFromLibrary();
    }
    // Once per request, when Coach has finished loading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAttach, chat.roomId, chat.loading, chat.error, chat.isReadOnly]);

  useEffect(() => {
    const discuss = discussToday || discussSession;
    if (!discuss) discussHandled.current = false;
    if (!discuss || discussHandled.current || !chat.roomId) return;
    if (chat.loading || chat.error || chat.sending) return;
    discussHandled.current = true;
    onActionHandled?.();
    const session = takeSessionDiscuss();
    void chat.startDiscussion(
      discussSession ? DISCUSS_SESSION_PROMPT : DISCUSS_TODAY_PROMPT,
      discussSession ? session : null,
    );
    // Once per request, when Coach has finished loading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discussToday, discussSession, chat.roomId, chat.loading, chat.error, chat.sending]);

  const openAttachMenu = () => {
    if (chat.isReadOnly || chat.sending || dictation.isRecording || dictation.isTranscribing) {
      return;
    }
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: t('Attach photo'),
          message: t('Send a meal or context photo to Coach.'),
          options: [t('Cancel'), t('Camera'), t('Photo library')],
          cancelButtonIndex: 0,
        },
        (buttonIndex) => {
          if (buttonIndex === 1) void chat.attachFromCamera();
          if (buttonIndex === 2) void chat.attachFromLibrary();
        },
      );
      return;
    }
    setAttachSheetOpen(true);
  };

  if (chat.error && chat.displayMessages.length === 0) {
    return (
      <View className="content-column flex-1 items-center justify-center bg-surface px-6">
        <Text accessibilityLiveRegion="polite" className="text-center text-base text-text-primary">
          {chat.error}
        </Text>
        <Button
          className="mt-4 self-stretch"
          label={t('Try again')}
          onPress={() => void chat.refresh()}
        />
      </View>
    );
  }

  if (chat.loading && chat.displayMessages.length === 0) {
    return <CoachChatSkeleton />;
  }

  const empty = chat.displayMessages.length === 0;
  const composerBusy = chat.sending || dictation.isRecording || dictation.isTranscribing;
  const canSend =
    !chat.isReadOnly &&
    !composerBusy &&
    (Boolean(chat.input.trim()) || chat.pendingAttachments.length > 0);
  // Stop must stay tappable while recording even if a send/stream flips `sending`.
  const canDictate =
    !chat.isReadOnly && !dictation.isTranscribing && (dictation.isRecording || !chat.sending);
  const composerEmpty =
    !chat.input.trim() && chat.pendingAttachments.length === 0 && !dictation.isRecording;

  const statusLine =
    dictation.statusLine ??
    (chat.streaming
      ? chat.isRealtimeConnected
        ? t('Streaming reply…')
        : chat.usingPollFallback
          ? t('Waiting for reply (polling)…')
          : t('Waiting for reply…')
      : null);

  const connectionLabel = chat.isRealtimeConnected
    ? t('Live connection')
    : chat.realtimeUnavailable
      ? t('Live connection unavailable — replies arrive by polling')
      : t('Polling connection');

  return (
    <View ref={containerRef} className="flex-1 bg-surface" style={{ paddingBottom: overlap }}>
      <View className="border-b border-border">
        <View className="content-column px-5 pb-3 pt-2">
          <View className="flex-row items-center justify-between gap-3">
            <Pressable
              className="min-w-0 flex-1 active:opacity-80"
              accessibilityRole="button"
              accessibilityLabel={t('Switch chats. Current: {roomName}', {
                roomName: chat.roomName || 'Coach Watts',
              })}
              accessibilityValue={{
                text: [connectionLabel, statusLine].filter(Boolean).join(', '),
              }}
              onPress={() => {
                void chat.refreshRooms();
                chat.setRoomListOpen(true);
              }}
            >
              <View className="flex-row items-center gap-2">
                <View
                  className={`h-2.5 w-2.5 rounded-full ${
                    chat.isRealtimeConnected ? 'bg-success' : 'bg-text-muted'
                  }`}
                  accessibilityLabel={connectionLabel}
                />
                <Text
                  className="min-w-0 flex-shrink text-2xl font-semibold text-text-primary"
                  numberOfLines={2}
                >
                  {chat.roomName || 'Coach Watts'}
                </Text>
                <ChatGlyph icon="caret-down" size={14} tint={theme.textMuted} />
              </View>
              {statusLine ? (
                <Text className="mt-1 text-sm text-text-muted">{statusLine}</Text>
              ) : null}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              hitSlop={4}
              className="rounded-xl border border-border-strong px-3 py-2 active:opacity-80"
              onPress={() => void chat.createRoom()}
            >
              <Text className="text-sm font-semibold text-text-primary">{t('New')}</Text>
            </Pressable>
          </View>
        </View>
      </View>

      <View className="border-b border-border bg-surface">
        <View className="content-column px-5 py-2">
          <Text className="text-xs leading-4 text-text-muted">
            {t(
              'Coach Watts provides general fitness guidance, not medical advice. Consult a healthcare provider for medical concerns.',
            )}
          </Text>
        </View>
      </View>

      {chat.notice ? (
        <Text
          accessibilityLiveRegion="polite"
          className="content-column px-5 pt-2 text-sm text-modify"
        >
          {chat.notice}
        </Text>
      ) : null}

      {chat.isReadOnly ? (
        <View className="content-column">
          <View className="mx-5 mt-3 rounded-xl border border-border-strong bg-card px-4 py-3">
            <Text className="text-sm text-text-muted">
              {t('This chat is read-only. Start a new chat to keep talking with Coach.')}
            </Text>
            <Pressable
              accessibilityRole="button"
              className="mt-2"
              hitSlop={8}
              onPress={() => void chat.createRoom()}
            >
              <Text className="text-sm font-semibold text-brand">{t('New chat')}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {empty ? (
        <ScrollView
          className="flex-1"
          contentContainerClassName="content-column px-5 pt-6"
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
        >
          <Text className="text-base text-text-muted">
            {t(
              'Ask Coach Watts about today’s recommendation or how you feel. Short questions work best — or attach a meal photo to log nutrition.',
            )}
          </Text>
          <View className="mt-5">
            {COACH_STARTER_PROMPTS.map((prompt) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: chat.isReadOnly }}
                key={prompt.id}
                className="mb-3 rounded-2xl border border-border-strong bg-card px-4 py-3 active:opacity-80"
                disabled={chat.isReadOnly}
                onPress={() => {
                  chat.applyStarter(prompt.text);
                  void chat.send(prompt.text);
                }}
              >
                <Text className="text-base font-semibold text-text-primary">{prompt.label}</Text>
                <Text className="mt-1 text-sm text-text-muted">{prompt.text}</Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      ) : (
        <FlatList
          ref={listRef}
          className="flex-1"
          contentContainerClassName="content-column px-4"
          data={listMessages}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <Bubble
              message={item}
              isFresh={
                followEnd.current && historyCaptured.current && !historyIds.current.has(item.id)
              }
              submittedApprovalIds={chat.submittedApprovalIds}
              onApprove={(payload) => {
                // submitToolApproval resolves its own failures into sendError;
                // the catch is the belt-and-braces guard against an unhandled
                // rejection escaping into the RN error overlay.
                chat.submitToolApproval(payload).catch(() => {});
              }}
            />
          )}
          // Top inset lives on the content, not the list, so the first bubble
          // clears the header instead of sitting flush against it.
          contentContainerStyle={{ paddingTop: 20, paddingBottom: 16 }}
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          keyboardShouldPersistTaps="handled"
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          onScrollBeginDrag={({ nativeEvent }) => {
            dragging.current = true;
            followEnd.current = false;
            if (nativeEvent.contentOffset.y < 80) void chat.loadOlder();
          }}
          onScroll={(event) => {
            if (dragging.current) trackScroll(event);
          }}
          onScrollEndDrag={(event) => {
            dragging.current = false;
            trackScroll(event);
          }}
          onMomentumScrollEnd={trackScroll}
          scrollEventThrottle={100}
          onContentSizeChange={() => {
            if (followEnd.current) listRef.current?.scrollToEnd({ animated: true });
          }}
          onLayout={() => {
            if (followEnd.current) listRef.current?.scrollToEnd({ animated: true });
          }}
        />
      )}

      {chat.sendQuota ? (
        <View className="content-column px-5 pb-2">
          <QuotaLimitCard compact info={chat.sendQuota} surface="coach_chat" />
        </View>
      ) : null}

      {chat.sendError ? (
        <Text
          accessibilityLiveRegion="polite"
          className="content-column px-5 pb-2 text-sm text-danger"
        >
          {chat.sendError}
        </Text>
      ) : null}

      {dictation.error ? (
        <Text
          accessibilityLiveRegion="polite"
          className="content-column px-5 pb-2 text-sm text-danger"
        >
          {dictation.error}
        </Text>
      ) : null}

      {chat.unsentMessages.map((message) => (
        <View key={message.id} className="content-column flex-row items-center gap-3 px-5 pb-2">
          <Text className="min-w-0 flex-1 text-sm text-text-muted" numberOfLines={2}>
            {[message.text, message.attachments.length > 0 && t('Attached photo')]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          <Pressable
            hitSlop={4}
            accessibilityRole="button"
            className="rounded-lg border border-border-strong px-3 py-2 active:opacity-80"
            disabled={composerBusy || chat.isReadOnly}
            onPress={() => void chat.retryUnsent(message)}
          >
            <Text className="text-sm font-semibold text-text-primary">{t('Retry')}</Text>
          </Pressable>
          <Pressable
            hitSlop={4}
            accessibilityRole="button"
            className="rounded-lg border border-border-strong px-3 py-2 active:opacity-80"
            onPress={() => chat.removeUnsent(message.id)}
          >
            <Text className="text-sm font-semibold text-text-primary">{t('Remove')}</Text>
          </Pressable>
        </View>
      ))}

      {failedDiscussion ? (
        <View className="content-column flex-row gap-3 px-5 pb-2">
          <Pressable
            hitSlop={4}
            accessibilityRole="button"
            className="rounded-lg border border-border-strong px-3 py-2 active:opacity-80"
            onPress={() =>
              void chat.startDiscussion(failedDiscussion.prompt, failedDiscussion.session)
            }
          >
            <Text className="text-sm font-semibold text-text-primary">{t('Retry')}</Text>
          </Pressable>
        </View>
      ) : chat.recoverableTurnId ? (
        <View className="content-column flex-row gap-3 px-5 pb-2">
          {chat.recoverableStatus === 'INTERRUPTED' ? (
            <Pressable
              hitSlop={4}
              accessibilityRole="button"
              className="rounded-lg border border-border-strong px-3 py-2 active:opacity-80"
              onPress={() => void chat.resumeTurn()}
            >
              <Text className="text-sm font-semibold text-text-primary">{t('Resume')}</Text>
            </Pressable>
          ) : null}
          <Pressable
            hitSlop={4}
            accessibilityRole="button"
            className="rounded-lg border border-border-strong px-3 py-2 active:opacity-80"
            onPress={() => void chat.retryTurn()}
          >
            <Text className="text-sm font-semibold text-text-primary">{t('Retry')}</Text>
          </Pressable>
        </View>
      ) : null}

      {chat.pendingAttachments.length > 0 ? (
        <View className="content-column flex-row flex-wrap gap-2 px-4 pb-2">
          {chat.pendingAttachments.map((attachment) => (
            <View key={attachment.id} className="relative">
              <Image
                accessible
                accessibilityLabel={t('Attached photo')}
                source={{ uri: attachment.localUri }}
                className="h-16 w-16 rounded-xl border border-border-strong"
              />
              {attachment.uploading ? (
                <View className="absolute inset-0 items-center justify-center rounded-xl bg-black/50">
                  <Spinner />
                </View>
              ) : null}
              <Pressable
                disabled={chat.sending}
                className="absolute -right-1 -top-1 h-5 w-5 items-center justify-center rounded-full bg-border-strong"
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel={t('Remove attachment')}
                onPress={() => chat.removeAttachment(attachment.id)}
              >
                <Text className="text-xs text-text-primary">×</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      <View className="border-t border-border">
        <View className="content-column flex-row items-center gap-2 px-4 py-3">
          <Pressable
            className={`h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border-strong ${
              chat.isReadOnly || composerBusy ? 'opacity-40' : 'active:opacity-80'
            }`}
            disabled={chat.isReadOnly || composerBusy}
            accessibilityRole="button"
            accessibilityLabel={t('Attach photo')}
            onPress={openAttachMenu}
          >
            <ChatGlyph icon="plus" size={20} />
          </Pressable>
          <TextInput
            accessibilityLabel={chat.isReadOnly ? t('Read-only chat') : t('Message Coach Watts')}
            testID="coach-composer"
            className="max-h-28 min-h-11 flex-1 rounded-2xl border border-border-control bg-card px-4 py-2.5 text-base leading-5 text-text-primary"
            placeholder={chat.isReadOnly ? t('Read-only chat') : t('Message Coach Watts')}
            placeholderTextColor={theme.textMuted}
            value={chat.input}
            onChangeText={(value) => {
              dictation.clearError();
              chat.setInput(value);
            }}
            multiline
            editable={!composerBusy && !chat.isReadOnly}
            // Android adds extra font padding that makes the field taller than the
            // circular action buttons unless we opt out and center the text.
            style={
              Platform.OS === 'android'
                ? { textAlignVertical: 'center', includeFontPadding: false }
                : undefined
            }
          />
          <Pressable
            className={`h-11 w-11 shrink-0 items-center justify-center rounded-full ${
              dictation.isRecording
                ? 'bg-danger'
                : composerEmpty
                  ? 'bg-brand-action'
                  : 'border border-border-strong bg-card'
            } ${canDictate ? 'active:opacity-80' : 'opacity-40'}`}
            disabled={!canDictate}
            accessibilityRole="button"
            accessibilityLabel={dictation.isRecording ? t('Stop dictation') : t('Dictate message')}
            accessibilityState={{ disabled: !canDictate, busy: dictation.isTranscribing }}
            onPress={() => void dictation.toggleRecording()}
          >
            {dictation.isTranscribing ? (
              // Not `<Spinner />`: this button changes its own fill, so the spinner
              // is on a fill in one state and a surface in the other — the
              // `Button.tsx` situation, which no surface-foreground tone can express.
              // Empty composer = brand fill, so ink. Otherwise the spinner sits on
              // `bg-card` and needs the per-theme brand foreground.
              // Allowlisted in `spinnerUsage.test.ts`.
              <ActivityIndicator
                accessibilityLabel={t('Loading')}
                color={composerEmpty ? theme.onBrand : theme.brandOnSurface}
              />
            ) : (
              <ChatGlyph
                icon={dictation.isRecording ? 'stop' : 'microphone'}
                size={18}
                tint={
                  dictation.isRecording
                    ? // White reads well on `bg-danger` in both themes.
                      theme.onBrand
                    : composerEmpty
                      ? theme.onBrand
                      : theme.textPrimary
                }
              />
            )}
          </Pressable>
          <AnimatedPressable
            testID="coach-send"
            className={`h-11 w-11 shrink-0 items-center justify-center rounded-full ${
              canSend ? 'bg-brand-action' : 'bg-border-strong'
            }`}
            disabled={!canSend}
            accessibilityRole="button"
            accessibilityLabel={t('Send message')}
            accessibilityState={{ disabled: !canSend, busy: chat.sending }}
            onPress={() => {
              hapticLight();
              void chat.send();
            }}
          >
            {chat.sending ? (
              // `canSend` requires `!composerBusy`, and `chat.sending` sets that —
              // so while this spinner is up the button is `bg-border-strong`, never
              // `bg-brand`. It is on a surface, not a fill.
              <Spinner />
            ) : (
              <ChatGlyph
                icon="arrow-up"
                size={18}
                tint={canSend ? theme.onBrand : theme.textMuted}
              />
            )}
          </AnimatedPressable>
        </View>
      </View>

      <AttachSheet
        visible={attachSheetOpen}
        onClose={() => setAttachSheetOpen(false)}
        onCamera={() => void chat.attachFromCamera()}
        onLibrary={() => void chat.attachFromLibrary()}
      />

      <RoomListSheet
        visible={chat.roomListOpen}
        rooms={chat.rooms}
        activeRoomId={chat.roomId}
        loading={chat.roomsLoading}
        onClose={() => chat.setRoomListOpen(false)}
        onSelect={(roomId) => void chat.selectRoom(roomId)}
        onCreate={() => void chat.createRoom()}
        onRefresh={() => void chat.refreshRooms()}
      />
    </View>
  );
}
