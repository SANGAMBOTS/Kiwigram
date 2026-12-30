import { memo, useEffect, useRef, useState } from '../../../lib/teact/teact';

import type { ApiChat, ApiMessage, ApiOnProgress } from '../../../api/types';
import { ApiMediaFormat, MAIN_THREAD_ID } from '../../../api/types';

import { getVideoMediaHash } from '../../../global/helpers';
import { callApi } from '../../../api/gramjs';

import useMedia from '../../../hooks/useMedia';

import Modal from '../../ui/Modal';

import './ReelStudio.scss';

const BOT = 'REELS_Rbot';
const MAX_BYTES = 2 ** 31;
const MAX_CAPTION = 900;
const COVER_WIDTH = 720;
const COVER_HEIGHT = 1280;
const WAIT_MS = 1500;
const RETRIES = 15;
const HISTORY_LIMIT = 20;

async function resolveBot() {
  const result = await callApi('getChatByUsername', BOT);
  if (!result?.chat || result.user?.type !== 'userTypeBot') throw new Error('Cannot reach the Reels bot.');
  return result.chat;
}

async function history(chat: ApiChat) {
  const response = await callApi('fetchMessages', { chat, threadId: MAIN_THREAD_ID, limit: HISTORY_LIMIT });
  if (!response) throw new Error('Cannot check bot messages.');
  return response.messages.filter((message) => !message.isOutgoing);
}

async function sendPart(chat: ApiChat, file: File, text: string, onProgress: ApiOnProgress) {
  const blobUrl = URL.createObjectURL(file);
  try {
    await callApi('sendMessage', {
      chat, text, attachment: {
        blobUrl, uniqueId: crypto.randomUUID(), filename: file.name, mimeType: file.type,
        size: file.size, shouldSendAsFile: true,
      },
    }, onProgress);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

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
  onClose: NoneToVoidFunction;
};

function ReelStudio({ mode, onClose }: OwnProps) {
  const [video, setVideo] = useState<File>();
  const [cover, setCover] = useState<File>();
  const [caption, setCaption] = useState('');
  const [tags, setTags] = useState('');
  const [status, setStatus] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [reel, setReel] = useState<ApiMessage>();
  const [cursor, setCursor] = useState('');
  const [isReady, setIsReady] = useState(false);
  const playerRef = useRef<HTMLVideoElement>();
  const activeRef = useRef(false);
  const preview = usePreview(video);
  const poster = usePreview(cover);
  const media = reel?.content.video || reel?.content.document;
  const hash = mode === 'watch' && media && getVideoMediaHash(media, 'full');
  const stream = useMedia(hash, false, ApiMediaFormat.Progressive);

  async function receive(chat: ApiChat, accepts: (message: ApiMessage) => boolean) {
    for (let attempt = 0; attempt < RETRIES; attempt++) {
      await new Promise((resolve) => {
        setTimeout(resolve, WAIT_MS);
      });
      const response = (await history(chat)).find(accepts);
      if (response) return response;
    }
    throw new Error('No confirmation yet. Check @REELS_Rbot before retrying.');
  }

  async function watch() {
    if (activeRef.current) return;
    activeRef.current = true;
    setIsBusy(true);
    setStatus('Getting a reel…');
    try {
      const chat = await resolveBot();
      const latest = (await history(chat))[0]?.id || 0;
      await callApi('sendMessage', { chat, text: cursor ? '/watch ' + cursor : '/watch' });
      const next = await receive(chat, (message) => message.id > latest
        && Boolean(message.content.text?.text.startsWith('#kiwiwatch ')));
      const marker = next.content.text!.text.split('\n')[0].slice('#kiwiwatch '.length);
      if (marker === 'end') {
        setCursor('');
        setStatus('No more approved reels. Check back later.');
      } else if (/^\d+$/.test(marker) && (next.content.document || next.content.video)) {
        setReel(next);
        setCursor(marker);
        setStatus('');
      } else {
        setStatus('Reel unavailable. Please try again.');
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Cannot load reel.');
    } finally {
      activeRef.current = false;
      setIsBusy(false);
    }
  }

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
    setIsBusy(true);
    playerRef.current.pause();
    try {
      setStatus('Preparing cover…');
      const image = cover || await makeCover(playerRef.current);
      const chat = await resolveBot();
      const key = crypto.randomUUID();
      const header = '#kiwireel ' + key;
      await sendPart(chat, image, header + ' cover', () => setStatus('Sending cover…'));
      await sendPart(chat, video, header + ' video\n' + description, (value) => {
        setStatus('Uploading video · ' + Math.round(value * 100) + '%');
      });
      setStatus('Waiting for both files…');
      const receipt = await receive(chat, (message) => {
        const text = message.content.text?.text;
        return Boolean(text?.endsWith('[upload ' + key + ']') && !text.startsWith('Saved '));
      });
      const text = receipt.content.text!.text;
      setStatus(text.split('[upload ')[0].trim());
      if (text.startsWith('Reel received')) {
        setVideo(undefined);
        setCover(undefined);
        setCaption('');
        setTags('');
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Upload failed. Check the bot chat.');
    } finally {
      activeRef.current = false;
      setIsBusy(false);
    }
  }

  return (
    <Modal
      isOpen={Boolean(mode)}
      onClose={() => {
        setStatus('');
        onClose();
      }}
      hasCloseButton
      title={mode === 'upload' ? 'New reel' : 'Watch Reels'}
      className="KiwiReelModal"
    >
      <div className="KiwiReelBody">
        {mode === 'upload' ? (
          <>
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
            <small className="ReelNote">
              Video and cover go to @REELS_Rbot and private storage for review. Channel admins can see them.
            </small>
            <button
              type="button"
              className="ReelButton primary"
              onClick={upload}
              disabled={!video || !isReady || isBusy}
            >
              Upload reel
            </button>
          </>
        ) : (
          <>
            {stream && (
              <video className="ReelVideo" key={stream} src={stream} controls playsInline autoPlay muted loop />
            )}
            {reel && <p className="ReelText">{reel.content.text?.text.split('\n').slice(1).join('\n')}</p>}
            <small className="ReelNote">
              Each request sends /watch to @REELS_Rbot. Videos appear in your Telegram bot chat.
            </small>
            <button type="button" className="ReelButton primary" disabled={isBusy} onClick={watch}>
              {cursor ? 'Next reel' : 'Play latest reel'}
            </button>
          </>
        )}
        {status && <p className="ReelText" role="status">{status}</p>}
      </div>
    </Modal>
  );
}

export default memo(ReelStudio);
