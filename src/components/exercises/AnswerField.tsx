import { KeyboardEvent, TextareaHTMLAttributes, useLayoutEffect, useRef } from 'react';

// The browser sizes the field to what is in it (Chrome 123 and later); else it is done here.
const SIZES_ITSELF = typeof CSS !== 'undefined' && !!CSS.supports?.('field-sizing', 'content');

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange' | 'rows'> & {
  value: string;
  onValue: (value: string) => void;
  /** What Enter does (the keyboard's Done or Next key); without it, Enter puts the keyboard away. */
  onEnter?: () => void;
};

/**
 * A short written answer (an intention, a thought, where a feeling is): one line tall, like a text
 * field, and a line taller for each line its words wrap onto, so the whole answer, and the whole of
 * what it asks for before anything is written, shows at any text size and width. Enter never starts
 * a new line: it does what the keyboard's key says (enterKeyHint). A line break that is pasted in
 * becomes a space, so the answer is kept as one line, as a text field keeps it. It looks as the field
 * it replaces (its own class: .label-input, .form-input and the like); .answer-field makes it grow.
 */
export default function AnswerField({ value, onValue, onEnter, onKeyDown, className, ...rest }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || SIZES_ITSELF) return;
    const fit = () => {
      el.style.height = 'auto';
      const cs = getComputedStyle(el);
      el.style.height = `${el.scrollHeight + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth)}px`;
    };
    fit();
    // Again when its width changes (the screen, the text size) or a font comes in.
    let width = el.clientWidth;
    const resized = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    resized.observe(el);
    document.fonts?.addEventListener('loadingdone', fit);
    return () => {
      resized.disconnect();
      document.fonts?.removeEventListener('loadingdone', fit);
    };
  }, [value, rest.placeholder]);

  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (onEnter) onEnter();
    else e.currentTarget.blur();
  };

  return (
    <textarea
      ref={ref}
      rows={1}
      enterKeyHint="done"
      {...rest}
      className={className ? `answer-field ${className}` : 'answer-field'}
      value={value}
      onChange={e => onValue(e.target.value.replace(/\r\n?|\n/g, ' '))}
      onKeyDown={keyDown}
    />
  );
}
