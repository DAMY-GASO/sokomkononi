/**
 * User WebSocket client — /ws/user/?token=<jwt>
 *
 * Inapokea matukio ya mtumiaji kutoka UserConsumer (group `user_{id}`):
 * ujumbe/ofa/deal_update za rooms ZOTE za mtumiaji, si room moja tu.
 * Inatumia reconnect + heartbeat ya DealWebSocket.
 */
import { DealWebSocket } from "./dealWebSocket";

const WS_BASE =
  import.meta.env.VITE_WS_BASE_URL || "wss://api.sokomkononi.co.tz";

export class UserWebSocket extends DealWebSocket {
  constructor({ token, onMessage, onStatusChange }) {
    super({ roomId: null, token, onMessage, onStatusChange });
  }

  get url() {
    return `${WS_BASE}/ws/user/?token=${encodeURIComponent(this.token)}`;
  }
}
