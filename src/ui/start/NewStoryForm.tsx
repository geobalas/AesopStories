import { useState } from 'react';
import type { StarterInput } from '../../format/starter';
import { slugify } from '../../format/starter';

const COLORS = ['#A65D57', '#3E7C8C', '#6B8E4E', '#8A6BB0', '#C07A2C', '#4D6A9C'];

export function NewStoryForm({
  onCreate,
  onCancel,
  folderNote,
}: {
  onCreate(input: StarterInput): void;
  onCancel(): void;
  folderNote?: string;
}) {
  const [title, setTitle] = useState('');
  const [characterName, setName] = useState('');
  const [color, setColor] = useState(COLORS[0]!);
  return (
    <form
      className="new-story"
      onSubmit={(e) => {
        e.preventDefault();
        onCreate({ title, characterName, color });
      }}
    >
      <label>
        Story title
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="The night shift"
        />
      </label>
      <label>
        First character's name
        <input value={characterName} onChange={(e) => setName(e.target.value)} placeholder="Sam" />
        {characterName.trim() ? (
          <small className="muted">Id: {slugify(characterName)}</small>
        ) : null}
      </label>
      <fieldset>
        <legend>Color</legend>
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className="swatch"
            aria-label={c}
            aria-pressed={c === color}
            style={{ background: c }}
            onClick={() => setColor(c)}
          />
        ))}
      </fieldset>
      {folderNote ? <p className="muted">{folderNote}</p> : null}
      <div className="row">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn primary" disabled={!characterName.trim()}>
          Create story
        </button>
      </div>
    </form>
  );
}
