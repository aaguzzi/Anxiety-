import { useState } from 'react';
import { Exercise, Category } from '../types';
import { exercises, categoryMeta } from '../data/exercises';
import ExerciseCard from './ExerciseCard';
import SosSpace from './SosSpace';

interface Props {
  onOpenExercise: (exercise: Exercise) => void;
  completedToday: string[];
}

type Filter = 'all' | Category;

export default function Toolbox({ onOpenExercise, completedToday }: Props) {
  const [filter, setFilter] = useState<Filter>('all');

  const filtered = filter === 'all'
    ? exercises
    : exercises.filter(e => e.category === filter);

  const all = `${exercises.length} ACT-based practices`;
  const categories = Object.entries(categoryMeta) as [Category, typeof categoryMeta[Category]][];

  return (
    <div>
      <div className="toolbox-header">
        <div className="tab-corner"><SosSpace /></div>
        <div className="toolbox-title" role="heading" aria-level={1}>Toolbox</div>
        {/* With a filter on, how many of them it shows ('3 of 14 practices'), read out as it changes.
            The line keeps the height of the All text whatever the filter (an unseen copy of it under
            the words shown), so the chips and the list below never move under the finger: at large
            text on a narrow phone the All text takes two lines where '3 of 14 practices' takes one. */}
        <div className="toolbox-sub">
          <span className="toolbox-sub-room" aria-hidden="true">{all}</span>
          <span aria-live="polite">
            {filter === 'all'
              ? all
              : `${filtered.length} of ${exercises.length} practice${exercises.length !== 1 ? 's' : ''}`}
          </span>
        </div>
      </div>

      <div className="filter-scroll">
        {/* Which is on, said as well as shown (aria-pressed); the emoji not read out. One span in
            each, so the chip lays out its words as one, as before. */}
        <button
          className={`filter-chip ${filter === 'all' ? 'active' : ''}`}
          onClick={() => setFilter('all')}
          aria-pressed={filter === 'all'}
        >
          All
        </button>
        {categories.map(([key, meta]) => (
          <button
            key={key}
            className={`filter-chip ${filter === key ? 'active' : ''}`}
            onClick={() => setFilter(key)}
            aria-pressed={filter === key}
            style={filter === key ? {} : { borderColor: `${meta.color}50` }}
          >
            <span><span aria-hidden="true">{meta.emoji} </span>{meta.label}</span>
          </button>
        ))}
      </div>

      <div className="toolbox-list">
        {filtered.map(ex => (
          <ExerciseCard
            key={ex.id}
            exercise={ex}
            onClick={onOpenExercise}
            completed={completedToday.includes(ex.id)}
          />
        ))}
      </div>
      <div style={{ height: 16 }} />
    </div>
  );
}
