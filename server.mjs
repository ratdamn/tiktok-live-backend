import express from 'express';
import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';

const app = express();
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });
let liveConnection = null;
let activeUsername = '';
let isConnecting = false;

function sendToAll(packet) {
  const message = JSON.stringify(packet);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(message);
  }
}
function status(status, message) {
  sendToAll({ type: 'status', status, message, username: activeUsername });
}
function getUsername(input) {
  let value = String(input || '').trim();
  if (!value) return '';
  try {
    if (value.includes('tiktok.com/')) {
      const url = new URL(value.startsWith('http') ? value : `https://${value}`);
      value = url.pathname.split('/').filter(Boolean)[0] || '';
    }
  } catch {}
  return value.replace(/^@/, '').replace(/[/?#].*$/, '').trim();
}
function emitEvent(event, data) {
  sendToAll({ type: 'event', event, data: data ?? {} });
}

async function disconnectLive() {
  const old = liveConnection;
  liveConnection = null;
  activeUsername = '';
  isConnecting = false;
  if (old) {
    try { await old.disconnect(); } catch (error) { console.error('Disconnect:', error?.message || error); }
  }
  status('disconnected', 'Đã ngắt kết nối TikTok LIVE.');
}

async function connectLive(input) {
  const username = getUsername(input);
  if (!username) throw new Error('Thiếu TikTok username.');
  if (isConnecting) throw new Error('Backend đang kết nối, vui lòng đợi.');
  await disconnectLive();
  activeUsername = username;
  isConnecting = true;
  status('connecting', `Đang kết nối @${username}...`);

  const connection = new TikTokLiveConnection(username, {
  signApiKey: process.env.SIGN_API_KEY,
  processInitialData: false,
  enableExtendedGiftInfo: true
});
  liveConnection = connection;

  connection.on(WebcastEvent.FOLLOW, data => {
    emitEvent('follow', {
      username: data?.user?.uniqueId || data?.uniqueId || '',
      nickname: data?.user?.nickname || '',
      raw: data
    });
  });
  connection.on(WebcastEvent.LIKE, data => {
    emitEvent('like', {
      count: Number(data?.likeCount || 1),
      totalLikes: Number(data?.totalLikeCount || 0),
      username: data?.user?.uniqueId || data?.uniqueId || '',
      nickname: data?.user?.nickname || ''
    });
  });
  connection.on(WebcastEvent.GIFT, data => {
    // Ignore intermediate gift streak updates; send the completed gift once.
    if (data?.repeatEnd === 0 && Number(data?.giftType) === 1) return;
    emitEvent('gift', {
      giftName: data?.giftDetails?.giftName || data?.giftName || 'Gift',
      count: Number(data?.repeatCount || 1),
      username: data?.user?.uniqueId || '',
      nickname: data?.user?.nickname || '',
      raw: data
    });
  });
  connection.on(WebcastEvent.CHAT, data => {
    emitEvent('comment', {
      comment: data?.comment || '',
      username: data?.user?.uniqueId || '',
      nickname: data?.user?.nickname || ''
    });
  });
  connection.on(WebcastEvent.SHARE, data => {
    emitEvent('share', {
      username: data?.user?.uniqueId || data?.uniqueId || '',
      nickname: data?.user?.nickname || ''
    });
  });
  connection.on('error', error => {
    console.error('TikTok connection error:', error?.message || error);
    status('error', error?.message || 'Lỗi kết nối TikTok LIVE.');
  });
  connection.on('disconnected', () => {
    if (liveConnection === connection) {
      liveConnection = null;
      activeUsername = '';
      isConnecting = false;
      status('disconnected', 'Kết nối TikTok LIVE đã đóng.');
    }
  });

  try {
    await connection.connect();
    if (liveConnection === connection) {
      isConnecting = false;
      status('connected', `Đã kết nối LIVE @${username}.`);
    }
    return { username };
  } catch (error) {
    if (liveConnection === connection) {
      liveConnection = null;
      activeUsername = '';
    }
    isConnecting = false;
    status('error', error?.message || 'Không thể kết nối. Tài khoản có thể chưa LIVE.');
    throw error;
  }
}

app.get('/', (_req, res) => {
  res.type('text').send('TikTok LIVE Sound Alert backend is running. Connect via WebSocket.');
});
app.get('/health', (_req, res) => {
  res.json({ ok: true, username: activeUsername || null, connected: Boolean(liveConnection) });
});
app.post('/api/connect', async (req, res) => {
  try {
    const result = await connectLive(req.body?.url || req.body?.username);
    res.json({ ok: true, ...result });
  } catch (error) {
    res.status(400).json({ ok: false, error: error?.message || 'Connect failed' });
  }
});
app.post('/api/disconnect', async (_req, res) => {
  await disconnectLive();
  res.json({ ok: true });
});

wss.on('connection', socket => {
  socket.send(JSON.stringify({
    type: 'status',
    status: liveConnection ? 'connected' : 'disconnected',
    message: liveConnection ? `Đang nhận sự kiện từ @${activeUsername}.` : 'WebSocket đã kết nối. Chưa kết nối TikTok LIVE.',
    username: activeUsername || null
  }));
  socket.on('message', async raw => {
    let packet;
    try { packet = JSON.parse(raw.toString()); }
    catch { socket.send(JSON.stringify({ type: 'status', status: 'error', message: 'Lệnh gửi lên không phải JSON hợp lệ.' })); return; }
    try {
      if (packet.action === 'connect') {
        await connectLive(packet.url || packet.username || 'mouse6415');
      } else if (packet.action === 'disconnect' || packet.action === 'stop') {
        await disconnectLive();
      } else {
        socket.send(JSON.stringify({ type: 'status', status: 'error', message: 'Lệnh không được hỗ trợ.' }));
      }
    } catch (error) {
      socket.send(JSON.stringify({ type: 'status', status: 'error', message: error?.message || 'Không thể thực hiện lệnh.' }));
    }
  });
});

const port = Number(process.env.PORT || 10000);
server.listen(port, '0.0.0.0', () => {
  console.log(`Backend listening on port ${port}`);
  console.log('Default TikTok username: mouse6415');
});
