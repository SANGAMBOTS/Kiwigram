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

type IgReelItem = {
  id: string;
  code: string;
  url: string;
  video_url: string;
  thumb_url?: string;
  caption?: string;
  author_username: string;
  like_count: number;
  liked: boolean;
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
const STORAGE_API_URL = 'kiwigram_ig_api_url';
const STORAGE_SESSION = 'kiwigram_ig_session';
const STORAGE_USERNAME = 'kiwigram_ig_username';
const DEFAULT_API_URL = 'http://localhost:8000';

const extractReelCode = (url?: string) => {
  if (!url) return undefined;
  const match = url.match(/instagram\.com\/(?:reel|reels)\/([A-Za-z0-9_-]+)/i);
  return match?.[1];
};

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

  const [mode, setMode] = useState<'ig_feed' | 'kiwigram' | 'instagram'>(initialReelUrl ? 'ig_feed' : 'ig_feed');
  const [activeIndex, setActiveIndex] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [shareUrlToSend, setShareUrlToSend] = useState<string | undefined>(undefined);
  const [customIgLink, setCustomIgLink] = useState(initialReelUrl || '');
  const [shareQuery, setShareQuery] = useState('');

  // Instagram Login & Scraped Feed State
  const [apiUrl, setApiUrl] = useState<string>(() => localStorage.getItem(STORAGE_API_URL) || DEFAULT_API_URL);
  const [showApiBox, setShowApiBox] = useState(false);
  const [igSession, setIgSession] = useState<string>(() => localStorage.getItem(STORAGE_SESSION) || '');
  const [igUsername, setIgUsername] = useState<string>(() => localStorage.getItem(STORAGE_USERNAME) || '');
  const [loginId, setLoginId] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [needs2FA, setNeeds2FA] = useState(false);
  const [igLoading, setIgLoading] = useState(false);
  const [igError, setIgError] = useState('');
  const [igReels, setIgReels] = useState<IgReelItem[]>([]);
  const [igIndex, setIgIndex] = useState(0);
  const [igBurst, setIgBurst] = useState(false);
  const lastIgTapRef = useRef<number>(0);

  const normalizedApiUrl = apiUrl.replace(/\/+$/, '');

  const fetchIgFeed = useLastCallback(async (token: string) => {
    if (!token) return;
    setIgLoading(true);
    setIgError('');
    try {
      const res = await fetch(`${normalizedApiUrl}/api/ig/reels`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
      setIgReels(data.reels || []);
      setIgIndex(0);
    } catch (err: any) {
      setIgError(err?.message || 'Unable to load Instagram feed');
    } finally {
      setIgLoading(false);
    }
  });

  const fetchIgSingleReel = useLastCallback(async (code: string, token: string) => {
    if (!token) return;
    setIgLoading(true);
    setIgError('');
    try {
      const res = await fetch(`${normalizedApiUrl}/api/ig/reel/${encodeURIComponent(code)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.reel) {
        setIgReels((prev) => [data.reel, ...prev.filter((r) => r.code !== data.reel.code)]);
        setIgIndex(0);
      }
    } catch (err: any) {
      setIgError(err?.message || 'Unable to load Reel');
    } finally {
      setIgLoading(false);
    }
  });

  useEffect(() => {
    if (!isOpen) return;
    const code = extractReelCode(initialReelUrl);
    if (initialReelUrl) {
      setCustomIgLink(initialReelUrl);
      if (code && igSession) {
        setMode('ig_feed');
        void fetchIgSingleReel(code, igSession);
      } else {
        setMode(igSession ? 'ig_feed' : 'instagram');
      }
    } else if (igSession && igReels.length === 0) {
      void fetchIgFeed(igSession);
    }
  }, [isOpen, initialReelUrl, igSession, igReels.length, fetchIgFeed, fetchIgSingleReel]);

  const handleIgLogin = useLastCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginId.trim() || !loginPass) {
      setIgError('Instagram Username/ID aur Password enter karein.');
      return;
    }
    localStorage.setItem(STORAGE_API_URL, normalizedApiUrl);
    setIgLoading(true);
    setIgError('');
    try {
      const res = await fetch(`${normalizedApiUrl}/api/ig/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: loginId.trim(),
          password: loginPass,
          verification_code: needs2FA ? twoFactorCode.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (data.needs_2fa) {
        setNeeds2FA(true);
        setIgError('2FA code required. Enter the code sent by Instagram.');
        return;
      }
      if (!res.ok || !data.ok || !data.session_token) {
        throw new Error(data.error || 'Login failed');
      }
      localStorage.setItem(STORAGE_SESSION, data.session_token);
      localStorage.setItem(STORAGE_USERNAME, data.username || loginId.trim());
      setIgSession(data.session_token);
      setIgUsername(data.username || loginId.trim());
      setLoginPass('');
      setTwoFactorCode('');
      setNeeds2FA(false);
      await fetchIgFeed(data.session_token);
    } catch (err: any) {
      setIgError(err?.message || 'Backend connection failed. Check API URL.');
    } finally {
      setIgLoading(false);
    }
  });

  const handleIgLogout = useLastCallback(() => {
    localStorage.removeItem(STORAGE_SESSION);
    localStorage.removeItem(STORAGE_USERNAME);
    setIgSession('');
    setIgUsername('');
    setIgReels([]);
    setIgIndex(0);
  });

  const handleIgLike = useLastCallback(async (reel: IgReelItem, idx: number) => {
    if (!igSession) return;
    const nextLiked = !reel.liked;
    setIgReels((prev) => prev.map((item, i) => (
      i === idx
        ? { ...item, liked: nextLiked, like_count: Math.max(0, item.like_count + (nextLiked ? 1 : -1)) }
        : item
    )));
    try {
      await fetch(`${normalizedApiUrl}/api/ig/like`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${igSession}`,
        },
        body: JSON.stringify({ media_id: reel.id, liked: nextLiked }),
      });
    } catch {
      // ignore
    }
  });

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

  const handleIgScroll = useLastCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (!el.clientHeight) return;
    const nextIdx = Math.round(el.scrollTop / el.clientHeight);
    if (nextIdx !== igIndex) {
      setIgIndex(nextIdx);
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
            <span>KiwiGram Reels {igUsername ? `(@${igUsername})` : ''}</span>
          </div>
          <div className="ig-header-actions">
            <button type="button" className="ig-icon-btn" onClick={() => setShowApiBox((v) => !v)}>
              API
            </button>
            {igSession && (
              <button type="button" className="ig-icon-btn" onClick={handleIgLogout}>
                Logout
              </button>
            )}
            <button type="button" className="ig-icon-btn" onClick={onClose}>
              ✕
            </button>
          </div>
        </div>

        {showApiBox && (
          <div className="ig-official-box" style={{ flex: 'none', padding: '10px 14px' }}>
            <input
              type="text"
              value={apiUrl}
              onChange={(e) => setApiUrl((e.target as HTMLInputElement).value)}
              placeholder="IG Backend API URL (e.g. https://your-api.onrender.com)"
            />
            <button
              type="button"
              className="ig-primary-btn"
              onClick={() => {
                localStorage.setItem(STORAGE_API_URL, normalizedApiUrl);
                setShowApiBox(false);
              }}
            >
              Save Backend URL
            </button>
          </div>
        )}

        <div className="ig-mode-tabs">
          <button
            type="button"
            className={`ig-mode-tab ${mode === 'ig_feed' ? 'active' : ''}`}
            onClick={() => setMode('ig_feed')}
          >
            IG Feed
          </button>
          <button
            type="button"
            className={`ig-mode-tab ${mode === 'kiwigram' ? 'active' : ''}`}
            onClick={() => setMode('kiwigram')}
          >
            TG Channels ({channelReels.length})
          </button>
          <button
            type="button"
            className={`ig-mode-tab ${mode === 'instagram' ? 'active' : ''}`}
            onClick={() => setMode('instagram')}
          >
            IG Official
          </button>
        </div>

        {mode === 'ig_feed' ? (
          !igSession ? (
            <form className="ig-official-box" onSubmit={handleIgLogin}>
              <h3>Login Instagram on KiwiGram</h3>
              <p>Apni Instagram ID aur Password se login karein — aapki feed se Reels scrape hokar yahin KiwiGram par chalengi.</p>
              <input
                type="text"
                value={loginId}
                onChange={(e) => setLoginId((e.target as HTMLInputElement).value)}
                placeholder="Instagram Username / ID"
              />
              <input
                type="password"
                value={loginPass}
                onChange={(e) => setLoginPass((e.target as HTMLInputElement).value)}
                placeholder="Password"
              />
              {needs2FA && (
                <input
                  type="text"
                  value={twoFactorCode}
                  onChange={(e) => setTwoFactorCode((e.target as HTMLInputElement).value)}
                  placeholder="2FA Code"
                />
              )}
              {igError && <div style={{ color: '#ff6b6b', fontSize: '12.5px' }}>{igError}</div>}
              <button type="submit" className="ig-primary-btn" disabled={igLoading}>
                {igLoading ? 'Logging in...' : 'Login & Load My Reels'}
              </button>
            </form>
          ) : igLoading && igReels.length === 0 ? (
            <div className="ig-official-box">
              <div style={{ color: '#f5c451' }}>Loading your Instagram Reels feed...</div>
            </div>
          ) : igError && igReels.length === 0 ? (
            <div className="ig-official-box">
              <div style={{ color: '#ff6b6b', fontSize: '13px' }}>{igError}</div>
              <button type="button" className="ig-primary-btn" onClick={() => fetchIgFeed(igSession)}>
                Retry
              </button>
            </div>
          ) : (
            <div className="ig-feed-scroll" onScroll={handleIgScroll}>
              {igReels.map((reel, idx) => (
                <div key={reel.id || idx} className="ig-reel-slide">
                  <video
                    src={reel.video_url}
                    poster={reel.thumb_url}
                    className="ig-reel-video"
                    loop
                    playsInline
                    autoPlay={idx === igIndex}
                    preload={idx <= igIndex + 1 ? 'auto' : 'metadata'}
                    muted={isMuted}
                    onClick={(e) => {
                      const videoEl = e.currentTarget;
                      if (idx !== igIndex) return;
                      const now = Date.now();
                      if (now - lastIgTapRef.current < 280) {
                        setIgBurst(true);
                        window.setTimeout(() => setIgBurst(false), 680);
                        void handleIgLike(reel, idx);
                      } else if (videoEl.paused) {
                        videoEl.play().catch(() => {});
                      } else {
                        setIsMuted((m) => !m);
                      }
                      lastIgTapRef.current = now;
                    }}
                  />
                  {igBurst && idx === igIndex && <div className="ig-heart-burst">♥</div>}
                  <div className="ig-reel-overlay">
                    <div className="ig-author">@{reel.author_username}</div>
                    {reel.caption && <div className="ig-caption">{reel.caption}</div>}
                  </div>
                  <div className="ig-reel-actions">
                    <button
                      type="button"
                      className={`ig-action-btn ${reel.liked ? 'liked' : ''}`}
                      onClick={() => handleIgLike(reel, idx)}
                    >
                      <span>♥</span>
                      <span>{reel.like_count}</span>
                    </button>
                    <button
                      type="button"
                      className="ig-action-btn"
                      onClick={() => setShareUrlToSend(reel.url || `https://www.instagram.com/reel/${reel.code}/`)}
                    >
                      <span>➤</span>
                      <span>Share</span>
                    </button>
                    <button type="button" className="ig-action-btn" onClick={() => setIsMuted((m) => !m)}>
                      <span>{isMuted ? '🔇' : '🔊'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : mode === 'kiwigram' ? (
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
            <p>Seedha official Instagram website par open karein ya kisi bhi Reel link ko Telegram chats mein share karein.</p>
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
