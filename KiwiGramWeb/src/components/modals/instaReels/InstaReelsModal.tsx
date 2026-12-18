import {
  memo, useEffect, useMemo, useRef, useState,
} from '@teact';
import { getActions, withGlobal } from '../../../global';

import type { ApiChat } from '../../../api/types';
import { MAIN_THREAD_ID } from '../../../api/types';

import { getChatTitle } from '../../../global/helpers';
import useLang from '../../../hooks/useLang';
import useLastCallback from '../../../hooks/useLastCallback';

import Modal from '../../ui/Modal';

import './InstaReelsModal.scss';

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
};

const OFFICIAL_INSTAGRAM_LOGIN_URL = 'https://www.instagram.com/accounts/login/';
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

const InstaReelsModal = ({
  isOpen,
  initialReelUrl,
  onClose,
  chatsById,
  activeChatIds,
}: OwnProps & StateProps) => {
  const { sendMessage, showNotification } = getActions();
  const lang = useLang();

  const [mode, setMode] = useState<'ig_feed' | 'instagram'>('ig_feed');
  const [isMuted, setIsMuted] = useState(false);
  const [shareUrlToSend, setShareUrlToSend] = useState<string | undefined>(undefined);
  const [customIgLink, setCustomIgLink] = useState(initialReelUrl || '');
  const [shareQuery, setShareQuery] = useState('');

  const [apiUrl, setApiUrl] = useState<string>(() => localStorage.getItem(STORAGE_API_URL) || DEFAULT_API_URL);
  const [showApiBox, setShowApiBox] = useState(false);
  const [igSession, setIgSession] = useState<string>(() => localStorage.getItem(STORAGE_SESSION) || '');
  const [igUsername, setIgUsername] = useState<string>(() => localStorage.getItem(STORAGE_USERNAME) || '');
  const [sessionIdInput, setSessionIdInput] = useState('');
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
      setIgError(err?.message === 'Failed to fetch'
        ? `Rust backend (${normalizedApiUrl}) connect nahi hua. Upar "API" button par click karke apna deployed Rust backend URL daalein.`
        : (err?.message || 'Unable to load Instagram feed'));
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

  const handleSessionConnect = useLastCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionIdInput.trim()) {
      setIgError('Instagram sessionid paste karein.');
      return;
    }
    localStorage.setItem(STORAGE_API_URL, normalizedApiUrl);
    setIgLoading(true);
    setIgError('');
    try {
      const res = await fetch(`${normalizedApiUrl}/api/ig/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sessionIdInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.session_token) {
        throw new Error(data.error || 'Invalid sessionid');
      }
      localStorage.setItem(STORAGE_SESSION, data.session_token);
      localStorage.setItem(STORAGE_USERNAME, data.username || 'instagram');
      setIgSession(data.session_token);
      setIgUsername(data.username || 'instagram');
      setSessionIdInput('');
      await fetchIgFeed(data.session_token);
    } catch (err: any) {
      setIgError(err?.message === 'Failed to fetch'
        ? `Rust backend (${normalizedApiUrl}) connect nahi hua. Upar "API" button par click karke apna deployed Rust backend URL daalein.`
        : (err?.message || 'Session connect failed'));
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

  const shareChats = useMemo(() => {
    const q = shareQuery.trim().toLowerCase();
    return activeChatIds
      .map((id) => chatsById[id])
      .filter((chat): chat is ApiChat => Boolean(chat))
      .filter((chat) => !q || getChatTitle(lang, chat).toLowerCase().includes(q))
      .slice(0, 30);
  }, [activeChatIds, chatsById, shareQuery, lang]);

  const handleIgScroll = useLastCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (!el.clientHeight) return;
    const nextIdx = Math.round(el.scrollTop / el.clientHeight);
    if (nextIdx !== igIndex) {
      setIgIndex(nextIdx);
    }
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
              placeholder="Rust Backend API URL (e.g. https://your-rust-api.onrender.com)"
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
            Instagram Reels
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
            <form className="ig-official-box" onSubmit={handleSessionConnect}>
              <h3>Connect Instagram via Session</h3>
              <p>1. Pehle official Instagram par login karein. 2. Browser cookies se apna `sessionid` copy karke niche paste karein — koi password enter nahi karna hoga.</p>
              <a
                href={OFFICIAL_INSTAGRAM_LOGIN_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="ig-secondary-btn"
                style={{ textAlign: 'center', textDecoration: 'none' }}
              >
                1. Open Official Instagram Login ↗
              </a>
              <input
                type="text"
                value={sessionIdInput}
                onChange={(e) => setSessionIdInput((e.target as HTMLInputElement).value)}
                placeholder="2. Paste Instagram sessionid cookie"
              />
              {igError && <div style={{ color: '#ff6b6b', fontSize: '12.5px' }}>{igError}</div>}
              <button type="submit" className="ig-primary-btn" disabled={igLoading}>
                {igLoading ? 'Connecting...' : 'Fetch & Play My Reels'}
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
  }),
)(InstaReelsModal));
