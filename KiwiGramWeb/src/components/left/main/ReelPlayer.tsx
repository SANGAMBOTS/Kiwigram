import { memo, useEffect, useRef, useState } from '../../../lib/teact/teact';
import { getActions, getGlobal } from '../../../global';

import { requestMutation } from '../../../lib/fasterdom/fasterdom';
import { fetchChatByUsername } from '../../../global/actions/api/chats';
import { prepareReelShare } from '../../../util/reelShare';
import { callApi } from '../../../api/gramjs';

import useLastCallback from '../../../hooks/useLastCallback';

import Portal from '../../ui/Portal';

import './ReelPlayer.scss';

type Reel = {
  id: string; caption: string; author: string; channel?: string; post?: number; peer?: string;
  video?: string; cover?: string;
};

const MEDIA = 'https://reels.kiwiapi.net';

function streamUrl(item: Reel, cover = false) {
  const path = '/media?video=' + item.id + (cover ? '&cover=1' : '');
  const route = cover ? item.cover : item.video;
  if (route?.startsWith(path + '&expires=')) {
    const expiry = Number(new URLSearchParams(route.split('?')[1]).get('expires'));
    if (expiry > Date.now() / 1000 + 60) return MEDIA + route;
  }
  return MEDIA + path;
}
type OwnProps = { first?: string; api: string; onClose: NoneToVoidFunction };

const paths = {
  share: 'M21 3 3 10l7 3 3 8 8-18ZM10 13 21 3',
  save: 'M5 3h14v18l-7-5-7 5Z',
  repeat: 'M3 11V8a3 3 0 0 1 3-3h12m-3-3 3 3-3 3m6 5v3a3 3 0 0 1-3 3H6m3-3-3 3 3 3',
  more: 'M5 12h.2M12 12h.2M19 12h.2',
  heart: 'M12 21 3 12C-3 4 7 0 12 6C17 0 27 4 21 12Z',
  comment: 'M21 11a9 9 0 0 1-13 8l-5 2 1-5a9 9 0 1 1 17-5Z',
  close: 'M6 6l12 12M6 18 18 6',
  minimize: 'M3 4h18v16H3zM12 12h6v5h-6z',
  expand: 'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
  previous: 'M5 15l7-7 7 7',
  next: 'M5 9l7 7 7-7',
  mute: 'M3 9h4l5-4v14l-5-4H3zM16 9l6 6m-6 0 6-6',
  sound: 'M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6m3-9q6 6 0 12',
  play: 'M7 4v16l12-8z',
  pause: 'M8 5v14m8-14v14',
};

function ReelPlayer({ first, api, onClose }: OwnProps) {
  const [viewer] = useState(() => {
    const key = 'kiwi-viewer-' + getGlobal().currentUserId;
    const id = crypto.randomUUID();
    try {
      const stored = localStorage.getItem(key);
      if (stored) return stored;
      localStorage.setItem(key, id);
    } catch {
      // Storage can be disabled in private browsing.
    }
    return id;
  });
  const firstRef = useRef(first);
  const watchedRef = useRef(0);
  const lastTimeRef = useRef(0);
  const reportedRef = useRef(false);
  const [auto, setAuto] = useState(false);
  const [comments, setComments] = useState<'choose' | 'write' | 'sent'>();
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [commentError, setCommentError] = useState('');
  const sendingRef = useRef(false);
  const composerRef = useRef<HTMLTextAreaElement>();
  const [menu, setMenu] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const [stats, setStats] = useState<{ id: string; likes: number; shares?: number }>();
  const [likedId, setLikedId] = useState('');
  const socialRef = useRef(false);
  const [mini, setMini] = useState(false);
  const mutedRef = useRef(true);
  const [muted, setMuted] = useState(true);
  const [paused, setPaused] = useState(true);
  const [reel, setReel] = useState<Reel>();
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const panelRef = useRef<HTMLDivElement>();
  const videoRef = useRef<HTMLVideoElement>();
  const progressRef = useRef<HTMLInputElement>();
  const historyRef = useRef<Reel[]>([]);
  const requestRef = useRef<AbortController>();

  useEffect(() => {
    setMenu(false);
    if (!reel?.channel || !reel.post) return undefined;
    let active = true;
    const { channel, post, peer, id } = reel;
    void (async () => {
      const chat = await fetchChatByUsername(getGlobal(), channel);
      if (!active || !chat || chat.id !== peer) return;
      const result = await callApi('fetchMessage', { chat, messageId: post });
      if (!active || !result || typeof result !== 'object') return;
      const heart = result.message.reactions?.results.find(({ reaction }) => (
        reaction.type === 'emoji' && reaction.emoticon.startsWith('\u2764')
      ));
      setStats({ id, likes: heart?.count || 0, shares: result.message.forwardsCount });
      setLikedId(heart?.chosenOrder !== undefined ? id : '');
    })().catch(() => undefined);
    return () => {
      active = false;
    };
  }, [reel]);

  const record = useLastCallback((action: string) => {
    if (!reel) return;
    const watched = watchedRef.current;
    const fraction = Math.min(1, watched / (videoRef.current?.duration || Infinity));
    void fetch(api + '?signal', {
      method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true,
      body: JSON.stringify({ token: viewer, playback: reel.id, watched, fraction, action }),
    }).catch(() => undefined);
  });

  function finishView() {
    if (watchedRef.current) record(watchedRef.current < 3 && !reportedRef.current ? 'skip' : 'progress');
    watchedRef.current = 0;
    lastTimeRef.current = 0;
    reportedRef.current = false;
  }

  function share() {
    if (!reel) return;
    const link = 'https://reels.kiwiapi.net/player?reel=' + reel.id;
    setMini(true);
    prepareReelShare(link, reel.id, viewer);
    getActions().openChatWithDraft({ text: { text: link } });
  }

  useEffect(() => {
    setDraft('');
    setCommentError('');
    setComments(undefined);
  }, [reel]);

  useEffect(() => {
    if (comments === 'write') composerRef.current?.focus();
  }, [comments]);

  async function sendComment() {
    if (!reel?.channel || !reel.post || !draft.trim() || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setCommentError('');
    try {
      const chat = await fetchChatByUsername(getGlobal(), reel.channel);
      if (!chat || chat.id !== reel.peer) throw new Error();
      const sent = await callApi('sendReelComment', { chat, messageId: reel.post, text: draft });
      if (!sent) throw new Error();
      setDraft('');
      record('comment');
      setComments('sent');
    } catch {
      setCommentError('Could not confirm delivery. Check the thread before retrying.');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  async function social(action: 'comments' | 'like') {
    if (!reel?.channel || !reel.post || socialRef.current) return;
    socialRef.current = true;
    try {
      const chat = await fetchChatByUsername(getGlobal(), reel.channel);
      if (!chat || chat.id !== reel.peer) throw new Error();
      if (action === 'comments') {
        setComments(undefined);
        setMini(true);
        getActions().openThread({ isComments: true, originChannelId: chat.id, originMessageId: reel.post });
        return;
      }
      const result = await callApi('fetchMessage', { chat, messageId: reel.post });
      if (!result || typeof result !== 'object') throw new Error();
      const chosen = result.message.reactions?.results.filter((r) => r.chosenOrder !== undefined)
        .map((r) => r.reaction).filter((r) => r.type !== 'paid') || [];
      const others = chosen.filter((r) => r.type !== 'emoji' || !r.emoticon.startsWith('\u2764'));
      const add = chosen.length === others.length;
      if (add) others.push({ type: 'emoji', emoticon: '\u2764' });
      await callApi('sendReaction', { chat, messageId: reel.post, reactions: others });
      if (stats?.id === reel.id) setStats({ ...stats, likes: Math.max(0, stats.likes + (add ? 1 : -1)) });
      if (add) record('like');
      setLikedId(add ? reel.id : '');
    } catch {
      if (action === 'comments') setCommentError('This discussion is unavailable.');
      else setNotice('Reaction unavailable');
    } finally {
      socialRef.current = false;
    }
  }

  const upcomingRef = useRef<{ controller: AbortController; response: Promise<Response | undefined> }>();
  const directionRef = useRef(0);

  async function discover(controller: AbortController) {
    const params = new URLSearchParams({
      discover: '1', viewer, seen: historyRef.current.slice(-100).map((item) => item.id).join(','),
    });
    if (firstRef.current) params.set('first', firstRef.current);
    const query = '?' + params.toString();
    const options: RequestInit = {
      signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
    };
    const result = await fetch(MEDIA + '/feed' + query, options).catch(() => undefined);
    if (result && result.status < 500 && result.status !== 429) return result;
    return fetch(api + query, options);
  }

  function prepareNext() {
    const list = historyRef.current;
    if (upcomingRef.current || requestRef.current || list[list.length - 1] !== reel || document.hidden) return;
    const controller = new AbortController();
    const response = discover(controller).then((res) => (res.status === 200 ? res : undefined)).catch(() => undefined);
    upcomingRef.current = { controller, response };
  }

  const navigate = useLastCallback(async (step: number) => {
    if (requestRef.current || comments || sendingRef.current) return;
    const list = historyRef.current;
    const index = list.findIndex((item) => item.id === reel?.id) + step;
    if (index < 0) return;
    directionRef.current = reel ? step : 0;
    setMenu(false);
    setNotice('');
    if (list[index]) {
      finishView();
      setReel(list[index]);
      return;
    }
    const upcoming = upcomingRef.current;
    upcomingRef.current = undefined;
    const controller = upcoming?.controller || new AbortController();
    requestRef.current = controller;
    setLoading(true);
    try {
      const cached = await upcoming?.response;
      const response = cached || await discover(controller);
      if (controller.signal.aborted) return;
      if (response.status === 404 && firstRef.current) {
        firstRef.current = undefined;
        setNotice('This reel is no longer available');
        return;
      }
      if (response.status === 204) {
        setAuto(false);
        setNotice(list.length ? 'All caught up' : 'No reels yet');
        return;
      }
      if (!response.ok) throw new Error();
      const item: Reel = await response.json();
      if (!/^(?:[0-9]+|[a-f0-9-]{36})$/.test(item.id) || typeof item.caption !== 'string') throw new Error();
      if (!controller.signal.aborted) {
        firstRef.current = undefined;
        finishView();
        list.push(item);
        setReel(item);
      }
    } catch {
      if (!controller.signal.aborted) setNotice('Could not load reels');
    } finally {
      requestRef.current = undefined;
      if (!controller.signal.aborted) setLoading(false);
    }
  });

  useEffect(() => {
    void navigate(1);
    return () => {
      requestRef.current?.abort();
      upcomingRef.current?.controller.abort();
      finishView();
    };
  }, []);

  useEffect(() => {
    const player = videoRef.current;
    if (!player || !reel) return undefined;
    const url = streamUrl(reel);
    const controller = new AbortController();
    let blobUrl: string | undefined;
    let recovering = false;
    setFailed(false);
    setLoading(true);
    if (progressRef.current) progressRef.current.value = '0';

    async function recover() {
      if (recovering) {
        setFailed(true);
        setLoading(false);
        return;
      }
      recovering = true;
      try {
        const response = await fetch(url, { signal: controller.signal, credentials: 'omit' });
        const size = Number(response.headers.get('Content-Length'));
        if (!response.ok || !size || size > 24 * 1024 * 1024) {
          controller.abort();
          setLoading(false);
          setFailed(true);
          return;
        }
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        blobUrl = URL.createObjectURL(blob);
        player!.src = blobUrl;
      } catch {
        if (!controller.signal.aborted) {
          setLoading(false);
          setFailed(true);
        }
      }
    }

    player.addEventListener('error', recover);
    player.muted = mutedRef.current;
    player.poster = streamUrl(reel, true);
    player.src = url;
    if (directionRef.current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      player.animate([
        { transform: 'translateY(' + String(directionRef.current * 16) + '%)', opacity: 0.6 },
        { transform: 'translateY(0)', opacity: 1 },
      ], { duration: 235, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    directionRef.current = 0;
    return () => {
      controller.abort();
      player.removeEventListener('error', recover);
      player.pause();
      player.removeAttribute('src');
      player.load();
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [reel, retry]);

  const toggle = useLastCallback(() => {
    const player = videoRef.current;
    if (!player || !reel) return;
    if (player.paused) void player.play().catch(() => setPaused(true));
    else player.pause();
  });

  useEffect(() => {
    const box = panelRef.current!;
    let delta = 0;
    let last = 0;
    let lock = 0;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const video = videoRef.current!;
    let offset = 0;
    let queued = false;
    let start: {
      id: number; time: number; x: number; y: number; left: number; top: number; dragging: boolean;
    } | undefined;

    function position(x: number, y: number) {
      box.style.left = Math.max(0, Math.min(x, window.innerWidth - box.offsetWidth)) + 'px';
      box.style.top = Math.max(0, Math.min(y, window.innerHeight - box.offsetHeight)) + 'px';
    }
    function resize() {
      if (mini && box.style.left) position(box.offsetLeft, box.offsetTop);
    }
    function wheel(event: WheelEvent) {
      if (event.ctrlKey || comments || menu || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      event.stopPropagation();
      const now = performance.now();
      if (now < lock) {
        if (event.deltaMode === 0 && Math.abs(event.deltaY) < 40) lock = Math.max(lock, now + 90);
        return;
      }
      if (now - last > 180) delta = 0;
      last = now;
      delta += event.deltaY * (event.deltaMode ? 18 : 1);
      if (Math.abs(delta) < 40) return;
      void navigate(Math.sign(delta));
      delta = 0;
      lock = now + 300;
    }
    function down(event: PointerEvent) {
      const target = event.target as Element;
      if (comments || menu || start) return;
      if (!event.isPrimary || event.button || target.closest('button,input,.ReelComments')) return;
      const dragging = mini && Boolean(target.closest('header'));
      start = {
        id: event.pointerId, time: performance.now(), x: event.clientX, y: event.clientY,
        left: box.offsetLeft, top: box.offsetTop, dragging,
      };
      box.setPointerCapture(event.pointerId);
    }
    function move(event: PointerEvent) {
      if (!start || start.id !== event.pointerId) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (start.dragging) {
        position(start.left + dx, start.top + dy);
        return;
      }
      if (reduce.matches || Math.abs(dy) <= Math.abs(dx)) return;
      offset = Math.sign(dy) * Math.min(84, Math.abs(dy) * 0.55);
      if (queued) return;
      queued = true;
      requestMutation(() => {
        queued = false;
        if (!start || start.id !== event.pointerId) return;
        video.style.transform = 'translate3d(0,' + String(offset) + 'px,0)';
      });
    }
    function cancel() {
      start = undefined;
      const from = offset;
      offset = 0;
      requestMutation(() => {
        video.style.transform = '';
        if (from && !reduce.matches) {
          video.animate([
            { transform: 'translateY(' + String(from) + 'px)' }, { transform: 'translateY(0)' },
          ], { duration: 155, easing: 'ease-out' });
        }
      });
    }
    function up(event: PointerEvent) {
      if (!start || start.id !== event.pointerId) return;
      const dy = event.clientY - start.y;
      const dx = event.clientX - start.x;
      const elapsed = performance.now() - start.time;
      const { dragging } = start;
      cancel();
      if (dragging) return;
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > (elapsed < 220 ? 23 : 44)) {
        void navigate(dy < 0 ? 1 : -1);
      } else if (Math.hypot(dx, dy) < 8) toggle();
    }
    function key(event: KeyboardEvent) {
      if (mini && !box.contains(event.target as Node)) return;
      if (comments) {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        if (!sendingRef.current) setComments(undefined);
        return;
      }
      if (event.key === 'Escape') onClose();
      else if (event.key === 'ArrowUp') void navigate(-1);
      else if (event.key === 'ArrowDown') void navigate(1);
      else return;
      event.preventDefault();
      event.stopPropagation();
    }
    box.addEventListener('wheel', wheel, { passive: false });
    box.addEventListener('pointerdown', down);
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerup', up);
    box.addEventListener('pointercancel', cancel);
    window.addEventListener('resize', resize);
    window.addEventListener('keydown', key, true);
    resize();
    return () => {
      if (start) cancel();
      box.removeEventListener('wheel', wheel);
      box.removeEventListener('pointerdown', down);
      box.removeEventListener('pointermove', move);
      box.removeEventListener('pointerup', up);
      box.removeEventListener('pointercancel', cancel);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', key, true);
    };
  }, [mini, onClose, comments, menu]);

  function control(icon: keyof typeof paths, title: string, action: NoneToVoidFunction, disabled = false) {
    return (
      <button
        type="button"
        title={title}
        aria-label={title}
        className={'reel-' + icon}
        onClick={action}
        disabled={disabled}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d={paths[icon]} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    );
  }

  const bookmarked = reel && saved.includes(reel.id);
  const currentStats = stats?.id === reel?.id ? stats : undefined;
  const retryLabel = first && !reel ? 'See more reels' : 'Retry';
  const dismiss = notice.includes('unavailable') || notice === 'Link copied';
  return (
    <Portal>
      <div className={mini ? 'KiwiViewer mini' : 'KiwiViewer'}>
        <div className="ReelShade" onClick={onClose} />
        <div className="ReelPanel" ref={panelRef} role="region" aria-label="Reels">
          <div className="ReelScreen">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              loop={!auto || Boolean(comments)}
              onEnded={() => { if (auto && !comments) void navigate(1); }}
              onPlaying={() => {
                setPaused(false);
                setLoading(false);
              }}
              onCanPlay={() => setLoading(false)}
              onPause={() => setPaused(true)}
              onSeeking={(event) => { lastTimeRef.current = event.currentTarget.currentTime; }}
              onTimeUpdate={(event) => {
                const v = event.currentTarget;
                const delta = v.currentTime - lastTimeRef.current;
                lastTimeRef.current = v.currentTime;
                if (!document.hidden && !v.seeking && delta > 0 && delta < 1 && v.duration) {
                  const before = watchedRef.current;
                  watchedRef.current += delta;
                  if (before < 0.6 && watchedRef.current >= 0.6) prepareNext();
                  if (!reportedRef.current && (watchedRef.current >= 3 || watchedRef.current >= v.duration * 0.95)) {
                    reportedRef.current = true;
                    record('progress');
                  }
                }
                if (progressRef.current && v.duration) progressRef.current.value = String(v.currentTime / v.duration);
              }}
            />
          </div>
          <header>
            <strong>Reels</strong>
            {control(mini ? 'expand' : 'minimize', mini ? 'Expand' : 'Minimize', () => setMini(!mini))}
            {control('close', 'Close', onClose)}
          </header>
          {paused && !failed && !loading && !notice && (
            <div className="ReelPlay">{control('play', 'Play', toggle)}</div>
          )}
          <div className="ReelRail">
            {Boolean(reel?.post) && (
              <>
                <div className={likedId === reel?.id ? 'ReelMetric liked' : 'ReelMetric'}>
                  {control('heart', 'Toggle heart', () => social('like'))}
                  {currentStats && <span>{currentStats.likes}</span>}
                </div>
                {control('comment', 'Comments', () => {
                  setMenu(false);
                  setCommentError('');
                  setComments(comments ? undefined : 'choose');
                }, sending)}
              </>
            )}
            {control('repeat', 'Replay', () => {
              const v = videoRef.current!;
              v.currentTime = 0;
              void v.play().catch(() => setPaused(true));
            }, !reel)}
            <div className="ReelMetric">
              {control('share', 'Share reel', share, !reel)}
              {currentStats?.shares !== undefined && <span>{currentStats.shares}</span>}
            </div>
            <div className={bookmarked ? 'ReelMetric saved' : 'ReelMetric'}>
              {control('save', bookmarked ? 'Remove bookmark' : 'Bookmark for this session', () => {
                if (!bookmarked) record('save');
                if (reel) setSaved(bookmarked ? saved.filter((id) => id !== reel.id) : [...saved, reel.id]);
              }, !reel)}
            </div>
            <div className={auto ? 'ReelMetric active' : 'ReelMetric'}>
              {control('next', 'Next reel', () => navigate(1))}
              <button type="button" className="ReelAuto" aria-pressed={auto} onClick={() => setAuto(!auto)}>
                {auto ? 'Auto on' : 'Auto'}
              </button>
            </div>
            {control('more', 'More options', () => {
              setComments(undefined);
              setMenu(!menu);
            }, sending)}
          </div>
          {comments && (
            <div className="ReelComments" role="region" aria-label="Reel comments">
              <div className="ReelCommentTitle">
                <strong>Comments</strong>
                {control('close', 'Close comments', () => setComments(undefined), sending)}
              </div>
              {comments === 'sent' && <span role="status">Comment sent</span>}
              {comments === 'write' ? (
                <>
                  <textarea
                    ref={composerRef}
                    value={draft}
                    rows={3}
                    maxLength={4096}
                    aria-label="Write comment"
                    placeholder="Write a comment..."
                    disabled={sending}
                    onInput={(event) => setDraft(event.currentTarget.value)}
                  />
                  <small>Posted from your Telegram profile</small>
                  <button
                    type="button"
                    className="CommentAction"
                    disabled={!draft.trim() || sending}
                    onClick={sendComment}
                  >
                    {sending ? 'Sending...' : 'Send comment'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="CommentAction"
                  onClick={() => {
                    setComments('write');
                    setCommentError('');
                  }}
                >
                  Write comment
                </button>
              )}
              <button type="button" className="CommentView" disabled={sending} onClick={() => social('comments')}>
                See comments
              </button>
              {commentError && <small role="alert">{commentError}</small>}
            </div>
          )}
          {menu && (
            <div className="ReelMenu">
              <button type="button" onClick={() => navigate(-1)} disabled={!reel || reel === historyRef.current[0]}>
                Previous reel
              </button>
              <button type="button" onClick={() => setAuto(!auto)}>
                {auto ? 'Stop auto-scroll' : 'Start auto-scroll'}
              </button>
              {saved.length > 0 && <small>Saved this session</small>}
              {saved.map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setNotice('');
                    finishView();
                    setReel(historyRef.current.find((item) => item.id === id));
                    setMenu(false);
                  }}
                >
                  {historyRef.current.find((item) => item.id === id)?.caption.slice(0, 32) || 'Saved reel'}
                </button>
              ))}
            </div>
          )}
          {(notice || failed || loading) && (
            <div className="ReelNotice" role="status">
              {notice || (failed ? 'Playback unavailable' : 'Loading...')}
              {(failed || notice) && (
                <button
                  type="button"
                  onClick={() => {
                    setNotice('');
                    if (dismiss) return;
                    if (notice === 'All caught up') {
                      setReel(historyRef.current[0]);
                      videoRef.current!.currentTime = 0;
                      void videoRef.current!.play().catch(() => setPaused(true));
                      return;
                    }
                    if (failed) setRetry(retry + 1);
                    else void navigate(1);
                  }}
                >
                  {dismiss ? 'Dismiss' : notice === 'All caught up' ? 'Replay' : retryLabel}
                </button>
              )}
            </div>
          )}
          <footer>
            {reel && (
              <p>
                <b>
                  {reel.author || 'Anonymous'}
                </b>
                {' '}
                {reel.caption}
              </p>
            )}
            <div className="ReelTransport">
              {control(paused ? 'play' : 'pause', paused ? 'Play' : 'Pause', toggle)}
              <input
                type="range"
                ref={progressRef}
                min="0"
                max="1"
                step="0.001"
                aria-label="Seek"
                onInput={(event) => {
                  const v = videoRef.current!;
                  if (v.duration) v.currentTime = Number(event.currentTarget.value) * v.duration;
                }}
              />
              {control(muted ? 'mute' : 'sound', muted ? 'Unmute' : 'Mute', () => {
                mutedRef.current = !muted;
                videoRef.current!.muted = !muted;
                setMuted(!muted);
              })}
            </div>
          </footer>
        </div>
      </div>
    </Portal>
  );
}

export default memo(ReelPlayer);
