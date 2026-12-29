// The churn box, socket half. Everything TikTok-specific lives in this file
// pair (normalize.js + this) and speaks only the internal schema. When TikTok
// breaks signing, only this file changes.
// API verified against tiktok-live-connector 2.6.0 (tiktok-live-proto v3):
// TikTokLiveConnection, WebcastEvent.CHAT/GIFT/LIKE/FOLLOW/SHARE/SUBSCRIBE/
// ROOM_USER/ENVELOPE/LINK_MIC_BATTLE/LINK_MIC_ARMIES/LINK_MIC_BATTLE_PUNISH_FINISH,
// ControlEvent.ERROR/DISCONNECTED, signApiKey option, listeners registered BEFORE connect().
import { ControlEvent, TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';
import {
  normChat,
  normGift,
  normLike,
  normFollow,
  normShare,
  normSubscribe,
  normRoomUser,
  normEnvelope,
  normBattle,
} from './normalize.js';

export function connect(handle, { emit, status, signApiKey } = {}) {
  const conn = new TikTokLiveConnection(handle, {
    enableExtendedGiftInfo: true,
    ...(signApiKey ? { signApiKey } : {}),
  });
  // Register listeners BEFORE connect(): the initial signing response can
  // emit events before the connect() promise resolves (per 2.6.0 docs).
  const tag = (ev) => ({ platform: 'tiktok', ...ev });
  conn.on(WebcastEvent.CHAT, (e) => emit(tag(normChat(e))));
  conn.on(WebcastEvent.GIFT, (e) => emit(tag(normGift(e))));
  conn.on(WebcastEvent.LIKE, (e) => emit(tag(normLike(e))));
  if (WebcastEvent.FOLLOW)    conn.on(WebcastEvent.FOLLOW,    (e) => emit(tag(normFollow(e))));
  if (WebcastEvent.SHARE)     conn.on(WebcastEvent.SHARE,     (e) => emit(tag(normShare(e))));
  if (WebcastEvent.SUBSCRIBE) conn.on(WebcastEvent.SUBSCRIBE, (e) => emit(tag(normSubscribe(e))));
  if (WebcastEvent.ROOM_USER) conn.on(WebcastEvent.ROOM_USER, (e) => emit(tag(normRoomUser(e))));
  if (WebcastEvent.ENVELOPE)  conn.on(WebcastEvent.ENVELOPE,  (e) => emit(tag(normEnvelope(e))));
  if (WebcastEvent.LINK_MIC_BATTLE) {
    conn.on(WebcastEvent.LINK_MIC_BATTLE, (e) => emit(tag(normBattle(e, 'start'))));
  }
  if (WebcastEvent.LINK_MIC_ARMIES) {
    conn.on(WebcastEvent.LINK_MIC_ARMIES, (e) => emit(tag(normBattle(e, 'update'))));
  }
  if (WebcastEvent.LINK_MIC_BATTLE_PUNISH_FINISH) {
    conn.on(WebcastEvent.LINK_MIC_BATTLE_PUNISH_FINISH, (e) => emit(tag(normBattle(e, 'end'))));
  }
  if (ControlEvent.ERROR) {
    conn.on(ControlEvent.ERROR, (e) => emit({ type: 'system', text: 'error: ' + (e?.info ?? 'unknown'), ts: Date.now() }));
  }
  if (ControlEvent.DISCONNECTED) {
    // Connector 2.6.0 does not schedule automatic reconnects; report disconnected once.
    conn.on(ControlEvent.DISCONNECTED, () => {
      status?.('disconnected');
    });
  }
  return conn.connect().then((state) => {
    status?.('connected');
    return {
      ...state,
      disconnect() {
        try { conn.disconnect(); } catch { /* ignore */ }
      },
    };
  });
}
