import { KeyboardEvent, MutableRefObject, TextareaHTMLAttributes, useLayoutEffect, useRef } from 'react';

// The browser sizes the field to what is in it (Chrome 123 and later); else it is done here.
const SIZES_ITSELF = typeof CSS !== 'undefined' && !!CSS.supports?.('field-sizing', 'content');

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange' | 'rows'> & {
  value: string;
  onValue: (value: string) => void;
  /** What Enter does (the keyboard's Done or Next key); without it, Enter puts the keyboard away. */
  onEnter?: () => void;
  /** The field itself, for whoever needs to measure or focus it. */
  fieldRef?: MutableRefObject<HTMLTextAreaElement | null>;
};

/**
 * A short written answer (an intention, a thought, where a feeling is): one line tall, like a text
 * field, and a line taller for each line its words wrap onto, so the whole answer, and the whole of
 * what it asks for before anything is written, shows at any text size and width. It is never shorter
 * than it is with nothing written: where its placeholder takes two lines (large text, a narrow phone),
 * it keeps those two lines' height once a word is typed, so the first letter does not shrink it and
 * move what is under it and beside it; only words longer than the placeholder make it taller. Enter
 * never starts a new line: it does what the keyboard's key says (enterKeyHint). A line break that is
 * pasted in becomes a space, so the answer is kept as one line, as a text field keeps it. It looks as
 * the field it replaces (its own class: .label-input, .form-input and the like); .answer-field makes
 * it grow.
 */
export default function AnswerField({ value, onValue, onEnter, onKeyDown, className, fieldRef, ...rest }: Props) {
  const own = useRef<HTMLTextAreaElement | null>(null);
  const ref = fieldRef ?? own;
  // What its height with nothing written was last measured for (width, font, placeholder, classes).
  const measured = useRef('');

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const borders = (cs: CSSStyleDeclaration) => parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
    const fit = (again = false) => {
      const cs = getComputedStyle(el);
      const now = [cs.width, cs.fontSize, cs.lineHeight, cs.fontFamily, el.placeholder, el.className].join('|');
      if (!el.getClientRects().length) measured.current = ''; // not laid out: measured once it is
      else if (again || now !== measured.current) {
        measured.current = now;
        // Its height with nothing written: an empty copy of it beside it, as wide, unseen, measured and
        // taken away before anything is drawn. Kept as its least height, in its own font's em, so a
        // change of text size changes it too, and it is measured again (below).
        const copy = el.cloneNode(false) as HTMLTextAreaElement;
        copy.removeAttribute('id');
        copy.setAttribute('aria-hidden', 'true');
        copy.tabIndex = -1;
        copy.value = '';
        Object.assign(copy.style, { position: 'absolute', left: '0', top: '0', visibility: 'hidden', pointerEvents: 'none', width: cs.width, height: '', minHeight: '' });
        el.after(copy);
        if (!SIZES_ITSELF) copy.style.height = `${copy.scrollHeight + borders(cs)}px`;
        const empty = parseFloat(getComputedStyle(copy).height); // as laid out, not as drawn (no transforms)
        copy.remove();
        el.style.minHeight = empty > 0 ? `${empty / parseFloat(cs.fontSize)}em` : '';
      }
      if (SIZES_ITSELF) return;
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight + borders(cs)}px`;
    };
    fit();
    // Again when its size changes (the screen, the text size) or a font comes in.
    const resized = new ResizeObserver(() => fit());
    resized.observe(el);
    const fonts = () => fit(true);
    document.fonts?.addEventListener('loadingdone', fonts);
    return () => {
      resized.disconnect();
      document.fonts?.removeEventListener('loadingdone', fonts);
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
