/* Hallmark · genre: modern-minimal · design-system: docs/DESIGN.md · designed-as-app */
import { FlatList, Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Skeleton } from '@/src/components/Skeleton';
import { PAGE_SHEET_EDGES } from '@/src/lib/pageSheetEdges';

import type { ChatRoomSummary } from './types';
import { dateLocale, t } from '@/src/i18n';

function previewForRoom(room: ChatRoomSummary): string {
  const content = room.lastMessage?.content?.trim();
  if (content) return content;
  // A lastMessage with empty content means the conversation exists but the server
  // stored the text in `parts` (content column empty) — don't claim it's empty.
  if (room.lastMessage) return t('Conversation');
  return t('No messages yet');
}

function timeForRoom(room: ChatRoomSummary): string {
  if (room.lastMessage?.timestamp) return room.lastMessage.timestamp;
  if (typeof room.index === 'number' && room.index > 0) {
    try {
      return new Date(room.index).toLocaleString(dateLocale(), {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  }
  return '';
}

export function RoomListSheet({
  visible,
  rooms,
  activeRoomId,
  loading,
  onClose,
  onSelect,
  onCreate,
  onRefresh,
}: {
  visible: boolean;
  rooms: ChatRoomSummary[];
  activeRoomId: string | null;
  loading: boolean;
  onClose: () => void;
  onSelect: (roomId: string) => void;
  onCreate: () => void;
  onRefresh: () => void;
}) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView className="flex-1 bg-surface" edges={PAGE_SHEET_EDGES}>
        <View className="flex-row items-center justify-between border-b border-border px-5 py-4">
          <Text accessibilityRole="header" className="text-xl font-semibold text-text-primary">
            {t('Chats')}
          </Text>
          <View className="flex-row items-center gap-3">
            <Pressable
              hitSlop={12}
              accessibilityRole="button"
              onPress={onRefresh}
              className="active:opacity-70"
            >
              <Text className="text-sm font-semibold text-text-muted">{t('Refresh')}</Text>
            </Pressable>
            <Pressable
              hitSlop={12}
              accessibilityRole="button"
              onPress={onClose}
              className="active:opacity-70"
            >
              <Text className="text-sm font-semibold text-brand">{t('Done')}</Text>
            </Pressable>
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          className="mx-5 mb-3 mt-4 items-center rounded-xl bg-brand-action py-3.5 active:opacity-80"
          onPress={onCreate}
        >
          <Text className="text-base font-semibold text-on-brand">{t('New chat')}</Text>
        </Pressable>

        {loading && rooms.length === 0 ? (
          <View className="content-column flex-1 px-5 pt-1">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="mb-3 h-16 rounded-2xl" />
            ))}
          </View>
        ) : (
          <FlatList
            className="flex-1"
            contentContainerClassName="content-column"
            contentContainerStyle={{ paddingBottom: 32 }}
            data={rooms}
            keyExtractor={(item) => item.roomId}
            ListEmptyComponent={
              <Text className="mt-8 text-center text-sm text-text-muted">{t('No chats yet.')}</Text>
            }
            renderItem={({ item }) => {
              const active = item.roomId === activeRoomId;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: item.roomId === activeRoomId }}
                  className={`mx-5 mb-3 rounded-2xl border px-4 py-3 active:opacity-80 ${
                    active ? 'border-brand bg-brand/10' : 'border-border-strong bg-card'
                  }`}
                  onPress={() => onSelect(item.roomId)}
                >
                  <View className="flex-row items-center justify-between gap-3">
                    <Text
                      className="min-w-0 flex-1 text-base font-semibold text-text-primary"
                      numberOfLines={1}
                    >
                      {item.roomName || t('Chat')}
                    </Text>
                    <Text className="shrink-0 text-xs text-text-muted">{timeForRoom(item)}</Text>
                  </View>
                  <Text className="mt-1 text-sm text-text-muted" numberOfLines={2}>
                    {previewForRoom(item)}
                    {item.isReadOnly ? ` · ${t('Read-only')}` : ''}
                  </Text>
                </Pressable>
              );
            }}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}
