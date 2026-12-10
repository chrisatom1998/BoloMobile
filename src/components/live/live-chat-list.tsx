import { useEffect, useMemo } from 'react';
import { FlatList, View } from 'react-native';

import { AshaTypingRow, ChatMessageRow } from '@/components/chat-message-row';
import { AskAshaSection } from '@/components/live/ask-asha-section';
import { FeaturedPhrase } from '@/components/live/featured-phrase';
import { sharesSpeaker, tailFollowThreshold, welcome } from '@/components/live/live-helpers';
import type { LiveScreenViewProps } from '@/components/live/live-screen-types';
import { useCorrectionExpansion } from '@/hooks/use-correction-expansion';
import { layout, spacing } from '@/theme';

export function LiveChatList(props: LiveScreenViewProps) {
  const {
    aiConsent,
    animatedFollowRef,
    busy,
    clearingChat,
    discardReport,
    followTail,
    forgetSelectedChatText,
    hasSelectedChatText,
    learnerProfile,
    listRef,
    nearBottomRef,
    openPhrasePicker,
    pendingReports,
    pendingUserMessage,
    playPhrase,
    playReply,
    playingPhrase,
    queuedReports,
    reducedMotion,
    releaseAnimatedFollow,
    rememberSelectedChatText,
    replyPlaybackLocked,
    report,
    reported,
    retryReport,
    setScrolledCompact,
    setWordDefinitionPhrase,
    setWordSheetVisible,
    styles,
    visibleMessages,
  } = props;

  const corrections = useCorrectionExpansion();
  const firstMessageId = visibleMessages.length > 1 ? visibleMessages[1]!.id : null;
  const collapseCorrections = corrections.collapseAll;
  useEffect(() => {
    collapseCorrections();
  }, [clearingChat, collapseCorrections, firstMessageId]);
  // Repeat and Slower sit on Asha's most recent line only.
  const latestAshaId = useMemo(() => {
    for (let index = visibleMessages.length - 1; index >= 0; index -= 1) {
      const message = visibleMessages[index]!;
      if (message.role === 'asha') return message.id === welcome.id ? null : message.id;
    }
    return null;
  }, [visibleMessages]);

  return (
    <FlatList
      ref={listRef}
      {...corrections.touchHandlers}
      contentInsetAdjustmentBehavior="never"
      contentContainerStyle={styles.listContent}
      onScroll={(event) => {
        const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
        const distanceFromEnd = contentSize.height - (contentOffset.y + layoutMeasurement.height);
        const canScroll = contentSize.height > layoutMeasurement.height + layout.headerCollapseOffset;
        const nextCompact = canScroll && contentOffset.y > layout.headerCollapseOffset;
        setScrolledCompact((current) => {
          if (!canScroll || contentOffset.y < spacing.sm) return false;
          if (nextCompact) return true;
          return current;
        });
        const nearBottom = distanceFromEnd <= tailFollowThreshold;
        if (animatedFollowRef.current && !nearBottom) return;
        releaseAnimatedFollow();
        nearBottomRef.current = nearBottom;
      }}
      onMomentumScrollEnd={releaseAnimatedFollow}
      onScrollBeginDrag={releaseAnimatedFollow}
      onScrollEndDrag={releaseAnimatedFollow}
      scrollEventThrottle={16}
      data={aiConsent ? visibleMessages : []}
      keyExtractor={(message) => message.id}
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      style={styles.list}
      testID="live-chat-list"
      ListHeaderComponent={(
        <View>
          <AskAshaSection {...props} />
        </View>
      )}
      onContentSizeChange={() => {
        followTail(false);
      }}
      initialNumToRender={8}
      windowSize={7}
      extraData={corrections.expanded}
      renderItem={({ item, index }) => {
        const previous = visibleMessages[index - 1];
        const next = visibleMessages[index + 1];
        // Asha's corrections belong to the learner line right before her reply.
        // On a voice line they are stored on the line itself.
        const voiceCorrections = item.role === 'you' && item.corrections?.length ? item.corrections : undefined;
        const inlineCorrections = voiceCorrections ?? (item.role === 'you' && next?.role === 'asha' ? next.structured?.corrections : undefined);
        return (
        <ChatMessageRow
          aiConsent={aiConsent}
          continuesNext={sharesSpeaker(item, next)}
          continuesPrevious={sharesSpeaker(previous, item)}
          correctedLearnerText={item.role === 'asha' && item.structured?.corrections?.length && previous?.role === 'you' && !previous.corrections?.length ? previous.text : undefined}
          expandedCorrections={inlineCorrections?.length ? corrections.expanded : undefined}
          inlineCorrections={inlineCorrections}
          onToggleCorrection={corrections.toggle}
          replayControls={item.id === latestAshaId}
          showUnmatchedCorrections={Boolean(voiceCorrections)}
          isPending={item.id === pendingUserMessage?.id}
          hasSelectedText={hasSelectedChatText}
          isWelcome={item.id === welcome.id}
          message={item}
          onOpenPhrasePicker={openPhrasePicker}
          onOpenWordDefinition={(phrase) => { setWordDefinitionPhrase(phrase); setWordSheetVisible(true); }}
          onPlayPhrase={playPhrase}
          onDiscardReport={discardReport}
          onPlayReply={playReply}
          onReport={report}
          onRetryReport={retryReport}
          onSelectedText={rememberSelectedChatText}
          onSelectionCollapsed={forgetSelectedChatText}
          playbackLocked={replyPlaybackLocked}
          playingPhrase={playingPhrase}
          reducedMotion={reducedMotion}
          queuedReport={queuedReports.get(item.id)}
          reported={reported.has(item.id)}
          reporting={pendingReports.has(item.id)}
          scriptPreference={learnerProfile.scriptPreference}
          styles={styles}
        />
        );
      }}
      ListFooterComponent={aiConsent ? (
        <>
          {busy && pendingUserMessage ? <AshaTypingRow reducedMotion={reducedMotion} styles={styles} /> : null}
          <FeaturedPhrase {...props} />
        </>
      ) : null}
    />
  );
}
