import { memo, useMemo } from '../../lib/teact/teact';
import { getActions, withGlobal } from '../../global';

import type { ApiMessage } from '../../api/types';

import { isMessageLocal } from '../../global/helpers';
import { isUserId } from '../../util/entities/ids';
import { selectChatMessages, selectTabState } from '../../global/selectors';
import buildClassName from '../../util/buildClassName';
import { formatCalendarDate, secondsToDate } from '../../util/localization/dateFormat';

import useCurrentOrPrev from '../../hooks/useCurrentOrPrev';
import useLang from '../../hooks/useLang';
import useLastCallback from '../../hooks/useLastCallback';

import Button from '../ui/Button';
import ListItem from '../ui/ListItem';
import Modal from '../ui/Modal';
import PrivateChatInfo from './PrivateChatInfo';

import styles from './SeenByModal.module.scss';

export type OwnProps = {
  isOpen: boolean;
};

export type StateProps = {
  message?: ApiMessage;
  messages?: Record<number, ApiMessage>;
  selfId?: string;
};

const CLOSE_ANIMATION_DURATION = 100;

function SeenByModal({
  isOpen,
  message, messages, selfId,
}: OwnProps & StateProps) {
  const {
    openChat,
    closeSeenByModal,
  } = getActions();

  const lang = useLang();

  const current = useCurrentOrPrev(message, true);
  const rows = useMemo(() => {
    const activity = new Map<string, Set<string>>();
    function mark(id: string | undefined, label: string) {
      if (!id || !isUserId(id) || id === selfId || id === current?.senderId) return;
      if (!activity.has(id)) activity.set(id, new Set());
      activity.get(id)!.add(label);
    }

    if (current) {
      Object.entries(current.seenByDates || {}).sort((a, b) => b[1] - a[1]).forEach(([id, date]) => {
        mark(id, date ? 'Seen ? ' + formatCalendarDate(lang, secondsToDate(date), {
          variant: 'date', isShort: true, withTime: true,
        }) : 'Seen');
      });
      if (current.reactions?.canSeeList) {
        const reactions = current.reactors?.reactions || current.reactions.recentReactions || [];
        reactions.forEach(({ peerId }) => mark(peerId, 'Reacted'));
      }
      Object.values(messages || {}).forEach((reply) => {
        const info = reply.replyInfo;
        if (info?.type === 'message' && info.replyToMsgId === current.id && reply.chatId === current.chatId
          && (!info.replyToPeerId || info.replyToPeerId === current.chatId)
          && !isMessageLocal(reply) && !reply.isEphemeral) {
          mark(reply.senderId, 'Replied');
        }
      });
    }
    return Array.from(activity.entries());
  }, [current, messages, selfId, lang]);

  const handleClick = useLastCallback((userId: string) => {
    closeSeenByModal();

    setTimeout(() => {
      openChat({ id: userId });
    }, CLOSE_ANIMATION_DURATION);
  });

  const handleCloseSeenByModal = useLastCallback(() => {
    closeSeenByModal();
  });

  return (
    <Modal
      isOpen={isOpen}
      onClose={closeSeenByModal}
      className={buildClassName(styles.modal, 'narrow')}
      title="Extended Seen By"
    >
      <div dir={lang.isRtl ? 'rtl' : undefined}>
        <div className={styles.note}>
          {!current?.seenByDates && <div>Read receipts unavailable for this message.</div>}
          Only available reactions and direct replies loaded in this chat are included.
          {Boolean(current?.reactors?.nextOffset) && <div>Reaction list is partial.</div>}
        </div>
        {!rows.length && <div className={styles.note}>No activity to show yet.</div>}
        {rows.map(([userId, labels]) => (
          <ListItem
            key={userId}
            className="chat-item-clickable scroll-item small-icon"

            onClick={() => handleClick(userId)}
          >
            <PrivateChatInfo
              userId={userId}
              noStatusOrTyping
              status={Array.from(labels).join(' ? ')}
            />
          </ListItem>
        ))}
      </div>
      <div className="dialog-buttons mt-2">
        <Button
          className="confirm-dialog-button"
          isText
          onClick={handleCloseSeenByModal}
        >
          {lang('Close')}
        </Button>
      </div>
    </Modal>
  );
}

export default memo(withGlobal<OwnProps>(
  (global): Complete<StateProps> => {
    const { chatId, messageId } = selectTabState(global).seenByModal || {};
    const messages = chatId ? selectChatMessages(global, chatId) : undefined;
    return {
      message: messageId ? messages?.[messageId] : undefined,
      messages,
      selfId: global.currentUserId,
    };
  },
)(SeenByModal));
