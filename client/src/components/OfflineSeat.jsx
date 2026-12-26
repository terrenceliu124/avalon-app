import React, { useState } from 'react';

export default function OfflineSeat({player, roomCode, socket, lobby = false}) {
  const [action,setAction] = useState('');
  const [code,setCode] = useState('');
  const [pending,setPending] = useState(false);
  const [error,setError] = useState('');
  const removing = action === 'remove';
  function submit() {
    if (pending || !socket.connected) return;
    setPending(true);
    socket.timeout(5000).emit(removing ? 'kick_offline_player' : 'approve_seat', {
      roomCode, targetPlayerName:player.name, targetId:player.id, code,
    }, (timeout, reply) => {
      setPending(false);
      setError(timeout ? 'Check the room before trying again.' : reply?.error || '');
    });
  }
  return (
    <div style={{flexBasis:'100%',width:'100%',marginTop:6}}>
      {!action ? <>
        <button className="btn btn-ghost" onClick={()=>setAction('verify')}>Verify player</button>
        {lobby && <button className="btn btn-ghost" onClick={()=>setAction('remove')}>Remove player</button>}
      </> : <>
        {removing ? <p>Remove {player.name} from the lobby? Their saved seat will expire. They can join again.</p> : <>
          <p>Ask {player.name} to join with the same name and room code. Only use the number shown on their own device.</p>
          <input className="input" aria-label="Recovery code" inputMode="numeric" placeholder="6-digit code"
            autoComplete="off" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,''))} />
        </>}
        {error && <p role="alert">{error}</p>}
        <button className={removing?'btn btn-danger':'btn btn-primary'}
          disabled={pending || (!removing && code.length !== 6)} onClick={submit}>
          {removing?'Confirm removal':'Restore seat'}
        </button>
        <button className="btn btn-ghost" disabled={pending} onClick={()=>{setAction('');setCode('');setError('');}}>Cancel</button>
      </>}
    </div>
  );
}
