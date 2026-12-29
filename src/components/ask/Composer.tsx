import { useEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
import { ArrowUp, LockKeyhole } from 'lucide-react';

export interface AskComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'hero' | 'follow';
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  placeholder?: string;
  autoFocus?: boolean;
  hint?: string;
}

const DEFAULT_HINTS: Record<'hero' | 'follow', string> = {
  hero: '问题与回答只保存在本机；新知识会先整理成学习小结，由你确认后才写入知识库。',
  follow: '继续追问会生成新的学习小结，之前的小结仍保留在「待整理」中，不会丢失。',
};

/**
 * 提问输入框：Enter 发送 / Shift+Enter 换行；中文输入法组词时的 Enter 不会误发送。
 * 首页 hero 与回答下方的“继续追问”共用同一套逻辑。
 */
export function AskComposer({
  value,
  onChange,
  onSubmit,
  loading = false,
  disabled = false,
  variant = 'hero',
  inputRef,
  placeholder,
  autoFocus = false,
  hint,
}: AskComposerProps) {
  const innerRef = useRef<HTMLTextAreaElement | null>(null);
  const blocked = disabled || loading;
  const canSend = !blocked && value.trim().length > 0;

  const assignRef = (el: HTMLTextAreaElement | null) => {
    innerRef.current = el;
    if (inputRef) inputRef.current = el;
  };

  // 随内容自动增高，超过上限后内部滚动。
  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const max = variant === 'hero' ? 280 : 200;
    const next = Math.min(el.scrollHeight, max);
    el.style.height = `${Math.max(next, 0)}px`;
    el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden';
  }, [value, variant]);

  const fire = () => {
    if (!canSend) return;
    onSubmit();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    // 输入法组词中（如拼音候选）按 Enter 只是确认候选词，不发送。
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    fire();
  };

  return (
    <form
      className={`ask-composer ask-composer--${variant}`}
      onSubmit={(event) => {
        event.preventDefault();
        fire();
      }}
    >
      <div className={`ask-composer-box${blocked ? ' is-disabled' : ''}`}>
        <textarea
          ref={assignRef}
          className="ask-composer-input"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            placeholder ?? (variant === 'hero' ? '此刻，你在想什么问题？' : '继续追问，或换一个角度问问…')
          }
          rows={variant === 'hero' ? 3 : 2}
          maxLength={600}
          disabled={blocked}
          autoFocus={autoFocus}
          aria-label={variant === 'hero' ? '输入你的问题' : '继续追问'}
          spellCheck={false}
        />
        <div className="ask-composer-bar">
          <div className="ask-composer-keys" aria-hidden="true">
            <span>
              <kbd>Enter</kbd> 发送
            </span>
            <span className="ask-composer-keys-sep">·</span>
            <span>
              <kbd>Shift</kbd>
              <span className="ask-composer-keys-plus">+</span>
              <kbd>Enter</kbd> 换行
            </span>
          </div>
          <button
            type="submit"
            className="ask-composer-send"
            disabled={!canSend}
            aria-label={variant === 'hero' ? '开始梳理并提问' : '发送继续追问'}
          >
            {loading ? (
              <>
                <span className="spinner" />
                <span>正在梳理</span>
              </>
            ) : (
              <>
                <span>{variant === 'hero' ? '开始梳理' : '继续提问'}</span>
                <ArrowUp size={15} strokeWidth={2.4} />
              </>
            )}
          </button>
        </div>
      </div>
      <p className="ask-composer-privacy">
        <LockKeyhole size={13} aria-hidden="true" />
        <span>{hint ?? DEFAULT_HINTS[variant]}</span>
      </p>
    </form>
  );
}
