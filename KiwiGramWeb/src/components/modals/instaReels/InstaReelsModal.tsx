import {
  memo, useEffect, useMemo, useRef, useState,
} from '@teact';
import { getActions, withGlobal } from '../../../global';

import type { ApiChat, ApiMessage, ApiVideo } from '../../../api/types';
import { MAIN_THREAD_ID } from '../../../api/types';

import { getChatTitle } from '../../../global/helpers';
import { getMediaFormat, getMessageMediaHash } from '../../../global/helpers/messageMedia';
import * as mediaLoader from '../../../util/mediaLoader';
import useLang from '../../../hooks/useLang';
import useLastCallback from '../../../hooks/useLastCallback';

import Modal from '../../ui/Modal';

import './InstaReelsModal.scss';

type ChannelReel = {
  key: string;
  chatId: string;
  messageId: number;
  channelTitle: string;
  channelUsername?: string;
  caption?: string;
  video: ApiVideo;
  mediaHash?: string;
  reactionCount: number;
};

type OwnProps = {
  isOpen: boolean;
  initialReelUrl?: string;
  onClose: () => void;
};

type StateProps = {
  chatsById: Record<string, ApiChat>;
  activeChatIds: string[];
  messagesByChatId: Record<string, { byId: Record<number, ApiMessage> }>;
};

const OFFICIAL_INSTAGRAM_REELS_URL = 'https://www.instagram.com/reels/';

const ReelVideoSlide = ({
  reel,
  isActive,
  isPreload,
  isMuted,
  onToggleMute,
  onDoubleTap,
  onShare,
}: {
  reel: ChannelReel;
  isActive: boolean;
  isPreload: boolean;
  isMuted: boolean;
  onToggleMute: () => void;
  onDoubleTap: () => void;
  onShare: () => void;
}) => {
  const [srcUrl, setSrcUrl] = useState<string | undefined>(undefined);
  const [liked, setLiked] = useState(false);
  const [showBurst, setShowBurst] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastTapRef = useRef<number>(0);

  useEffect(() => {
    if ((!isActive && !isPreload) || !reel.mediaHash || srcUrl) return;
    let cancelled = false;
    const format = getMediaFormat(reel.video, 'inline');
    void mediaLoader.fetch(reel.mediaHash, format).then((blobUrl) => {
      if (!cancelled && blobUrl) {
        setSrcUrl(blobUrl);
      }
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isActive, isPreload, reel.mediaHash, reel.video, srcUrl]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (isActive) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [isActive, srcUrl]);

  const handleVideoTap = useLastCallback(() => {
    const now = Date.now();
    if (now - lastTapRef.current < 280) {
      setLiked(true);
      setShowBurst(true);
      window.setTimeout(() => setShowBurst(false), 680);
      onDoubleTap();
    } else {
      onToggleMute();
    }
    lastTapRef.current = now;
  });

  return (
    <div className="ig-reel-slide">
      {srcUrl ? (
        <video
          ref={videoRef}
          src={srcUrl}
          className="ig-reel-video"
          loop
          playsInline
          preload={isActive || isPreload ? 'auto' : 'metadata'}
          muted={isMuted}
          onClick={handleVideoTap}
        />
      ) : (
        <div style={{ color: '#f5c451', fontSize: '13px' }}>Loading KiwiGram Reel...</div>
      )}
      {showBurst && <div className="ig-heart-burst">♥</div>}
      <div className="ig-reel-overlay">
        <div className="ig-author">{reel.channelTitle}</div>
        {reel.caption && <div className="ig-caption">{reel.caption}</div>}
      </div>
      <div className="ig-reel-actions">
        <button
          type="button"
          className={`ig-action-btn ${liked ? 'liked' : ''}`}
          onClick={() => {
            setLiked((v) => !v);
            onDoubleTap();
          }}
        >
          <span>♥</span>
          <span>{reel.reactionCount + (liked ? 1 : 0)}</span>
        </button>
        <button type="button" className="ig-action-btn" onClick={onShare}>
          <span>➤</span>
          <span>Share</span>
        </button>
        <button type="button" className="ig-action-btn" onClick={onToggleMute}>
          <span>{isMuted ? '🔇' : '🔊'}</span>
        </button>
      </div>
    </div>
  );
};

const InstaReelsModal = ({
  isOpen,
  initialReelUrl,
  onClose,
  chatsById,
  activeChatIds,
  messagesByChatId,
}: OwnProps & StateProps) => {
  const { sendMessage, toggleReaction, showNotification } = getActions();
  const lang = useLang();

  const [mode, setMode] = useState<'kiwigram' | 'instagram'>(initialReelUrl ? 'instagram' : 'kiwigram');
  const [activeIndex, setActiveIndex] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [shareUrlToSend, setShareUrlToSend] = useState<string | undefined>(undefined);
  const [customIgLink, setCustomIgLink] = useState(initialReelUrl || '');
  const [shareQuery, setShareQuery] = useState('');

  useEffect(() => {
    if (initialReelUrl) {
      setMode('instagram');
      setCustomIgLink(initialReelUrl);
    }
  }, [initialReelUrl]);

  const channelReels = useMemo<ChannelReel[]>(() => {
    const items: ChannelReel[] = [];
    activeChatIds.forEach((chatId) => {
      const chat = chatsById[chatId];
      if (!chat) return;
      const chatMsgs = messagesByChatId[chatId]?.byId;
      if (!chatMsgs) return;
      Object.values(chatMsgs).forEach((msg) => {
        const video = msg.content?.video;
        if (!video || video.isRound) return;
        const mediaHash = getMessageMediaHash(msg, 'inline');
        if (!mediaHash) return;
        const reactionCount = (msg.reactions?.results || []).reduce((acc, r) => acc + r.count, 0);
        items.push({
          key: `${chatId}_${msg.id}`,
          chatId,
          messageId: msg.id,
          channelTitle: getChatTitle(lang, chat),
          channelUsername: chat.usernames?.[0]?.username,
          caption: msg.content?.text?.text,
          video,
          mediaHash,
          reactionCount,
        });
      });
    });
    return items.slice(0, 40);
  }, [activeChatIds, chatsById, messagesByChatId, lang]);

  const shareChats = useMemo(() => {
    const q = shareQuery.trim().toLowerCase();
    return activeChatIds
      .map((id) => chatsById[id])
      .filter((chat): chat is ApiChat => Boolean(chat))
      .filter((chat) => !q || getChatTitle(lang, chat).toLowerCase().includes(q))
      .slice(0, 30);
  }, [activeChatIds, chatsById, shareQuery, lang]);

  const handleScroll = useLastCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (!el.clientHeight) return;
    const nextIdx = Math.round(el.scrollTop / el.clientHeight);
    if (nextIdx !== activeIndex) {
      setActiveIndex(nextIdx);
    }
  });

  const handleDoubleTapReaction = useLastCallback((reel: ChannelReel) => {
    toggleReaction({
      chatId: reel.chatId,
      messageId: reel.messageId,
      reaction: { type: 'emoji', emoticon: '❤️' },
    });
  });

  const handleShareToChat = useLastCallback((chatId: string) => {
    if (!shareUrlToSend) return;
    sendMessage({
      messageList: { chatId, threadId: MAIN_THREAD_ID, type: 'thread' },
      text: shareUrlToSend,
    });
    setShareUrlToSend(undefined);
    showNotification({ message: 'Reel shared to Telegram chat!' });
  });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      className="InstaReelsModal"
      hasCloseButton={false}
    >
      <div className="ig-reels-container">
        <div className="ig-reels-header">
          <div className="ig-brand">
            <span className="ig-badge">▶</span>
            <span>KiwiGram Hybrid Reels</span>
          </div>
          <div className="ig-header-actions">
            <button type="button" className="ig-icon-btn" onClick={onClose}>
              ✕
            </button>
          </div>
        </div>

        <div className="ig-mode-tabs">
          <button
            type="button"
            className={`ig-mode-tab ${mode === 'kiwigram' ? 'active' : ''}`}
            onClick={() => setMode('kiwigram')}
          >
            KiwiGram Reels ({channelReels.length})
          </button>
          <button
            type="button"
            className={`ig-mode-tab ${mode === 'instagram' ? 'active' : ''}`}
            onClick={() => setMode('instagram')}
          >
            Instagram Official
          </button>
        </div>

        {mode === 'kiwigram' ? (
          channelReels.length > 0 ? (
            <div className="ig-feed-scroll" onScroll={handleScroll}>
              {channelReels.map((reel, idx) => (
                <ReelVideoSlide
                  key={reel.key}
                  reel={reel}
                  isActive={idx === activeIndex}
                  isPreload={idx === activeIndex + 1}
                  isMuted={isMuted}
                  onToggleMute={() => setIsMuted((m) => !m)}
                  onDoubleTap={() => handleDoubleTapReaction(reel)}
                  onShare={() => {
                    const link = reel.channelUsername
                      ? `https://t.me/${reel.channelUsername}/${reel.messageId}`
                      : (reel.caption || `KiwiGram Reel from ${reel.channelTitle}`);
                    setShareUrlToSend(link);
                  }}
                />
              ))}
            </div>
          ) : (
            <div className="ig-official-box">
              <h3>No Channel Videos Loaded Yet</h3>
              <p>Apne kisi bhi Telegram Channel ya Group ko open karein jisme videos hain — KiwiGram Reels automatically un videos ka vertical feed bana dega.</p>
            </div>
          )
        ) : (
          <div className="ig-official-box">
            <h3>Official Instagram Reels</h3>
            <p>Aap seedha official Instagram website par login karke Reels dekh sakte hain — KiwiGram koi Instagram password collect nahi karta.</p>
            <a
              href={customIgLink.trim() || OFFICIAL_INSTAGRAM_REELS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="ig-primary-btn"
            >
              Open Official Instagram Reels ↗
            </a>
            <input
              type="text"
              value={customIgLink}
              onChange={(e) => setCustomIgLink((e.target as HTMLInputElement).value)}
              placeholder="Paste Instagram Reel link (https://www.instagram.com/reel/...)"
            />
            <button
              type="button"
              className="ig-secondary-btn"
              onClick={() => {
                const url = customIgLink.trim() || OFFICIAL_INSTAGRAM_REELS_URL;
                setShareUrlToSend(url);
              }}
            >
              Share Reel Link to TG Chat / Group ➤
            </button>
          </div>
        )}

        {shareUrlToSend && (
          <div className="ig-share-sheet">
            <div className="ig-share-header">
              <span>Share Reel to Telegram Chat / Group</span>
              <button type="button" className="ig-icon-btn" onClick={() => setShareUrlToSend(undefined)}>✕</button>
            </div>
            <input
              type="text"
              className="ig-share-search"
              placeholder="Search chat, group, or contact..."
              value={shareQuery}
              onChange={(e) => setShareQuery((e.target as HTMLInputElement).value)}
            />
            <div className="ig-share-list">
              {shareChats.map((chat) => (
                <button
                  key={chat.id}
                  type="button"
                  className="ig-share-item"
                  onClick={() => handleShareToChat(chat.id)}
                >
                  <span>{getChatTitle(lang, chat)}</span>
                  <span>Send ➤</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

export default memo(withGlobal<OwnProps>(
  (global): StateProps => ({
    chatsById: global.chats.byId,
    activeChatIds: global.chats.listIds.active || [],
    messagesByChatId: global.messages.byChatId,
  }),
)(InstaReelsModal));
