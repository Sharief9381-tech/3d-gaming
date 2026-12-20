const ROOM_PREFIX = 'emberdrop-v1-';

function makeRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

export class NetManager {
  constructor(callbacks) {
    this.cb = callbacks;
    this.peer = null;
    this.role = 'offline'; // 'offline' | 'host' | 'client'
    this.roomCode = '';
    this.connections = new Map(); // peerId -> DataConnection (host side)
    this.hostConn = null; // client side
    this.peers = new Map(); // peerId -> { id, name, skin }
    this.myId = 'local';
  }

  get isOnline() {
    return this.role !== 'offline';
  }

  get isHost() {
    return this.role === 'host';
  }

  getShareUrl() {
    const url = new URL(window.location.href);
    url.searchParams.set('room', this.roomCode);
    return url.toString();
  }

  hostRoom(name, skin) {
    this.leave();
    if (!window.Peer) {
      this.cb.onError?.('PeerJS failed to load. Check internet connection.');
      return;
    }
    this.roomCode = makeRoomCode();
    this.role = 'host';
    this.cb.onStatus?.('CONNECTING...');

    const peerId = ROOM_PREFIX + this.roomCode;
    this.peer = new window.Peer(peerId);

    this.peer.on('open', (id) => {
      this.myId = id;
      this.peers.clear();
      this.peers.set(id, { id, name, skin, isHost: true });
      this.cb.onStatus?.(`HOSTING ${this.roomCode}`);
      this.cb.onRoomReady?.(this.roomCode, this.getRoster());
    });

    this.peer.on('connection', (conn) => {
      conn.on('open', () => {
        this.connections.set(conn.peer, conn);
      });
      conn.on('data', (msg) => {
        if (!msg || typeof msg !== 'object') return;
        if (msg.t === 'join') {
          this.peers.set(conn.peer, { id: conn.peer, name: String(msg.name || 'PLAYER').slice(0, 16), skin: msg.skin || 'ember', isHost: false });
          this.broadcast({ t: 'roster', list: this.getRoster() });
          this.cb.onRoster?.(this.getRoster());
          return;
        }
        this.cb.onMessage?.(msg, conn.peer);
      });
      conn.on('close', () => {
        this.connections.delete(conn.peer);
        this.peers.delete(conn.peer);
        this.broadcast({ t: 'roster', list: this.getRoster() });
        this.cb.onRoster?.(this.getRoster());
        this.cb.onPeerLeave?.(conn.peer);
      });
    });

    this.peer.on('error', (err) => {
      const msg = err?.type === 'unavailable-id' ? 'Room code taken, try again.' : `Network error: ${err?.message || err?.type}`;
      this.leave(true);
      this.cb.onError?.(msg);
    });
  }

  joinRoom(code, name, skin) {
    this.leave();
    const clean = String(code || '').trim().toUpperCase();
    if (clean.length < 4) {
      this.cb.onError?.('Enter a valid room code.');
      return;
    }
    if (!window.Peer) {
      this.cb.onError?.('PeerJS failed to load. Check internet connection.');
      return;
    }
    this.roomCode = clean;
    this.role = 'client';
    this.cb.onStatus?.(`JOINING ${clean}...`);

    this.peer = new window.Peer();
    this.peer.on('open', (id) => {
      this.myId = id;
      const conn = this.peer.connect(ROOM_PREFIX + clean, { reliable: true });
      this.hostConn = conn;

      conn.on('open', () => {
        conn.send({ t: 'join', name, skin });
        this.cb.onStatus?.(`ONLINE · ${clean}`);
        this.cb.onRoomReady?.(clean, this.getRoster());
      });

      conn.on('data', (msg) => {
        if (!msg || typeof msg !== 'object') return;
        if (msg.t === 'roster') {
          this.peers.clear();
          for (const p of msg.list || []) this.peers.set(p.id, p);
          this.cb.onRoster?.(this.getRoster());
          return;
        }
        this.cb.onMessage?.(msg, 'host');
      });

      conn.on('close', () => {
        this.leave(true);
        this.cb.onError?.('Disconnected from host.');
      });

      conn.on('error', () => {
        this.leave(true);
        this.cb.onError?.('Could not connect to room.');
      });
    });

    this.peer.on('error', (err) => {
      const msg = err?.type === 'peer-unavailable' ? 'Room not found.' : `Network error: ${err?.message || err?.type}`;
      this.leave(true);
      this.cb.onError?.(msg);
    });
  }

  getRoster() {
    return Array.from(this.peers.values());
  }

  send(msg) {
    if (this.role === 'host') {
      this.broadcast(msg);
    } else if (this.role === 'client' && this.hostConn?.open) {
      this.hostConn.send(msg);
    }
  }

  broadcast(msg, exceptId = null) {
    if (this.role !== 'host') return;
    for (const [id, conn] of this.connections) {
      if (id === exceptId) continue;
      if (conn.open) conn.send(msg);
    }
  }

  sendTo(peerId, msg) {
    if (this.role !== 'host') return;
    const conn = this.connections.get(peerId);
    if (conn?.open) conn.send(msg);
  }

  leave(keepPanel = false) {
    for (const conn of this.connections.values()) {
      try { conn.close(); } catch {}
    }
    this.connections.clear();
    if (this.hostConn) {
      try { this.hostConn.close(); } catch {}
      this.hostConn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch {}
      this.peer = null;
    }
    this.peers.clear();
    this.role = 'offline';
    this.roomCode = '';
    this.myId = 'local';
    this.cb.onStatus?.('READY');
    if (!keepPanel) this.cb.onLeave?.();
  }
}