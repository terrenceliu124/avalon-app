import React, { useEffect, useState } from 'react';

export default function RoomInviteLink({ roomCode }) {
  const [status, setStatus] = useState(null);
  const invite = new URL('/', window.location.origin);
  invite.searchParams.set('room', roomCode);
  const link = invite.href;

  useEffect(() => {
    if (status !== 'copied') return;
    const timeout = setTimeout(() => setStatus(null), 2000);
    return () => clearTimeout(timeout);
  }, [status]);

  async function shareRoom() {
    const shareData = { title: 'Join my Avalon game', url: link };
    try {
      if (navigator.share && (!navigator.canShare || navigator.canShare(shareData))) {
        await navigator.share(shareData);
        return;
      }
    } catch (error) {
      if (error.name === 'AbortError') return;
    }

    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(link);
        setStatus('copied');
        return;
      }
    } catch {
      // Some in-app browsers expose the clipboard but reject writes.
    }
    setStatus('manual');
  }

  return (
    <>
      <button type="button" className="btn btn-ghost" onClick={shareRoom}>
        {status === 'copied' ? 'Link Copied!' : 'Share Room Link'}
      </button>
      {status === 'manual' && (
        <label>
          Room invite link
          <input className="input" readOnly value={link} onFocus={event => event.currentTarget.select()} />
        </label>
      )}
    </>
  );
}
