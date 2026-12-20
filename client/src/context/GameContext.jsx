import React, { createContext, useContext, useEffect, useReducer, useRef } from 'react';
import socket from '../socket';
import { currentSeat, saveSeat, prepareRetry, clearSeat, forgetSeat } from '../seatStorage';

const initialState = {
  room: null,
  player: null,
  roomCode: null,
  nightVision: null,
  error: null,
  voteProgress: null,
  questProgress: null,
  voteResult: null,
  questResult: null,
  devMode: false,
  devWinner: null,
  reconnecting: !!currentSeat(),
  allRooms: null,
};

function reducer(state, action) {
  switch (action.type) {
    case 'ROOM_JOINED':
      return { ...initialState, devMode: state.devMode, room: action.room, player: action.player, roomCode: action.code, error: null, reconnecting: false };
    case 'ROOM_UPDATED':
      if (state.roomCode !== action.room.code || state.reconnecting) return state;
      return {
        ...state,
        room: action.room,
        // Clear transient fields when phase advances
        voteResult: null,
        questResult: null,
        voteProgress: null,
        questProgress: null,
      };
    case 'ROLE_ASSIGNED':
      return { ...state, player: action.player, nightVision: action.nightVision };
    case 'SET_ERROR':
      return { ...state, error: action.message };
    case 'CLEAR_ERROR':
      return { ...state, error: null };
    case 'VOTE_UPDATE':
      return { ...state, voteProgress: { voteCount: action.voteCount, totalPlayers: action.totalPlayers, notVoted: action.notVoted } };
    case 'QUEST_UPDATE':
      return { ...state, questProgress: { cardCount: action.cardCount, teamSize: action.teamSize, notPlayed: action.notPlayed } };
    case 'VOTE_RESULT':
      return { ...state, voteResult: { votes: action.votes, approved: action.approved, room: action.room } };
    case 'QUEST_RESULT':
      return { ...state, questResult: { fails: action.fails, questFailed: action.questFailed } };
    case 'SET_RECONNECTING':
      return { ...state, reconnecting: action.value };
    case 'SET_DEV_WINNER':
      return { ...state, devWinner: action.value };
    case 'SET_DEV_AUTHED':
      return { ...state, devMode: action.value, devWinner: null, allRooms: null };
    case 'SET_ALL_ROOMS':
      return { ...state, allRooms: action.rooms };
    case 'RESET':
      return { ...initialState, devMode: state.devMode, reconnecting: false, joinName:action.joinName, joinCode:action.joinCode };
    default:
      return state;
  }
}

export const GameContext = createContext(null);

export function GameProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const resumeHandler = useRef(null);

  useEffect(() => {
    let retryTimer;
    let syncing = false;
    function handleConnect() {
      restore(currentSeat());
    }
    function restore(seat) {
      if (!seat) return;
      if (!socket.connected) {
        dispatch({ type: 'SET_ERROR', message: 'Waiting for network. Please retry shortly.' });
        return;
      }
      dispatch({ type: 'SET_RECONNECTING', value: true });
      try {
        socket.emit('rejoin_room', prepareRetry(seat));
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => socket.io.engine?.close(), 8000);
      } catch {
        clearSeat();
        dispatch({ type: 'RESET' });
        dispatch({ type: 'SET_ERROR', message: 'Browser storage unavailable.' });
      }
    }
    resumeHandler.current = restore;

    function syncOnReturn() {
      if (document.hidden || !currentSeat() || syncing || retryTimer) return;
      if (!socket.connected) {
        socket.connect();
        return;
      }
      syncing = true;
      const { roomCode } = currentSeat();
      const id = socket.id;
      socket.timeout(5000).emit('sync_room', { roomCode }, (error, snapshot) => {
        syncing = false;
        if (!socket.connected || socket.id !== id || currentSeat()?.roomCode !== roomCode) return;
        if (error || !snapshot?.room) return socket.io.engine?.close();
        const { room, player, nightVision } = snapshot;
        if (room.phase === 'game_over') {
          const seat = currentSeat();
          forgetSeat({ ...seat, resumeToken: seat.backup });
        }
        dispatch({ type: 'ROOM_UPDATED', room });
        dispatch({ type: 'ROLE_ASSIGNED', player, nightVision });
      });
    }

    function stopRetry() {
      clearTimeout(retryTimer);
      retryTimer = null;
    }

    function goOffline() {
      if (currentSeat() && socket.connected) socket.io.engine?.close();
    }

    window.addEventListener('offline', goOffline);
    document.addEventListener('visibilitychange', syncOnReturn);
    window.addEventListener('online', syncOnReturn);
    window.addEventListener('pageshow', syncOnReturn);
    socket.on('connect', handleConnect);
    socket.on('disconnect', (reason) => {
      stopRetry();
      if (currentSeat()) dispatch({ type: 'SET_RECONNECTING', value: true });
      dispatch({ type: 'SET_DEV_AUTHED', value: false });
      console.log('[socket] disconnected:', reason);
    });
    socket.on('connect_error', (err) => {
      console.log('[socket] connect_error:', err.message);
    });
    socket.on('reconnect_attempt', (n) => {
      console.log('[socket] reconnect_attempt #', n);
    });
    socket.on('reconnect', (n) => {
      console.log('[socket] reconnected after', n, 'attempt(s)');
    });

    function receiveSeat(data) {
      stopRetry();
      const { player, room, rejoinToken } = data;
      if (saveSeat(data)) socket.emit('seat_saved', { roomCode: room.code, rejoinToken });
      dispatch({ type: 'ROOM_JOINED', code: room.code, player, room });
    }

    socket.on('room_created', receiveSeat);
    socket.on('room_joined', receiveSeat);
    socket.on('rejoined', receiveSeat);
    socket.on('session_replaced', () => {
      stopRetry();
      clearSeat();
      dispatch({ type: 'SET_DEV_AUTHED', value: false });
      dispatch({ type: 'RESET' });
      dispatch({ type: 'SET_ERROR', message: 'Your seat moved to another session.' });
    });
    socket.on('rejoin_failed', ({ active } = {}) => {
      stopRetry();
      const previous = currentSeat();
      clearSeat(!active);
      dispatch({ type: 'RESET', joinName:previous?.playerName, joinCode:previous?.roomCode });
      dispatch({ type: 'SET_ERROR', message: active
        ? 'This seat is active in another tab. Close it and retry in a moment.'
        : 'Room session expired. Please join again.' });
    });

    socket.on('room_updated', ({ room }) => {
      if (retryTimer) return;
      const seat = currentSeat();
      if (seat && seat.roomCode !== room.code) return;
      if (seat && room.phase === 'game_over') forgetSeat({ ...seat, resumeToken: seat.backup });
      dispatch({ type: 'ROOM_UPDATED', room });
    });

    socket.on('role_assigned', ({ player, nightVision }) => {
      dispatch({ type: 'ROLE_ASSIGNED', player, nightVision });
    });

    socket.on('vote_update', ({ voteCount, totalPlayers, notVoted }) => {
      dispatch({ type: 'VOTE_UPDATE', voteCount, totalPlayers, notVoted });
    });

    socket.on('quest_update', ({ cardCount, teamSize, notPlayed }) => {
      dispatch({ type: 'QUEST_UPDATE', cardCount, teamSize, notPlayed });
    });

    socket.on('vote_result', ({ votes, approved, room }) => {
      dispatch({ type: 'VOTE_RESULT', votes, approved, room });
    });

    socket.on('quest_result', ({ fails, questFailed }) => {
      dispatch({ type: 'QUEST_RESULT', fails, questFailed });
    });

    socket.on('all_rooms', ({ rooms }) => {
      dispatch({ type: 'SET_ALL_ROOMS', rooms });
    });

    socket.on('dev_auth_result', ({ success }) => {
      dispatch({ type: 'SET_DEV_AUTHED', value: success });
    });

    socket.on('error', ({ message }) => {
      dispatch({ type: 'SET_ERROR', message });
    });

    socket.connect();
    return () => {
      resumeHandler.current = null;
      stopRetry();
      window.removeEventListener('offline', goOffline);
      document.removeEventListener('visibilitychange', syncOnReturn);
      window.removeEventListener('online', syncOnReturn);
      window.removeEventListener('pageshow', syncOnReturn);
      socket.off('session_replaced');
      socket.off('connect', handleConnect);
      socket.off('disconnect');
      socket.off('connect_error');
      socket.off('reconnect_attempt');
      socket.off('reconnect');
      socket.off('room_created');
      socket.off('room_joined');
      socket.off('rejoined');
      socket.off('rejoin_failed');
      socket.off('room_updated');
      socket.off('role_assigned');
      socket.off('vote_update');
      socket.off('quest_update');
      socket.off('vote_result');
      socket.off('quest_result');
      socket.off('all_rooms');
      socket.off('dev_auth_result');
      socket.off('error');
      socket.disconnect();
    };
  }, []);

  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (state.roomCode) {
        url.searchParams.set('room', state.roomCode);
      } else {
        url.searchParams.delete('room');
      }
      window.history.replaceState(null, '', url.toString());
    } catch {
      // jsdom (tests) may throw on about:blank — silently ignore
    }
  }, [state.roomCode]);

  return (
    <GameContext.Provider value={{ state, dispatch, socket, resume: seat => resumeHandler.current?.(seat) }}>
      {children}
    </GameContext.Provider>
  );
}

export function useGame() {
  return useContext(GameContext);
}
