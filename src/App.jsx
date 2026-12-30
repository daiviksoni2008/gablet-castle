import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Copy, Share2, Users, Volume2, VolumeX, Trophy, RotateCcw,
  LogOut, Lock, CheckCircle2, Wifi, WifiOff,
} from 'lucide-react';

const savedName = () => localStorage.getItem('arena-name') || '';

function getPlayerId() {
  const saved = localStorage.getItem('arena-player-id');
  if (saved) return saved;
  const generated = typeof crypto?.randomUUID === 'function'
    ? crypto.randomUUID()
    : `player_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  localStorage.setItem('arena-player-id', generated);
  return generated;
}

function playTone(type = 'click', muted = false) {
  if (muted) return;
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  const context = new AudioContext();
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const frequencies = { click: 320, X: 480, O: 620, join: 760, win: 880, lose: 180, draw: 420 };
  oscillator.frequency.value = frequencies[type] || frequencies.click;
  oscillator.type = type === 'win' ? 'triangle' : 'sine';
  gain.gain.setValueAtTime(0.07, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.18);
  oscillator.connect(gain); gain.connect(context.destination);
  oscillator.start(); oscillator.stop(context.currentTime + 0.18);
}

function Logo() {
  return (
    <div className="logo-mark" aria-label="Gablet Castle">
      <span>X</span><span className="logo-o">O</span><span>X</span>
      <span className="logo-o">O</span><span>X</span><span className="logo-o">O</span>
    </div>
  );
}

export default function App() {
  const [uid, setUid] = useState(getPlayerId);
  const [name, setName] = useState(savedName);
  const [nameError, setNameError] = useState('');
  const [view, setView] = useState('home');
  const [joinCode, setJoinCode] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [room, setRoom] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [muted, setMuted] = useState(localStorage.getItem('arena-muted') === 'true');
  const [confirm, setConfirm] = useState(false);
  const socketRef = useRef(null);

  useEffect(() => {
    localStorage.setItem('arena-player-id', uid);
    const socketUrl = import.meta.env.VITE_SOCKET_URL?.trim();
    if (import.meta.env.PROD && !socketUrl) {
      setError('Multiplayer server URL is missing. Set VITE_SOCKET_URL in Vercel to your deployed Socket.IO server, then redeploy.');
      return;
    }

    const socket = io(socketUrl || undefined, {
      auth: { playerId: uid },
    });
    socketRef.current = socket;
    socket.on('room:created', ({ code }) => {
      setLoading(false);
      enterRoom(code);
    });
    socket.on('room:update', (value) => {
      setLoading(false);
      setRoom(value);
      if (value?.status === 'TERMINATED') setView('closed');
      else if (value?.status === 'PLAYING' || value?.status === 'FINISHED') setView('game');
      else setView('lobby');
    });
    socket.on('room:error', (message) => {
      setLoading(false);
      setError(message);
    });
    const savedRoom = localStorage.getItem('arena-room');
    const savedName = localStorage.getItem('arena-name');
    socket.on('connect', () => {
      setSocketConnected(true);
      setLoading(false);
      setError('');
      if (savedRoom && savedName) {
        setName(savedName);
        enterRoom(savedRoom);
      }
    });
    socket.on('disconnect', (reason) => {
      setSocketConnected(false);
      setLoading(false);
      if (reason !== 'io client disconnect') {
        setError('Connection to the multiplayer server was lost. Reconnecting…');
      }
    });
    socket.on('connect_error', () => {
      setSocketConnected(false);
      setLoading(false);
      setError('Cannot reach the multiplayer server. Check that it is running and that VITE_SOCKET_URL in Vercel is its public HTTPS URL.');
    });
    return () => socket.disconnect();
  }, [uid]);

  function validateName() {
    const clean = name.trim();
    if (!clean) return setNameError('Please enter your name.');
    if (clean.length < 2) return setNameError('Name must be at least 2 characters.');
    if (clean.length > 15) return setNameError('Name must be 15 characters or fewer.');
    setNameError('');
    localStorage.setItem('arena-name', clean);
    setName(clean);
    return clean;
  }

  function enterRoom(code) {
    setRoomCode(code);
    localStorage.setItem('arena-room', code);
    socketRef.current?.emit('room:rejoin', { code, name });
  }

  async function handleCreate() {
    const clean = validateName();
    if (!clean || !uid) return;
    if (!socketRef.current?.connected) {
      setError('Not connected to the multiplayer server yet.');
      return;
    }
    setLoading(true); setError('');
    socketRef.current.emit('room:create', { name: clean });
    playTone('join', muted);
  }

  async function handleJoin() {
    const clean = validateName();
    if (!clean || !uid) return;
    if (!/^\d{5}$/.test(joinCode)) {
      setError('Room code must be exactly 5 digits.');
      return;
    }
    if (!socketRef.current?.connected) {
      setError('Not connected to the multiplayer server yet.');
      return;
    }
    setLoading(true); setError('');
    socketRef.current.emit('room:join', { code: joinCode, name: clean });
    setRoomCode(joinCode);
    localStorage.setItem('arena-room', joinCode);
    playTone('join', muted);
  }

  function copyCode() {
    navigator.clipboard?.writeText(roomCode);
    playTone('click', muted);
  }

  async function shareInvite() {
    const text = `Join my Gablet Castle room: ${roomCode}`;
    if (navigator.share) await navigator.share({ title: 'Gablet Castle', text });
    else copyCode();
  }

  async function handleStart() {
    socketRef.current?.emit('game:start', { code: roomCode });
  }

  async function handleMove(index) {
    if (!room) return;
    const me = room.players.player1?.id === uid ? room.players.player1 : room.players.player2?.id === uid ? room.players.player2 : null;
    if (!me || me.symbol !== room.game.currentTurn) return;
    socketRef.current?.emit('game:move', { code: roomCode, index });
  }

  async function handleTerminate() {
    socketRef.current?.emit('room:terminate', { code: roomCode });
    setConfirm(false);
  }

  function leaveRoom() {
    localStorage.removeItem('arena-room');
    setRoom(null); setRoomCode(''); setView('home');
  }

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    localStorage.setItem('arena-muted', String(next));
  };

  return (
    <div className="app-shell">
      <div className="floating-bg" aria-hidden="true">
        {[...Array(12)].map((_, i) => <span key={i} className={i % 2 ? 'bg-o' : 'bg-x'}>{i % 2 ? 'O' : 'X'}</span>)}
      </div>
      <header className="navbar">
        <button className="brand" onClick={leaveRoom} aria-label="Go home">
          <Logo /><span>GABLET <b>CASTLE</b></span>
        </button>
        <button className="icon-button" onClick={toggleMute} aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}>
          {muted ? <VolumeX /> : <Volume2 />}
        </button>
      </header>

      <main>
        <AnimatePresence mode="wait">
          {view === 'home' && (
            <motion.div className="home-grid" key="home" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <section className="hero">
                <div className={`online-pill ${socketConnected ? '' : 'offline'}`}>
                  <i /> {socketConnected ? 'Multiplayer server connected' : 'Multiplayer server offline'}
                </div>
                <Logo />
                <h1>GABLET <span>CASTLE</span></h1>
                <p>Play with your friends anywhere, anytime.</p>
              </section>
              <section className="glass-card home-card">
                <label htmlFor="name">Enter Your Name</label>
                <input id="name" className={nameError ? 'input-error' : ''} value={name} maxLength={15}
                  onChange={(e) => setName(e.target.value)} placeholder="Your name" />
                {nameError && <div className="field-error">{nameError}</div>}

                {view === 'home' && joinCode === '' ? (
                  <>
                    <button className="primary-button" onClick={handleCreate} disabled={loading || !socketConnected}>
                      {loading ? <span className="spinner" /> : <Users />} CREATE ROOM
                    </button>
                    <button className="secondary-button" onClick={() => setJoinCode(' ')}>JOIN ROOM</button>
                  </>
                ) : (
                  <>
                    <label htmlFor="code">Room Code</label>
                    <input id="code" className="code-input" value={joinCode.trim()} inputMode="numeric" maxLength={5}
                      onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 5))}
                      placeholder="12345" />
                    <button className="primary-button" onClick={handleJoin} disabled={loading || !socketConnected}>
                      JOIN ROOM
                    </button>
                    <button className="text-button" onClick={() => { setJoinCode(''); setError(''); }}>Back</button>
                  </>
                )}
                {error && <div className="error-banner">{error}</div>}
              </section>
              <HowToPlay />
            </motion.div>
          )}

          {view === 'lobby' && room && (
            <Lobby room={room} roomCode={roomCode} uid={uid} muted={muted}
              copyCode={copyCode} shareInvite={shareInvite} startGame={handleStart}
              terminate={() => setConfirm(true)} error={error} />
          )}

          {view === 'game' && room && (
            <Game room={room} roomCode={roomCode} uid={uid} muted={muted}
              onMove={handleMove} onAgain={() => socketRef.current?.emit('game:again', { code: roomCode })}
              terminate={() => setConfirm(true)} leaveRoom={leaveRoom} />
          )}

          {view === 'closed' && (
            <motion.section className="closed-screen" key="closed" initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
              <div className="closed-icon"><Lock /></div>
              <h1>ROOM TERMINATED</h1>
              <p>The room owner has ended this game.</p>
              <button className="primary-button" onClick={leaveRoom}>RETURN TO HOME</button>
            </motion.section>
          )}
        </AnimatePresence>
      </main>

      {confirm && (
        <div className="modal-backdrop">
          <motion.div className="glass-card modal" initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
            <h2>Terminate this room?</h2>
            <p>Are you sure you want to end the match for both players?</p>
            <div className="modal-actions">
              <button className="secondary-button" onClick={() => setConfirm(false)}>CANCEL</button>
              <button className="danger-button" onClick={handleTerminate}>TERMINATE</button>
            </div>
          </motion.div>
        </div>
      )}
      <footer className="site-footer">
        <span>Created by <strong>Davik Soni</strong></span>
        <span className="footer-game">Gablet Castle</span>
      </footer>
    </div>
  );
}

function HowToPlay() {
  return (
    <section className="how-card glass-card">
      <h2>How to Play</h2>
      <div className="steps">
        <div><b>1</b><span>Create or join a room</span></div>
        <div><b>2</b><span>Share the 5-digit code</span></div>
        <div><b>3</b><span>Line up three symbols</span></div>
      </div>
    </section>
  );
}

function Lobby({ room, roomCode, uid, copyCode, shareInvite, startGame, terminate, error }) {
  const owner = room.ownerId === uid;
  const p1 = room.players?.player1;
  const p2 = room.players?.player2;
  return (
    <motion.section className="lobby" key="lobby" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="room-code-card glass-card">
        <span>ROOM CODE</span><strong>{roomCode}</strong>
        <div>
          <button onClick={copyCode}><Copy /> Copy Code</button>
          <button onClick={shareInvite}><Share2 /> Share Invite</button>
        </div>
      </div>
      <h1>Battle Lobby</h1>
      <div className="player-grid">
        <PlayerCard player={p1} owner={room.ownerId === p1?.id} />
        {p2 ? <PlayerCard player={p2} /> : <div className="player-card glass-card waiting-card"><div className="pulse-ring">O</div><h3>Waiting for opponent</h3></div>}
      </div>
      {p2 && <div className="connected-message"><CheckCircle2 /> Opponent connected!</div>}
      {owner ? (
        <div className="lobby-actions">
          <button className="primary-button" disabled={!p2} onClick={startGame}>START GAME</button>
          <button className="danger-outline" onClick={terminate}><LogOut /> TERMINATE ROOM</button>
        </div>
      ) : <p className="owner-wait">Waiting for the room owner to start</p>}
      {error && <div className="error-banner">{error}</div>}
    </motion.section>
  );
}

function PlayerCard({ player, owner = false }) {
  if (!player) return null;
  return (
    <motion.div className="player-card glass-card" initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
      <div className={`symbol-avatar ${player.symbol.toLowerCase()}`}>{player.symbol}</div>
      <h3>{player.name}</h3>
      {owner && <span className="owner-badge">ROOM OWNER</span>}
      <span className={player.connected === false ? 'status offline' : 'status'}>{player.connected === false ? <WifiOff /> : <Wifi />} {player.connected === false ? 'Disconnected' : 'Connected'}</span>
    </motion.div>
  );
}

function Game({ room, roomCode, uid, onMove, onAgain, terminate, leaveRoom }) {
  const p1 = room.players?.player1;
  const p2 = room.players?.player2;
  const me = p1?.id === uid ? p1 : p2;
  const owner = room.ownerId === uid;
  const finished = room.status === 'FINISHED' || room.game.gameStatus === 'FINISHED';
  const board = room.game.board || Array(9).fill(null);
  const history = Object.values(room.history || {}).sort((a, b) => b.timestamp - a.timestamp);
  let outcome = null;
  if (finished) outcome = room.game.winner === 'draw' ? 'draw' : room.game.winner === me?.symbol ? 'win' : 'lose';

  return (
    <motion.section className="game-layout" key="game" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      {finished && <div className="winner-effects" aria-hidden="true">{[...Array(18)].map((_, i) => <i key={i} />)}</div>}
      <div className="game-main">
        {finished ? (
          <ResultScreen outcome={outcome} me={me} p1={p1} p2={p2} scores={room.scores} owner={owner}
            onAgain={onAgain} roomCode={roomCode} />
        ) : (
          <>
            <div className="players-turn">
              {[p1, p2].map((p) => p && (
                <div key={p.id} className={`turn-card ${room.game.currentTurn === p.symbol ? 'active' : ''}`}>
                  <span className={`mini-symbol ${p.symbol.toLowerCase()}`}>
                  {p.symbol}</span>
                  <div><small>PLAYER {p.symbol}</small><strong>{p.name}</strong></div>
                </div>
              ))}
            </div>
            <div className="turn-banner"><span>Current Turn</span><strong>{room.game.currentTurn === 'X' ? p1?.name : p2?.name}</strong></div>
            <div className="game-board" role="grid" aria-label="Tic Tac Toe board">
              {board.map((cell, index) => (
                <button key={index} className={`game-cell ${cell ? `filled ${cell.toLowerCase()}` : ''} ${room.game.winningLine?.includes(index) ? 'winning' : ''}`}
                  onClick={() => onMove(index)} disabled={Boolean(cell) || room.game.currentTurn !== me?.symbol} aria-label={`Cell ${index + 1}`}>
                  {cell && <motion.span initial={{ scale: 0, rotate: -90 }} animate={{ scale: 1, rotate: 0 }}>{cell}</motion.span>}
                </button>
              ))}
            </div>
            <button className="danger-outline game-terminate" onClick={terminate}><LogOut /> Terminate Room</button>
          </>
        )}
      </div>
      <aside className="score-panel glass-card">
        <h2>Scoreboard</h2>
        <div className="score-row"><span>{p1?.name} (X)</span><strong>{room.scores?.player1 || 0}</strong></div>
        <div className="score-row"><span>{p2?.name} (O)</span><strong>{room.scores?.player2 || 0}</strong></div>
        <div className="score-row"><span>Draws</span><strong>{room.scores?.draws || 0}</strong></div>
        <div className="score-row total"><span>Rounds</span><strong>{room.scores?.completedRounds || 0}</strong></div>
        {history.length > 0 && <div className="history"><h3>Match History</h3>{history.map((item, i) => (
          <div key={i}><span>Round {item.round}</span><b>{item.result}</b></div>
        ))}</div>}
      </aside>
    </motion.section>
  );
}

function ResultScreen({ outcome, me, p1, p2, scores, owner, onAgain }) {
  const data = outcome === 'win'
    ? { title: 'YOU WON!', line: 'Congratulations!', tone: 'win' }
    : outcome === 'lose'
      ? { title: 'YOU LOST!', line: `Better luck next round, ${me?.name}!`, tone: 'lose' }
      : { title: "IT'S A DRAW!", line: 'A perfectly balanced match.', tone: 'draw' };
  return (
    <motion.div className={`result-screen ${outcome}`} initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
      <div className="trophy"><Trophy /></div>
      <h1>{data.title}</h1>
      <p>{data.line}</p>
      <div className="final-score">
        <span>{p1?.name}<b>{scores?.player1 || 0}</b></span>
        <span>{p2?.name}<b>{scores?.player2 || 0}</b></span>
      </div>
      {owner ? (
        <button className="primary-button" onClick={onAgain}><RotateCcw /> PLAY AGAIN</button>
      ) : (
        <div className="waiting-owner">Waiting for owner to start the next round...</div>
      )}
    </motion.div>
  );
}
