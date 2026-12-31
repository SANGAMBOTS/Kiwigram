import {
  useCallback, useEffect, useMemo, useState,
} from '../../lib/teact/teact';
import { getActions, getGlobal } from '../../global';

import { selectCanPostOwnStories } from '../../global/selectors';
import buildClassName from '../../util/buildClassName';
import { openStoryMediaPicker } from '../../util/storyPosting';

import useSelector from '../../hooks/data/useSelector';
import useLang from '../../hooks/useLang';
import useLastCallback from '../../hooks/useLastCallback';

import Icon from '../common/icons/Icon';
import Button from '../ui/Button';
import Menu from '../ui/Menu';
import MenuItem from '../ui/MenuItem';

import './NewChatButton.scss';

type OwnProps = {
  onUploadReel?: NoneToVoidFunction;
  isShown: boolean;
  onNewPrivateChat: () => void;
  onNewChannel: () => void;
  onNewGroup: () => void;
  isAccountFrozen?: boolean;
};

const NewChatButton = ({
  onUploadReel,
  isShown,
  onNewPrivateChat,
  onNewChannel,
  onNewGroup,
  isAccountFrozen,
}: OwnProps) => {
  const { openFrozenAccountModal, checkCanPostStory, openStoryDrafts } = getActions();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const canPostStories = useSelector(selectCanPostOwnStories);

  const shouldRender = isShown || isMenuOpen;
  const [showUploadHint, setShowUploadHint] = useState(true);
  useEffect(() => {
    if (!isShown || !showUploadHint) return undefined;
    const timer = window.setTimeout(() => setShowUploadHint(false), 2500);
    return () => window.clearTimeout(timer);
  }, [isShown, showUploadHint]);

  useEffect(() => {
    if (!shouldRender) {
      setIsMenuOpen(false);
    }
  }, [shouldRender]);

  const lang = useLang();

  const fabClassName = buildClassName(
    'NewChatButton',
    shouldRender && 'revealed',
    isMenuOpen && 'menu-is-open',
  );

  const toggleIsMenuOpen = useCallback(() => {
    if (isAccountFrozen) {
      openFrozenAccountModal();
      return;
    }
    if (!isMenuOpen && canPostStories) checkCanPostStory({ peerId: getGlobal().currentUserId! });
    setIsMenuOpen(!isMenuOpen);
  }, [isMenuOpen, isAccountFrozen, canPostStories]);

  const handleClose = useCallback(() => {
    setIsMenuOpen(false);
  }, []);

  const handleNewStory = useLastCallback(() => {
    openStoryMediaPicker(getGlobal().currentUserId!);
  });

  const handleStoryDrafts = useLastCallback(() => {
    openStoryDrafts();
  });

  const menuItems = useMemo(() => (
    <>
      <MenuItem icon="channel" onClick={onNewChannel}>{lang('NewChannel')}</MenuItem>
      <MenuItem icon="group" onClick={onNewGroup}>{lang('NewGroup')}</MenuItem>
      <MenuItem icon="user" onClick={onNewPrivateChat}>{lang('NewMessageTitle')}</MenuItem>
      {canPostStories && (
        <>
          <MenuItem icon="story-drafts" onClick={handleStoryDrafts}>{lang('StoryDraftsMenu')}</MenuItem>
          <MenuItem icon="add-story" onClick={handleNewStory}>{lang('StoryNewTitle')}</MenuItem>
        </>
      )}
    </>
  ), [lang, canPostStories, onNewChannel, onNewGroup, onNewPrivateChat]);

  return (
    <div className={fabClassName} dir={lang.isRtl ? 'rtl' : undefined}>
      {isShown && onUploadReel && !isMenuOpen && showUploadHint && (
        <span className="ReelUploadHint" aria-hidden="true">Upload reel</span>
      )}
      {shouldRender && onUploadReel && !isMenuOpen && (
        <Button
          round
          color="primary"
          className="ReelUploadButton"
          ariaLabel="Upload reel"
          onClick={() => {
            setShowUploadHint(false);
            if (isAccountFrozen) openFrozenAccountModal();
            else onUploadReel();
          }}
        >
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M12 16V3m-5 5 5-5 5 5M4 14v4a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-4"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </Button>
      )}
      <Button
        round
        color="primary"
        className={isMenuOpen ? 'active' : ''}
        onClick={toggleIsMenuOpen}
        ariaLabel={lang(isMenuOpen ? 'Close' : 'NewMessageTitle')}
        tabIndex={-1}
      >
        <Icon name="new-chat-filled" />
        <Icon name="close" />
      </Button>
      <Menu
        isOpen={isMenuOpen}
        positionX={lang.isRtl ? 'left' : 'right'}
        positionY="bottom"
        autoClose
        onClose={handleClose}
      >
        {menuItems}
      </Menu>
    </div>
  );
};

export default NewChatButton;
