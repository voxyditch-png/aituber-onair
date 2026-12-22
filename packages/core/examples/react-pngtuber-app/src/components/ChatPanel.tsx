import "./codey-ambient.css";
import type { ChatMessage } from '../types/chat';
import type { VisualSettings } from '../types/settings';
import type { AvatarImageUrls } from './AvatarPanel';
import type { PngTuberEmotionReaction } from '../lib/pngtuberEmotionEffects';
import type { EmotionEffectAnchor } from '../lib/emotionEffectAnchor';
import { AvatarBackground } from './AvatarPanel';
import { ChatLog } from './ChatLog';
import { ChatInput, type ChatVoiceInputProps } from './ChatInput';

interface ChatPanelProps {
  voiceInput: ChatVoiceInputProps;
  messages: ChatMessage[];
  partialResponse: string;
  isProcessing: boolean;
  onSend: (text: string) => void;
  mouthLevel: number;
  isSpeaking: boolean;
  backgroundImageUrl?: string | null;
  avatarImageUrls?: AvatarImageUrls;
  avatarReaction?: PngTuberEmotionReaction | null;
  visual: VisualSettings;
  effectAnchor: EmotionEffectAnchor;
  onEffectAnchorChange: (anchor: EmotionEffectAnchor) => void;
  onEffectAnchorReset: () => void;
  onToggleSettings: () => void;
}

export function ChatPanel({
  messages,
  partialResponse,
  isProcessing,
  onSend,
  mouthLevel,
  isSpeaking,
  backgroundImageUrl,
  avatarImageUrls,
  avatarReaction,
  visual,
  effectAnchor,
  onEffectAnchorChange,
  onEffectAnchorReset,
  onToggleSettings,
  voiceInput,
}: ChatPanelProps) {
  const isBroadcast = visual.layoutMode === 'broadcast';
  const shouldShowInput = !isBroadcast || visual.showInputInBroadcast;
  const latestAssistantMessage = [...messages]
    .reverse()
    .find((message) => message.role === 'assistant');
  const broadcastCaption =
    partialResponse || latestAssistantMessage?.content.trim() || '';
  const panelStyle =
    visual.backgroundMode === 'green'
      ? { backgroundColor: '#00ff00' }
      : backgroundImageUrl
        ? {
            backgroundImage: `radial-gradient(ellipse at 20% 40%, rgba(255,0,150,0.12), transparent 55%), radial-gradient(ellipse at 80% 60%, rgba(0,220,255,0.12), transparent 55%), url(${backgroundImageUrl})`,
        animation: 'none',
            backgroundSize: 'contain', backgroundRepeat: 'no-repeat',
            backgroundPosition: 'center',
          }
        : undefined;

  return (
    <div
      className={`chat-panel${isBroadcast ? ' chat-panel-broadcast' : ''}${
        isBroadcast && shouldShowInput ? ' chat-panel-broadcast-input' : ''
      }`}
      style={{ ...panelStyle, position: 'relative', isolation: 'isolate' }}
      >
        {panelStyle?.backgroundImage && (
          <video
            src="/codey-background-silent.mp4"
            autoPlay
            loop
            muted
            playsInline
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              pointerEvents: 'none',
              zIndex: -1,
            }}
          />
        )}
      <button
        type="button"
        className="settings-button chat-settings-button"
        onClick={onToggleSettings}
        aria-label="Settings"
      >
        ⚙
      </button>
      <AvatarBackground
        mouthLevel={mouthLevel}
        isSpeaking={isSpeaking}
        avatarImageUrls={avatarImageUrls}
        avatarReaction={avatarReaction}
        reactionControlMode={visual.pngtuberReactionControlMode}
        emotionEffectMap={visual.pngtuberEmotionEffectMap}
        effectAnchor={effectAnchor}
        onEffectAnchorChange={onEffectAnchorChange}
        onEffectAnchorReset={onEffectAnchorReset}
      />
      {isBroadcast ? (
        broadcastCaption && (
          <div className="broadcast-caption">{broadcastCaption}</div>
        )
      ) : (
        <ChatLog messages={messages} partialResponse={partialResponse} />
      )}
      {shouldShowInput && (
        <ChatInput onSend={onSend} disabled={isProcessing} voice={voiceInput} />
      )}
    </div>
  );
}
