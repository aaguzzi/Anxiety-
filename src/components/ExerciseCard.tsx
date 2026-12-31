import { Category, Exercise } from '../types';
import { categoryMeta } from '../data/exercises';
import { useHyphenated } from '../hooks/useHyphenated';

interface Props {
  exercise: Exercise;
  onClick: (exercise: Exercise) => void;
  completed?: boolean;
}

/** A category's pill: a pale tint of its colour with the words in its dark shade. Its emoji is not
    read out (as the Toolbox's chips'), only its name: in a span of its own, inside one span with the
    name, so the pill still lays them out as one run of words (it is a flex box). */
export function CategoryBadge({ category }: { category: Category }) {
  const meta = categoryMeta[category];
  return (
    <span className="badge badge-cat" style={{ backgroundColor: `${meta.color}29`, color: meta.ink }}>
      <span><span aria-hidden="true">{meta.emoji} </span>{meta.label}</span>
    </span>
  );
}

export default function ExerciseCard({ exercise, onClick, completed = false }: Props) {
  const meta = categoryMeta[exercise.category];
  // A word of the title wider than the card at large text breaks with a hyphen.
  const [titleRef, title] = useHyphenated<HTMLSpanElement>(exercise.title);

  return (
    <button
      type="button"
      className="exercise-card"
      style={{ borderColor: completed ? `${meta.color}40` : 'transparent' }}
      onClick={() => onClick(exercise)}
    >
      <span className="exercise-card-top">
        <span className="exercise-card-titles">
          <span className="exercise-card-title" ref={titleRef}>
            {/* Done today: a tick, then a space, so a long title can start a line of its own after it
                rather than being joined to it ('✓Physiological'). The space is drawn 0 wide; the
                tick's margin is the gap. A screen reader hears 'Done today.' before the title, not
                the tick's name. */}
            {completed && <><span className="sr-only">Done today. </span><span className="exercise-card-tick" aria-hidden="true">✓</span><span className="exercise-card-tick-gap"> </span></>}
            {title}
          </span>
          <span className="exercise-card-subtitle">{exercise.subtitle}</span>
        </span>
      </span>
      <span className="exercise-card-desc">{exercise.description}</span>
      <span className="exercise-card-footer">
        <CategoryBadge category={exercise.category} />
        <span className="badge badge-duration">{exercise.duration}</span>
      </span>
    </button>
  );
}
