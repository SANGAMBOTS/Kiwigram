import { memo, useEffect, useRef, useState } from '../../../lib/teact/teact';
import { getActions, getGlobal } from '../../../global';

import { fetchChatByUsername } from '../../../global/actions/api/chats';
import { callApi } from '../../../api/gramjs';

import useLastCallback from '../../../hooks/useLastCallback';

import Portal from '../../ui/Portal';

import './ReelPlayer.scss';

type Reel = { id: string; caption: string; author: string; channel?: string; post?: number; peer?: string };
type OwnProps = { api: string; onClose: NoneToVoidFunction };

const paths = {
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

function ReelPlayer({ api, onClose }: OwnProps) {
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

  async function social(action: 'comments' | 'like') {
    if (!reel?.channel || !reel.post || socialRef.current) return;
    socialRef.current = true;
    try {
      const chat = await fetchChatByUsername(getGlobal(), reel.channel);
      if (!chat || chat.id !== reel.peer) throw new Error();
      if (action === 'comments') {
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
      setLikedId(add ? reel.id : '');
    } catch {
      setNotice(action === 'like' ? 'Reaction unavailable' : 'Comments unavailable');
    } finally {
      socialRef.current = false;
    }
  }

  const navigate = useLastCallback(async (step: number) => {
    if (requestRef.current) return;
    const list = historyRef.current;
    const index = list.findIndex((item) => item.id === reel?.id) + step;
    if (index < 0) return;
    setNotice('');
    if (list[index]) {
      setReel(list[index]);
      return;
    }
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true);
    try {
      const response = await fetch(api + '?before=' + (reel?.id || '0'), {
        signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
      });
      if (response.status === 204) {
        setNotice(list.length ? 'All caught up' : 'No reels yet');
        return;
      }
      if (!response.ok) throw new Error();
      const item: Reel = await response.json();
      if (!/^[0-9]+$/.test(item.id) || typeof item.caption !== 'string') throw new Error();
      if (!controller.signal.aborted) {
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
    return () => requestRef.current?.abort();
  }, []);

  useEffect(() => {
    const player = videoRef.current;
    if (!player || !reel) return undefined;
    const url = api + '?video=' + reel.id;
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
    player.src = url;
    return () => {
      controller.abort();
      player.removeEventListener('error', recover);
      player.pause();
      player.removeAttribute('src');
      player.load();
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [api, reel, retry]);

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
    let start: { x: number; y: number; left: number; top: number; dragging: boolean } | undefined;

    function position(x: number, y: number) {
      box.style.left = Math.max(0, Math.min(x, window.innerWidth - box.offsetWidth)) + 'px';
      box.style.top = Math.max(0, Math.min(y, window.innerHeight - box.offsetHeight)) + 'px';
    }
    function resize() {
      if (mini && box.style.left) position(box.offsetLeft, box.offsetTop);
    }
    function wheel(event: WheelEvent) {
      if (event.ctrlKey) return;
      event.preventDefault();
      event.stopPropagation();
      const now = performance.now();
      if (now < lock) return;
      if (now - last > 180) delta = 0;
      last = now;
      delta += event.deltaY * (event.deltaMode ? 18 : 1);
      if (Math.abs(delta) < 40) return;
      void navigate(Math.sign(delta));
      delta = 0;
      lock = now + 550;
    }
    function down(event: PointerEvent) {
      const target = event.target as Element;
      if (!event.isPrimary || event.button || target.closest('button,input')) return;
      const dragging = mini && Boolean(target.closest('header'));
      start = { x: event.clientX, y: event.clientY, left: box.offsetLeft, top: box.offsetTop, dragging };
      box.setPointerCapture(event.pointerId);
    }
    function move(event: PointerEvent) {
      if (start?.dragging) position(start.left + event.clientX - start.x, start.top + event.clientY - start.y);
    }
    function up(event: PointerEvent) {
      if (!start) return;
      const dy = event.clientY - start.y;
      const dx = event.clientX - start.x;
      if (!start.dragging) {
        if (Math.abs(dy) > 36 && Math.abs(dy) > Math.abs(dx)) void navigate(dy < 0 ? 1 : -1);
        else if (Math.hypot(dx, dy) < 8) toggle();
      }
      start = undefined;
    }
    function cancel() {
      start = undefined;
    }
    function key(event: KeyboardEvent) {
      if (mini && !box.contains(event.target as Node)) return;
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
      box.removeEventListener('wheel', wheel);
      box.removeEventListener('pointerdown', down);
      box.removeEventListener('pointermove', move);
      box.removeEventListener('pointerup', up);
      box.removeEventListener('pointercancel', cancel);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', key, true);
    };
  }, [mini, onClose]);

  function control(icon: keyof typeof paths, title: string, action: NoneToVoidFunction, disabled = false) {
    return (
      <button type="button" title={title} aria-label={title} onClick={action} disabled={disabled}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d={paths[icon]} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    );
  }

  return (
    <Portal>
      <div className={mini ? 'KiwiViewer mini' : 'KiwiViewer'}>
        <div className="ReelShade" onClick={onClose} />
        <div className="ReelPanel" ref={panelRef} role="region" aria-label="Reels">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            loop
            onPlaying={() => {
              setPaused(false);
              setLoading(false);
            }}
            onCanPlay={() => setLoading(false)}
            onPause={() => setPaused(true)}
            onTimeUpdate={(event) => {
              const v = event.currentTarget;
              if (progressRef.current && v.duration) progressRef.current.value = String(v.currentTime / v.duration);
            }}
          />
          <header>
            <strong>Reels</strong>
            {control(mini ? 'expand' : 'minimize', mini ? 'Expand' : 'Minimize', () => setMini(!mini))}
            {control('close', 'Close', onClose)}
          </header>
          <div className="ReelRail">
            {Boolean(reel?.post) && (
              <div className={likedId === reel?.id ? 'ReelSocial liked' : 'ReelSocial'}>
                {control('heart', 'Toggle heart', () => social('like'))}
                {control('comment', 'Comments', () => social('comments'))}
              </div>
            )}
            {control('previous', 'Previous reel', () => navigate(-1), !reel || reel === historyRef.current[0])}
            {control('next', 'Next reel', () => navigate(1))}
          </div>
          {(notice || failed || loading) && (
            <div className="ReelNotice" role="status">
              {notice || (failed ? 'Playback unavailable' : 'Loading...')}
              {(failed || notice) && (
                <button
                  type="button"
                  onClick={() => {
                    setNotice('');
                    if (notice.includes('unavailable')) return;
                    if (failed) setRetry(retry + 1);
                    else void navigate(1);
                  }}
                >
                  {notice.includes('unavailable') ? 'Dismiss' : 'Retry'}
                </button>
              )}
            </div>
          )}
          <footer>
            {reel && (
              <p>
                <b>
                  {reel.author || 'Anonymous'}
                  {' '}
                  | #
                  {reel.id}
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
