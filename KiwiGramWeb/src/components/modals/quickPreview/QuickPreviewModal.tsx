import { memo, useEffect, useLayoutEffect } from '@teact';
import { getActions, withGlobal } from '../../../global';

import type { TabState } from '../../../global/types';
import { MAIN_THREAD_ID } from '../../../api/types';

import { selectChatWallpaperSettings } from '../../../global/selectors';
import captureEscKeyListener from '../../../util/captureEscKeyListener';

import useCurrentOrPrev from '../../../hooks/useCurrentOrPrev';
import useHistoryBack from '../../../hooks/useHistoryBack';
import useLang from '../../../hooks/useLang';
import useLastCallback from '../../../hooks/useLastCallback';

import Wallpaper from '../../common/Wallpaper';
import MessageList from '../../middle/MessageList';
import Button from '../../ui/Button';
import Modal from '../../ui/Modal';
import Portal from '../../ui/Portal';
import QuickPreviewModalHeader from './QuickPreviewModalHeader';

import styles from './QuickPreviewModal.module.scss';

export type OwnProps = {
  modal: TabState['quickPreview'];
};

type StateProps = {
  previewBeforeOpening?: boolean;
  // Only used to tell `MessageList` whether the default background is active
  customBackground?: string;
  backgroundColor?: string;
};

const QuickPreviewModal = ({
  modal,
  previewBeforeOpening,
  customBackground,
  backgroundColor,
}: OwnProps & StateProps) => {
  const {
    closeQuickPreview, openChat, openThread, openNewsFeedPost,
  } = getActions();

  const lang = useLang();
  const chatId = modal?.chatId;
  const threadId = modal?.threadId;
  const isOpen = Boolean(chatId);

  const handleClose = useLastCallback(() => {
    closeQuickPreview();
  });

  const handleContentClick = useLastCallback(() => {
    if (chatId) {
      if (modal?.newsFeedPost) {
        openNewsFeedPost({ chatId, ...modal.newsFeedPost });
      } else if (threadId) {
        openThread({ chatId, threadId, shouldReplaceHistory: true });
      } else {
        openChat({ id: chatId, shouldReplaceHistory: true });
      }
      closeQuickPreview();
    }
  });

  useEffect(() => isOpen ? captureEscKeyListener(handleClose) : undefined, [isOpen, handleClose]);

  useLayoutEffect(() => {
    if (!previewBeforeOpening || !isOpen) return undefined;

    const column = document.getElementById('MiddleColumn');
    if (!column || column.inert) return undefined;

    column.inert = true;
    return () => {
      column.inert = false;
    };
  }, [previewBeforeOpening, isOpen]);

  useHistoryBack({
    isActive: isOpen,
    onBack: handleClose,
  });

  const { chatId: renderingChatId, threadId: renderingThreadId } = useCurrentOrPrev(modal, true) || {};

  if (!renderingChatId) {
    return undefined;
  }

  const messages = (
    <Wallpaper
      className={previewBeforeOpening ? styles.previewColumn : styles.column}
      chatId={renderingChatId}
      isStatic
      onClick={previewBeforeOpening ? undefined : handleContentClick}
    >
      <div className={styles.messagesLayout}>
        <MessageList
          key={renderingChatId}
          chatId={renderingChatId}
          threadId={renderingThreadId || MAIN_THREAD_ID}
          type="thread"
          canPost={false}
          hasFooter={false}
          isReady
          withDefaultBg={Boolean(!customBackground && !backgroundColor)}
          isQuickPreview
        />
      </div>
    </Wallpaper>
  );

  if (previewBeforeOpening) {
    if (!isOpen) return undefined;

    return (
      <Portal containerSelector="#Main" className={styles.page}>
        <div className={styles.content}>
          <QuickPreviewModalHeader
            chatId={renderingChatId}
            threadId={renderingThreadId}
            onClose={handleClose}
            fullPage
          />
          {messages}
          <div className={styles.previewActions}>
            <span>Ghost Preview ? Opening chat may mark messages as read.</span>
            <Button fluid onClick={handleContentClick}>{lang('SavedOpenChat')}</Button>
          </div>
        </div>
      </Portal>
    );
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      header={<QuickPreviewModalHeader chatId={renderingChatId} threadId={renderingThreadId} onClose={handleClose} />}
      className={styles.root}
      contentClassName={styles.content}
    >
      {messages}
    </Modal>
  );
};

export default memo(withGlobal<OwnProps>((global): Complete<StateProps> => {
  const { background: customBackground, backgroundColor } = selectChatWallpaperSettings(global) || {};

  return {
    previewBeforeOpening: global.settings.byKey.previewBeforeOpening,
    customBackground,
    backgroundColor,
  };
})(QuickPreviewModal));
