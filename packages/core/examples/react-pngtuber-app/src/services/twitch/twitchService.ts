/**
 * Subscribes to Twitch chat over EventSub WebSocket and delivers queued
 * messages in batches.
 */

export interface TwitchChatMessage {
  id: string;
  userName: string;
  userComment: string;
  publishedAt: string;
}

interface ConnectTwitchChatOptions {
  channelLogin: string;
  pollInterval: number;
  onComments: (messages: TwitchChatMessage[]) => void;
  onTokenExpired?: () => void;
  token: string;
  clientId: string;
}

let ws: WebSocket | null = null;
let buffer: TwitchChatMessage[] = [];
let pollTimer: number | null = null;
let reconnectInProgress = false;
const processedMessageIds = new Set<string>();

export async function connectTwitchChat(
  options: ConnectTwitchChatOptions,
): Promise<WebSocket> {
  if (ws && ws.readyState === WebSocket.OPEN) {
    return ws;
  }

  if (ws) {
    disconnectTwitchChat();
  }

  const {
    channelLogin,
    pollInterval,
    onComments,
    onTokenExpired,
    token,
    clientId,
  } = options;

  await cleanupExistingSubscriptions(token, clientId);

  const broadcasterResponse = await fetch(
    `https://api.twitch.tv/helix/users?login=${encodeURIComponent(channelLogin)}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Client-Id': clientId,
      },
    },
  );
  if (broadcasterResponse.status === 401) {
    onTokenExpired?.();
    throw new Error('Twitch token expired');
  }

  const broadcasterId = (await broadcasterResponse.json()).data?.[0]?.id;
  if (!broadcasterId) {
    throw new Error('Invalid Twitch channel login');
  }

  const validateResponse = await fetch('https://id.twitch.tv/oauth2/validate', {
    headers: { Authorization: `OAuth ${token}` },
  });
  if (validateResponse.status === 401) {
    onTokenExpired?.();
    throw new Error('Twitch token expired');
  }

  const { user_id: userId } = await validateResponse.json();
  if (!userId) {
    throw new Error('Twitch token owner id was not found');
  }

  ws = new WebSocket('wss://eventsub.wss.twitch.tv/ws');
  attachHandlers();

  pollTimer = window.setInterval(() => {
    if (buffer.length > 0) {
      const messages = buffer.splice(0, buffer.length);
      onComments(messages);
    }
  }, pollInterval);

  return ws;

  async function cleanupExistingSubscriptions(
    accessToken: string,
    twitchClientId: string,
  ) {
    try {
      const response = await fetch(
        'https://api.twitch.tv/helix/eventsub/subscriptions',
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Client-Id': twitchClientId,
          },
        },
      );

      if (!response.ok) {
        return;
      }

      const data = await response.json();
      const subscriptions = data.data || [];

      for (const subscription of subscriptions) {
        if (
          subscription.type === 'channel.chat.message' &&
          subscription.transport?.method === 'websocket'
        ) {
          await fetch(
            `https://api.twitch.tv/helix/eventsub/subscriptions?id=${subscription.id}`,
            {
              method: 'DELETE',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Client-Id': twitchClientId,
              },
            },
          );
        }
      }
    } catch (error) {
      console.warn('Failed to clean up existing Twitch subscriptions:', error);
    }
  }

  function attachHandlers() {
    if (!ws) {
      return;
    }

    ws.onmessage = handleWsMessage;

    ws.onclose = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
      }
      buffer = [];

      if (!reconnectInProgress) {
        ws = null;
      }
    };

    ws.onerror = (error) => {
      console.error('Twitch WebSocket error:', error);
    };
  }

  async function subscribe(sessionId: string) {
    const response = await fetch(
      'https://api.twitch.tv/helix/eventsub/subscriptions',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Client-Id': clientId,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'channel.chat.message',
          version: '1',
          condition: {
            broadcaster_user_id: broadcasterId,
            user_id: userId,
          },
          transport: {
            method: 'websocket',
            session_id: sessionId,
          },
        }),
      },
    );

    if (!response.ok) {
      if (response.status === 401) {
        onTokenExpired?.();
        throw new Error('Twitch token expired');
      }

      const errorData = await response.json();
      throw new Error(
        `Twitch EventSub subscription failed: ${JSON.stringify(errorData)}`,
      );
    }
  }

  function reconnect(url: string) {
    reconnectInProgress = true;
    const previousWs = ws;
    ws = new WebSocket(url);
    attachHandlers();

    ws.onopen = () => {
      reconnectInProgress = false;
      if (previousWs && previousWs.readyState === WebSocket.OPEN) {
        previousWs.close();
      }
    };
  }

  async function handleWsMessage(event: MessageEvent) {
    try {
      const message = JSON.parse(event.data);
      const type = message.metadata?.message_type;

      if (type === 'session_welcome') {
        await subscribe(message.payload.session.id);
        const events = [
          { type: 'channel.follow', version: '2', condition: { broadcaster_user_id: broadcasterId, moderator_user_id: userId } },
          { type: 'channel.subscribe', version: '1', condition: { broadcaster_user_id: broadcasterId } },
          { type: 'channel.subscription.gift', version: '1', condition: { broadcaster_user_id: broadcasterId } },
          { type: 'channel.subscription.message', version: '1', condition: { broadcaster_user_id: broadcasterId } },
          { type: 'channel.cheer', version: '1', condition: { broadcaster_user_id: broadcasterId } },
          { type: 'channel.raid', version: '1', condition: { to_broadcaster_user_id: broadcasterId } },
        ];
        await Promise.allSettled(events.map(async (event) => {
          const response = await fetch('https://api.twitch.tv/helix/eventsub/subscriptions', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Client-Id': clientId,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              ...event,
              transport: {
                method: 'websocket',
                session_id: message.payload.session.id,
              },
            }),
          });
          console.info('Codeyverse event:', event.type, response.status);
        }));

        return;
      }

      if (type === 'session_reconnect') {
        reconnect(message.payload.session.reconnect_url);
        return;
      }

      
      if (type === 'notification') {
        const eventType = message.payload.subscription.type;
        const event = message.payload.event;
        const reactions: Record<string, string> = {
          'channel.follow': 'NEW PIXEL DETECTED! Welcome a new Pixel to the Codeyverse!',
          'channel.subscribe': 'PIXEL UPGRADE! Celebrate a new subscription!',
          'channel.subscription.gift': 'PIXEL MULTIPLICATION! Celebrate gifted subscriptions!',
          'channel.subscription.message': 'PIXEL LOYALTY! Celebrate a returning subscriber!',
          'channel.cheer': 'PIXEL POWER SURGE! Celebrate the Bits!',
          'channel.raid': 'Celebrate an incoming raid with chaotic excitement!',
        };
        const reaction = reactions[eventType];
        if (reaction) {
          const id = message.metadata.message_id;
          if (processedMessageIds.has(id)) return;
          processedMessageIds.add(id);
          if (eventType === 'channel.subscribe' && event.is_gift) return;
          window.dispatchEvent(new CustomEvent('codeyverse-event', {
            detail: {
              reaction,
              name: event.is_anonymous ? 'Anonymous Pixel' : (event.user_name || event.from_broadcaster_user_name || 'Pixel'),
              count: event.total || event.bits || event.viewers || event.cumulative_months || 1,
            },
          }));
          return;
        }
      }

      if (type === 'session_keepalive' || type === 'revocation') {
        return;
      }

      if (
        type === 'notification' &&
        message.payload.subscription.type === 'channel.chat.message'
      ) {
        const messageId = message.payload.event.message_id;
        if (processedMessageIds.has(messageId)) {
          return;
        }

        processedMessageIds.add(messageId);
        buffer.push({
          id: messageId,
          userName: message.payload.event.chatter_user_name,
          userComment: message.payload.event.message.text,
          publishedAt: new Date().toISOString(),
        });
      }
    } catch (error) {
      console.error('Error handling Twitch WebSocket message:', error);
    }
  }
}

export function disconnectTwitchChat() {
  if (ws) {
    ws.close();
    ws = null;
  }

  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  buffer = [];
  reconnectInProgress = false;
  processedMessageIds.clear();
}
