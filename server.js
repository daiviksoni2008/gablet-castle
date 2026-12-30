import express from 'express';
import http from 'http';
import { Server } from 'socket.io';

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const rooms = new Map();
const ownerTimers = new Map();

const getResult = (board) => {
  const lines = [
    [0,1,2],[3,4,5],[6,7,8],[0,3,6],
    [1,4,7],[2,5,8],[0,4,8],[2,4,6],
  ];
  for (const line of lines) {
    const [a,b,c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c])
      return { winner: board[a], line };
  }
  return board.every(Boolean) ? { winner: 'draw', line: [] } : null;
};

const randomCode = () => String(Math.floor(10000 + Math.random() * 90000));
const playerFor = (room, playerId) =>
  room.players.player1?.id === playerId ? room.players.player1 :
  room.players.player2?.id === playerId ? room.players.player2 : null;

function publish(code) {
  io.to(code).emit('room:update', rooms.get(code));
}

io.on('connection', (socket) => {
  const playerId = socket.handshake.auth?.playerId;

  socket.on('room:create', ({ name }) => {
    let code;
    do code = randomCode(); while (rooms.has(code));
    const room = {
      roomCode: code, status: 'WAITING', ownerId: playerId, createdAt: Date.now(),
      players: { player1: { id: playerId, name: name.trim(), symbol: 'X', connected: true } },
      game: { board: Array(9).fill(null), currentTurn: 'X', winner: null, winningLine: [], round: 1, gameStatus: 'WAITING' },
      scores: { player1: 0, player2: 0, draws: 0, completedRounds: 0 },
      history: {},
    };
    rooms.set(code, room);
    socket.join(code);
    socket.emit('room:created', { code });
  });

  socket.on('room:join', ({ code, name }) => {
    const room = rooms.get(code);
    if (!room) return socket.emit('room:error', 'Room not found.');
    if (room.status === 'TERMINATED') return socket.emit('room:error', 'This room has been terminated.');
    if (room.status === 'PLAYING' || room.status === 'FINISHED')
      return socket.emit('room:error', 'This room is already in a game.');
    if (room.players.player1?.id === playerId) {
      socket.join(code); return publish(code);
    }
    if (room.players.player2?.id === playerId) {
      socket.join(code); return publish(code);
    }
    if (room.players.player2) return socket.emit('room:error', 'This room is full.');
    room.players.player2 = { id: playerId, name: name.trim(), symbol: 'O', connected: true };
    room.status = 'READY';
    socket.join(code);
    publish(code);
  });

  socket.on('room:rejoin', ({ code, name }) => {
    const room = rooms.get(code);
    if (!room) return socket.emit('room:error', 'Room not found.');
    const player = playerFor(room, playerId);
    if (!player) return socket.emit('room:error', 'This player is not a member of the room.');
    player.connected = true;
    player.name = name.trim() || player.name;
    socket.join(code);
    if (room.ownerId === playerId && ownerTimers.has(code)) {
      clearTimeout(ownerTimers.get(code)); ownerTimers.delete(code);
    }
    publish(code);
  });

  socket.on('game:start', ({ code }) => {
    const room = rooms.get(code);
    if (!room || room.ownerId !== playerId) return;
    if (!room.players.player2) return socket.emit('room:error', 'Waiting for an opponent.');
    room.status = 'PLAYING';
    room.game.gameStatus = 'PLAYING';
    room.game.board = Array(9).fill(null);
    room.game.winner = null;
    room.game.winningLine = [];
    publish(code);
  });

  socket.on('game:move', ({ code, index }) => {
    const room = rooms.get(code);
    if (!room || room.status !== 'PLAYING') return;
    const player = playerFor(room, playerId);
    if (!player || player.symbol !== room.game.currentTurn) return;
    if (!Number.isInteger(index) || index < 0 || index > 8 || room.game.board[index]) return;
    room.game.board[index] = player.symbol;
    const result = getResult(room.game.board);
    if (result) {
      room.status = 'FINISHED';
      room.game.gameStatus = 'FINISHED';
      room.game.winner = result.winner;
      room.game.winningLine = result.line;
      room.scores.completedRounds++;
      if (result.winner === 'draw') room.scores.draws++;
      else if (result.winner === 'X') room.scores.player1++;
      else room.scores.player2++;
      const winnerName = result.winner === 'draw' ? 'Draw'
        : result.winner === 'X' ? room.players.player1.name : room.players.player2.name;
      room.history[`round_${room.scores.completedRounds}`] = {
        round: room.game.round, winner: winnerName,
        result: result.winner === 'draw' ? 'DRAW' : `${winnerName} won`,
        timestamp: Date.now(),
      };
    } else {
      room.game.currentTurn = room.game.currentTurn === 'X' ? 'O' : 'X';
    }
    publish(code);
  });

  socket.on('game:again', ({ code }) => {
    const room = rooms.get(code);
    if (!room || room.ownerId !== playerId || room.status !== 'FINISHED') return;
    room.game.round++;
    room.status = 'PLAYING';
    room.game.gameStatus = 'PLAYING';
    room.game.board = Array(9).fill(null);
    room.game.winner = null;
    room.game.winningLine = [];
    room.game.currentTurn = room.game.round % 2 === 0 ? 'O' : 'X';
    publish(code);
  });

  socket.on('room:terminate', ({ code }) => {
    const room = rooms.get(code);
    if (!room || room.ownerId !== playerId) return;
    room.status = 'TERMINATED';
    room.game.gameStatus = 'TERMINATED';
    publish(code);
  });

  socket.on('disconnect', () => {
    for (const [code, room] of rooms) {
      const player = playerFor(room, playerId);
      if (!player) continue;
      player.connected = false;
      publish(code);
      if (room.ownerId === playerId && !ownerTimers.has(code)) {
        const timer = setTimeout(() => {
          const current = rooms.get(code);
          if (current && current.ownerId === playerId) {
            current.status = 'TERMINATED';
            current.game.gameStatus = 'TERMINATED';
            publish(code);
            rooms.delete(code);
          }
          ownerTimers.delete(code);
        }, 30000);
        ownerTimers.set(code, timer);
      }
    }
  });
});

const port = Number(process.env.PORT) || 3001;
server.listen(port, '0.0.0.0', () => console.log(`Tic Tac Toe Arena server: http://localhost:${port}`));
