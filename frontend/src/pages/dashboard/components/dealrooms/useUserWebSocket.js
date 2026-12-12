import { useEffect, useRef, useState } from "react";
import { UserWebSocket } from "../../../../api/userWebSocket";

/**
 * Hook ya WebSocket ya mtumiaji (matukio ya rooms zote).
 *
 * @param {string|null} token — JWT access token (null = usiunganishe)
 * @param {function} onIncoming — callback ya kila tukio ({ type, payload })
 * @returns { status }
 */
export function useUserWebSocket({ token, onIncoming }) {
  const [status, setStatus] = useState("idle");
  const incomingRef = useRef(onIncoming);

  useEffect(() => {
    incomingRef.current = onIncoming;
  }, [onIncoming]);

  useEffect(() => {
    if (!token) {
      setStatus("idle");
      return undefined;
    }

    const client = new UserWebSocket({
      token,
      onMessage: (data) => incomingRef.current?.(data),
      onStatusChange: setStatus,
    });
    client.connect();

    return () => client.close();
  }, [token]);

  return { status };
}
