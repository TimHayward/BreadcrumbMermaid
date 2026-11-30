import React, { useEffect, useRef, useState } from 'react';

// A small modal form for menu actions that need typed values.
//
// fields: [{ name, label, type, value, ... }] where type is
//   'text' | 'number' (min, max, step, placeholder) | 'select' (options: [{ value, label }])
//   'color' (value null means "use the default"; fallback is the colour shown then)
//   'heading' (a caption that groups the fields after it)
//   'checkbox' (value true/false) | 'date' (a date picker; value YYYY-MM-DD)
//   'checklist' (options: [{ value, label }]; value is the array of checked values)
// Any field may have `when(values)`: it is shown (and its value used) only
// while that returns true. `hint` is a short note shown under the field.
// onSubmit(values) applies the change and returns an error message to keep the
// dialog open, or nothing to close it. `extra` adds a secondary action button
// ({ label, onSelect }) that closes the dialog. onSubmit may be async; the
// buttons are disabled while it runs. `wide` lays the fields out in two
// columns; `medium` keeps one column with more room. With no fields it is a confirmation, and
// `danger` styles the submit button for a destructive action.
const EMPTY = { color: null, checkbox: false, checklist: [] };

export default function FormDialog({ title, description, fields = [], submitLabel = 'Apply', onSubmit, onClose, extra, wide, medium, danger }) {
  const dialog = useRef(null);
  const [values, setValues] = useState(() =>
    Object.fromEntries(fields.filter((f) => f.name).map((f) => [f.name, f.value ?? EMPTY[f.type] ?? '']))
  );
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.open && element.close();
  }, []);

  const set = (name, value) => setValues((current) => ({ ...current, [name]: value }));

  async function submit(event) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    let message;
    try {
      message = await onSubmit(Object.fromEntries(fields.filter((f) => f.name).map((f) => [f.name, !f.when || f.when(values) ? values[f.name] : EMPTY[f.type] ?? ''])));
    } catch (failure) {
      message = String(failure?.message || failure);
    }
    if (message) {
      setError(message);
      setPending(false);
    } else {
      onClose();
    }
  }

  let focused = false;
  const autoFocus = () => {
    if (focused) return false;
    focused = true;
    return true;
  };

  return (
    <dialog
      ref={dialog}
      className={`form-dialog${wide ? ' form-dialog-wide' : ''}${medium ? ' form-dialog-medium' : ''}`}
      aria-labelledby="form-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form onSubmit={submit}>
        <h2 id="form-dialog-title">{title}</h2>
        {description && <p className="form-description">{description}</p>}
        {fields.length > 0 && <div className="form-fields">
          {fields.map((field, index) => {
            if (field.when && !field.when(values)) return null;
            const hint = field.hint && <small className="form-hint">{field.hint}</small>;
            if (field.type === 'heading') {
              return <h3 key={`h-${index}`} className="form-heading">{field.label}</h3>;
            }
            if (field.type === 'color') {
              const value = values[field.name];
              const isDefault = value === null;
              return (
                <div className="form-field form-color" key={field.name}>
                  <span>{field.label}</span>
                  <input
                    type="color"
                    aria-label={field.label}
                    value={value ?? field.fallback ?? '#000000'}
                    autoFocus={autoFocus()}
                    onChange={(e) => set(field.name, e.target.value)}
                  />
                  <label className="form-default">
                    <input
                      type="checkbox"
                      checked={isDefault}
                      onChange={(e) => set(field.name, e.target.checked ? null : field.fallback ?? '#000000')}
                    />
                    Default
                  </label>
                </div>
              );
            }
            if (field.type === 'checkbox') {
              return (
                <label className="form-field form-check" key={field.name}>
                  <input type="checkbox" checked={values[field.name]} autoFocus={autoFocus()} onChange={(e) => set(field.name, e.target.checked)} />
                  <span>{field.label}{hint}</span>
                </label>
              );
            }
            if (field.type === 'checklist') {
              const checked = values[field.name];
              return (
                <div className="form-field form-checklist" key={field.name} role="group" aria-label={field.label}>
                  <span>{field.label}</span>
                  <div>
                    {field.options.length ? field.options.map((option) => (
                      <label key={option.value}>
                        <input
                          type="checkbox"
                          checked={checked.includes(option.value)}
                          onChange={(e) => set(field.name, e.target.checked ? [...checked, option.value] : checked.filter((v) => v !== option.value))}
                        />
                        {option.label}
                      </label>
                    )) : <span className="form-hint">{field.empty ?? 'Nothing to choose.'}</span>}
                    {hint}
                  </div>
                </div>
              );
            }
            if (field.type === 'select') {
              return (
                <label className="form-field" key={field.name}>
                  <span>{field.label}</span>
                  <select value={values[field.name]} autoFocus={autoFocus()} onChange={(e) => set(field.name, e.target.value)}>
                    {field.options.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
              );
            }
            return (
              <label className="form-field" key={field.name}>
                <span>{field.label}</span>
                <input
                  type={['number', 'date'].includes(field.type) ? field.type : 'text'}
                  value={values[field.name]}
                  min={field.min}
                  max={field.max}
                  step={field.step}
                  placeholder={field.placeholder}
                  autoFocus={autoFocus()}
                  onChange={(e) => set(field.name, e.target.value)}
                />
                {hint}
              </label>
            );
          })}
        </div>}
        {error && <p role="alert" className="form-error">{error}</p>}
        <div className="form-actions">
          {extra && (
            <button
              type="button"
              className="form-extra"
              onClick={() => {
                onClose();
                extra.onSelect();
              }}
            >
              {extra.label}
            </button>
          )}
          <button type="button" onClick={onClose} disabled={pending} autoFocus={!fields.length || undefined}>Cancel</button>
          <button type="submit" className={danger ? 'primary danger' : 'primary'} disabled={pending}>{submitLabel}</button>
        </div>
      </form>
    </dialog>
  );
}
