import { memo, useEffect, useRef, useState } from '../../../lib/teact/teact';
import { getActions } from '../../../global';

import { callApi } from '../../../api/gramjs';

import Modal from '../../ui/Modal';
import Portal from '../../ui/Portal';
import ReelPlayer from './ReelPlayer';

import './ReelStudio.scss';

const API = 'https://kiwigram-bot.onrender.com/v1/reels';
const MAX_BYTES = 2 ** 31;
const MAX_CAPTION = 900;
const COVER_WIDTH = 720;
const COVER_HEIGHT = 1280;

async function makeCover(source: HTMLVideoElement | ImageBitmap) {
  const canvas = document.createElement('canvas');
  canvas.width = COVER_WIDTH;
  canvas.height = COVER_HEIGHT;
  const width = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const height = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (!width || !height) throw new Error('Wait for the preview to load.');
  const scale = Math.max(COVER_WIDTH / width, COVER_HEIGHT / height);
  const context = canvas.getContext('2d')!;
  context.drawImage(source, (COVER_WIDTH - width * scale) / 2, (COVER_HEIGHT - height * scale) / 2,
    width * scale, height * scale);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  if (!blob) throw new Error('Could not prepare the cover.');
  return new File([blob], 'cover.jpg', { type: 'image/jpeg' });
}

function usePreview(file?: File) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const next = file && URL.createObjectURL(file);
    setUrl(next);
    return () => {
      if (next) URL.revokeObjectURL(next);
    };
  }, [file]);
  return url;
}

type OwnProps = {
  mode?: 'upload' | 'watch';
  first?: string;
  onClose: NoneToVoidFunction;
};

function ReelStudio({ mode, first, onClose }: OwnProps) {
  const [video, setVideo] = useState<File>();
  const [cover, setCover] = useState<File>();
  const [caption, setCaption] = useState('');
  const [tags, setTags] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [status, setStatus] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const playerRef = useRef<HTMLVideoElement>();
  const activeRef = useRef(false);
  const hiddenRef = useRef(false);
  const [published, setPublished] = useState(false);

  useEffect(() => {
    if (!published) return undefined;
    const timer = window.setTimeout(() => setPublished(false), 2000);
    return () => window.clearTimeout(timer);
  }, [published]);

  function fail(message: string) {
    setStatus(message);
    if (hiddenRef.current) getActions().showNotification({ message });
  }
  const preview = usePreview(video);
  const poster = usePreview(cover);

  async function chooseCover(file?: File) {
    try {
      const image = file ? await createImageBitmap(file) : undefined;
      try {
        setCover(await makeCover(image || playerRef.current!));
        setStatus('');
      } finally {
        image?.close();
      }
    } catch {
      setStatus('Could not read the cover. Try a different image or frame.');
    }
  }

  async function upload() {
    if (!video || !playerRef.current || activeRef.current) return;
    const names = tags.split(/[,\s]+/).filter(Boolean);
    const description = [caption.trim(), ...names.map((name) => name.startsWith('#') ? name : '#' + name)]
      .filter(Boolean).join(' ');
    if (names.some((name) => !/^#?[\p{L}\p{M}\p{N}_]+$/u.test(name)) || description.length > MAX_CAPTION) {
      setStatus('Use letters, numbers or underscores in tags. Keep caption and tags under 900 characters.');
      return;
    }
    activeRef.current = true;
    hiddenRef.current = false;
    setPublished(false);
    setIsBusy(true);
    playerRef.current.pause();
    try {
      setStatus('Preparing cover…');
      const image = cover || await makeCover(playerRef.current);
      setStatus('Verifying account...');
      const config = await fetch(API + '/auth', { credentials: 'omit', referrerPolicy: 'no-referrer' })
        .catch(() => undefined);
      if (!config?.ok) {
        fail('Reels service unavailable. Your video has not been sent.');
        return;
      }
      const { main } = await config.json();
      const account = await callApi('getChatByUsername', 'REELS_Rbot');
      if (!account?.chat || account.user?.type !== 'userTypeBot') throw new Error();
      const identity = { peer: account.chat, bot: account.user };
      const session = main
        ? await callApi('requestMainWebView', identity)
        : await callApi('requestWebView', {
          ...identity, url: 'https://kiwigramm.vercel.app/', isFromBotMenu: true,
        });
      const proof = session?.url && new URLSearchParams(new URL(session.url).hash.slice(1)).get('tgWebAppData');
      if (!proof) {
        fail('Telegram verification unavailable. Your video has not been sent.');
        return;
      }
      const form = new FormData();
      form.append('auth', proof);
      form.append('caption', description);
      form.append('cover', image, 'cover.jpg');
      form.append('video', video, 'reel.mp4');
      setStatus('Uploading reel...');
      const response = await fetch(API + (anonymous ? '?identity=anonymous' : '?identity=public'), {
        method: 'POST', body: form, credentials: 'omit', referrerPolicy: 'no-referrer',
      });
      if (response.status === 403) {
        fail('Uploads are disabled for this account.');
        return;
      }
      if (response.status === 401) {
        fail('Account verification failed. Try again.');
        return;
      }
      if (response.status === 429) {
        fail('Upload limit reached. Try again later.');
        return;
      }
      if (response.status !== 201) {
        fail('Could not publish reel (HTTP ' + response.status + '). Check your uploads before retrying.');
        return;
      }
      setVideo(undefined);
      setCover(undefined);
      setCaption('');
      setTags('');
      setAnonymous(false);
      setStatus('');
      onClose();
      setPublished(true);
    } catch {
      fail('Upload failed. Please try again later.');
    } finally {
      activeRef.current = false;
      setIsBusy(false);
    }
  }

  const banner = published && (
    <Portal>
      <div className="KiwiPublishBanner" role="status">
        <div>
          <strong>Reel uploaded successfully</strong>
          <span>Your reel is now live.</span>
        </div>
        <button type="button" aria-label="Dismiss" onClick={() => setPublished(false)}>×</button>
      </div>
    </Portal>
  );

  return (
    <>
      {banner}
      {mode === 'watch' ? (
        <ReelPlayer key={first || 'feed'} api={API} first={first} onClose={onClose} />
      ) : (
        <Modal
          isOpen={Boolean(mode)}
          onClose={() => {
            hiddenRef.current = activeRef.current;
            if (!activeRef.current) setStatus('');
            onClose();
          }}
          hasCloseButton
          title="New reel"
          className="KiwiReelModal"
        >
          <div className="KiwiReelBody">
            {preview && (
              <video
                className="ReelVideo"
                ref={playerRef}
                src={preview}
                controls
                playsInline
                preload="auto"
                onCanPlay={() => setIsReady(true)}
                onError={() => setStatus('Unsupported video format.')}
              />
            )}
            <label className="ReelPicker">
              {video ? 'Change video' : 'Choose MP4 video · up to 2 GB'}
              <input
                className="ReelFile"
                type="file"
                accept="video/mp4"
                disabled={isBusy}
                onChange={(event) => {
                  const input = event.currentTarget;
                  const file = input.files?.[0];
                  input.value = '';
                  if (!file) return;
                  if (file.type !== 'video/mp4' || !file.size || file.size > MAX_BYTES) {
                    setStatus('Choose a valid MP4 up to 2 GB.');
                    return;
                  }
                  setIsReady(false);
                  setVideo(file);
                  setCover(undefined);
                  setStatus('');
                }}
              />
            </label>
            {video && (
              <div className="KiwiCover">
                {poster && <img className="ReelCover" src={poster} alt="Selected cover" />}
                <button
                  type="button"
                  className="ReelButton"
                  disabled={!isReady || isBusy}
                  onClick={() => chooseCover()}
                >
                  Use current frame
                </button>
                <label className="ReelPicker">
                  Choose cover
                  <input
                    className="ReelFile"
                    type="file"
                    accept="image/*"
                    disabled={isBusy}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = '';
                      if (file) void chooseCover(file);
                    }}
                  />
                </label>
              </div>
            )}
            <textarea
              className="ReelField"
              aria-label="Caption"
              rows={3}
              placeholder="Write a caption…"
              value={caption}
              disabled={isBusy}
              maxLength={650}
              onInput={(event) => setCaption(event.currentTarget.value)}
            />
            <input
              className="ReelField"
              aria-label="Hashtags"
              placeholder="#hashtags"
              value={tags}
              disabled={isBusy}
              maxLength={220}
              onInput={(event) => setTags(event.currentTarget.value)}
            />
            <button
              className="ReelPrivacy"
              type="button"
              role="switch"
              aria-label="Anonymous"
              aria-checked={anonymous}
              disabled={isBusy}
              onClick={() => setAnonymous(!anonymous)}
            >
              <span>
                <strong>Anonymous</strong>
                <small>{anonymous ? 'Your name is hidden' : 'Your Telegram name is public'}</small>
              </span>
              <b>{anonymous ? 'ON' : 'OFF'}</b>
              <span className="ReelSwitch" aria-hidden="true" />
            </button>
            <small className="ReelNote">
              Reels are public. Moderators see your ID. Comments use your profile.
            </small>
            <button
              type="button"
              className="ReelButton primary"
              onClick={upload}
              disabled={!video || !isReady || isBusy}
            >
              {isBusy ? 'Publishing…' : 'Publish reel'}
            </button>
            {isBusy && <small>You can close this window. Keep this browser tab open.</small>}
            {status && <p className="ReelText" role="status">{status}</p>}
          </div>
        </Modal>
      )}
    </>
  );
}

export default memo(ReelStudio);
