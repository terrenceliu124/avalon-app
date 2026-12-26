import React, { useState, useRef, useEffect } from 'react';
import { useGame } from '../context/GameContext';
import MissionTrack from '../components/MissionTrack';
import { PAGE_BACKGROUND, cardTexturedStyle } from '../assets';

function buildCeremonySteps(selectedRoles) {
  const hasOberon = selectedRoles.includes('Oberon');
  const hasPercival = selectedRoles.includes('Percival');
  const hasMorgana = selectedRoles.includes('Morgana');
  const hasMordred = selectedRoles.includes('Mordred');

  const openKey = hasOberon ? 'excl-oberon' : 'std';
  // Oberon skips the Evil meeting but identifies to Merlin.
  const thumbsKey = hasMordred ? 'excl-mordred' : 'std';
  const percivalKey = hasMorgana ? 'with-morgana' : 'no-morgana';

  const steps = [
    {
      text: 'Ask everyone to close their eyes and put out their fists.',
      audioSrc: '/assets/audio/night/01-close-eyes.mp3',
    },
    {
      text: hasOberon
        ? 'Ask Minions of Mordred (excluding Oberon) to open their eyes and look around to know their allies.'
        : 'Ask Minions of Mordred to open their eyes and look around to know their allies.',
      audioSrc: `/assets/audio/night/02-minions-open-${openKey}.mp3`,
    },
    {
      text: 'Ask Minions of Mordred to close their eyes.',
      audioSrc: '/assets/audio/night/02b-minions-close.mp3',
    },
    {
      text: 'Ask all Evil players' + (hasMordred ? ' except Mordred' : '') +
        (hasOberon ? ', including Oberon,' : '') + ' to raise their thumbs so Merlin can see them.',
      audioSrc: `/assets/audio/night/03-minions-thumbs-${thumbsKey}.mp3`,
    },
    {
      text: 'Ask Merlin to open their eyes. The raised thumbs are Evil.',
      audioSrc: '/assets/audio/night/04-merlin-open.mp3',
    },
    {
      text: 'Ask Merlin to close their eyes. Ask Minions to lower their thumbs.',
      audioSrc: '/assets/audio/night/05-merlin-close.mp3',
    },
  ];

  if (hasPercival) {
    const who = hasMorgana ? 'Merlin and Morgana' : 'Merlin';
    steps.push(
      {
        text: `Ask ${who} to raise their thumbs.`,
        audioSrc: `/assets/audio/night/06-percival-thumbs-${percivalKey}.mp3`,
      },
      {
        text: 'Ask Percival to open their eyes. Find Merlin among the raised thumbs.',
        audioSrc: '/assets/audio/night/07-percival-open.mp3',
      },
      {
        text: `Ask Percival to close their eyes. Ask ${who} to lower their thumbs.`,
        audioSrc: `/assets/audio/night/08-percival-close-${percivalKey}.mp3`,
      },
    );
  }

  steps.push({
    text: 'Ask everyone to open their eyes. A new day has come.',
    audioSrc: '/assets/audio/night/09-wake-up.mp3',
  });

  return steps;
}

export default function NightPage() {
  const { socket, state, nightAudio } = useGame();
  const { room, player, roomCode } = state;

  const myPlayer = room.players.find(p => p.name === player?.name);
  const isHost = myPlayer?.isHost;

  const bgStyle = PAGE_BACKGROUND ? { backgroundImage: `url(${PAGE_BACKGROUND})` } : undefined;

  // Non-host: simple waiting screen
  if (!isHost) {
    return (
      <div className="page" style={bgStyle}>
        <div className="card" style={cardTexturedStyle}>
          <img
            src="/assets/backgrounds/nightCeremony.png"
            alt="Night Ceremony"
            style={{ width: '100%', borderRadius: 8, marginBottom: 12, display: 'block' }}
          />
          <h2>Night Phase</h2>
          <p className="waiting">Keep your eyes closed. The host conducts the night ceremony.</p>
        </div>
      </div>
    );
  }

  // Host view
  return <HostNightView socket={socket} room={room} roomCode={roomCode} bgStyle={bgStyle} nightAudio={nightAudio} />;
}

const INTERVAL_OPTIONS = [3000, 5000, 8000, 10000]; // ms
const REPEAT_OPTIONS   = [1, 2, 3];

function HostNightView({ socket, room, roomCode, bgStyle, nightAudio }) {
  const steps = buildCeremonySteps(room.selectedRoles || []);
  const total = steps.length;

  const saved = room.ceremony;
  const [playState, setPlayState] = useState(saved ? (saved.done ? 'done' : 'paused') : 'idle');
  const [stepIndex, setStepIndex] = useState(saved?.step ?? 0);
  const [intervalIdx, setIntervalIdx] = useState(saved?.intervalIdx ?? 0);
  const [repeatIdx, setRepeatIdx] = useState(saved?.repeatIdx ?? 0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const run = useRef(null);
  const hostAudio = useRef(null);

  function stopSequencer() {
    const active = run.current;
    if (!active) return;
    run.current = null;
    clearTimeout(active.timer);
    const audio = active.audio;
    audio.onpause = audio.onended = audio.onerror = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }

  function pauseSequencer() {
    if (!run.current) return;
    stopSequencer();
    setPlayState('paused');
  }

  function checkpoint(step, done = false) {
    if (socket.connected) socket.emit('night_checkpoint', { roomCode, step, intervalIdx, repeatIdx, done });
  }

  // Start from a user gesture. Replay the interrupted instruction in full so
  // no player misses the beginning of a spoken instruction.
  function startSequencer(first = 0) {
    stopSequencer();
    if (first >= total) {
      checkpoint(total - 1, true);
      setPlayState('done');
      return;
    }
    const audio = hostAudio.current ?? new Audio();
    hostAudio.current = audio;
    const active = { audio, timer: null };
    run.current = active;
    setPlayState('playing');

    function play(index, repeat) {
      if (run.current !== active) return;
      if (index >= total) {
        stopSequencer();
        checkpoint(total - 1, true);
        setPlayState('done');
        return;
      }
      setStepIndex(index);
      checkpoint(index);
      const clip = {};
      const current = () => run.current === active && active.clip === clip;
      active.clip = clip;
      const interrupted = () => {
        if (current()) pauseSequencer();
      };
      audio.onpause = () => {
        if (!audio.ended && audio.paused) interrupted();
      };
      audio.onerror = interrupted;
      audio.onended = () => {
        if (!current()) return;
        active.clip = null;
        clearTimeout(active.timer);
        const again = repeat + 1 < REPEAT_OPTIONS[repeatIdx];
        active.timer = setTimeout(() => play(again ? index : index + 1, again ? repeat + 1 : 0),
          again ? 500 : INTERVAL_OPTIONS[intervalIdx]);
      };
      audio.src = steps[index].audioSrc;
      // A stalled media request may never produce an error or an ended event.
      active.timer = setTimeout(interrupted, 30000);
      audio.play().catch(interrupted);
    }
    play(first, 0);
  }

  useEffect(() => {
    const primer = nightAudio.current;
    const start = requestAnimationFrame(() => {
      if (!saved && !document.hidden && primer?.roomCode === roomCode &&
          primer.gameNumber === (room.gameNumber ?? 0)) {
        hostAudio.current = primer.audio;
        nightAudio.current = null;
        startSequencer();
      }
    });
    const hide = () => { if (document.hidden) pauseSequencer(); };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', pauseSequencer);
    return () => {
      cancelAnimationFrame(start);
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', pauseSequencer);
      stopSequencer();
    };
  }, []);

  const progressPct = playState !== 'idle' ? ((stepIndex + 1) / total) * 100 : 0;

  return (
    <div className="page" style={bgStyle}>
      <div className="card" style={cardTexturedStyle}>
        <img
          src="/assets/backgrounds/nightCeremony.png"
          alt="Night Ceremony"
          style={{ width: '100%', borderRadius: 8, marginBottom: 12, display: 'block' }}
        />
        <h2>Night Ceremony</h2>

        {playState !== 'idle' && (
          <>
            <p style={{ fontSize: '0.85rem', color: '#888', marginBottom: 8 }}>
              Step {stepIndex + 1} of {total}
            </p>
            <div className="progress-bar" style={{ marginBottom: 16 }}>
              <div className="progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
          </>
        )}

        {playState === 'idle' && (
          <>
            <p style={{ color: '#b0b0c0', marginBottom: 12, fontSize: '0.95rem' }}>
              {steps[0].text}
            </p>

            <button
              className="btn btn-ghost"
              style={{ fontSize: '0.82rem', minHeight: 34, padding: '5px 12px', marginBottom: 8 }}
              onClick={() => setSettingsOpen(o => !o)}
            >
              {settingsOpen ? 'Hide Timing Settings ▲' : 'Timing Settings ▼'}
            </button>

            {settingsOpen && (
              <div style={{ marginBottom: 12, padding: '10px 4px' }}>

                {/* Interval slider */}
                <div style={{ marginBottom: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                    <span style={{ fontSize: '0.8rem', color: '#a89878' }}>Wait between clips</span>
                    <span style={{ fontSize: '0.8rem', color: '#c9a87a', fontWeight: 600 }}>
                      {INTERVAL_OPTIONS[intervalIdx] / 1000}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0} max={INTERVAL_OPTIONS.length - 1} step={1}
                    value={intervalIdx}
                    onChange={e => setIntervalIdx(Number(e.target.value))}
                    style={{ width: '100%', accentColor: '#c9a87a' }}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
                    {INTERVAL_OPTIONS.map((ms, i) => (
                      <span key={i} style={{
                        fontSize: '0.72rem',
                        color: i === intervalIdx ? '#c9a87a' : '#7a6a58',
                        fontWeight: i === intervalIdx ? 600 : 400,
                      }}>
                        {ms / 1000}s
                      </span>
                    ))}
                  </div>
                </div>

                {/* Repeat slider */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                    <span style={{ fontSize: '0.8rem', color: '#a89878' }}>Repeat each clip</span>
                    <span style={{ fontSize: '0.8rem', color: '#c9a87a', fontWeight: 600 }}>
                      {REPEAT_OPTIONS[repeatIdx]}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0} max={REPEAT_OPTIONS.length - 1} step={1}
                    value={repeatIdx}
                    onChange={e => setRepeatIdx(Number(e.target.value))}
                    style={{ width: '100%', accentColor: '#c9a87a' }}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
                    {REPEAT_OPTIONS.map((n, i) => (
                      <span key={i} style={{
                        fontSize: '0.72rem',
                        color: i === repeatIdx ? '#c9a87a' : '#7a6a58',
                        fontWeight: i === repeatIdx ? 600 : 400,
                      }}>
                        {n}×
                      </span>
                    ))}
                  </div>
                </div>

              </div>
            )}
          </>
        )}

        {(playState === 'playing' || playState === 'paused') && (
          <p style={{ fontSize: '1.05rem', lineHeight: 1.6, marginBottom: 16 }}>
            {steps[stepIndex].text}
          </p>
        )}

        {playState === 'done' && (
          <p style={{ color: '#7ec87e', fontSize: '1rem', marginBottom: 16 }}>
            Dawn approaches.
          </p>
        )}

        {playState === 'paused' && (
          <div>
            <p role="status">Paused. Resume to replay this instruction.</p>
            <button className="btn btn-primary" onClick={() => startSequencer(stepIndex)}>Resume ceremony</button>
            <button className="btn btn-ghost" onClick={() => startSequencer(stepIndex + 1)}>I read this aloud · Next</button>
          </div>
        )}

        <div className="btn-row" style={playState === 'paused' ? { marginTop: 10 } : undefined}>
          {playState === 'idle' && (
            <button className="btn btn-primary" onClick={() => startSequencer()}>
              Begin Ceremony
            </button>
          )}
          {playState === 'playing' && (
            <button className="btn btn-ghost" onClick={pauseSequencer}>Pause</button>
          )}
          {playState === 'paused' && (
            <button className="btn btn-ghost" onClick={() => {
              socket.emit('night_checkpoint', { roomCode, reset: true });
              setStepIndex(0);
              setPlayState('idle');
            }}>Reset ceremony</button>
          )}
          {playState === 'done' && (
            <button className="btn btn-ghost" onClick={() => startSequencer()}>
              Restart
            </button>
          )}
        </div>
      </div>

      {playState !== 'playing' && <div className="card" style={cardTexturedStyle}>
        <button
          className="btn btn-primary"
          onClick={() => socket.emit('advance_to_team_proposal', { roomCode })}
        >
          Begin the Day
        </button>
      </div>}
    </div>
  );
}
