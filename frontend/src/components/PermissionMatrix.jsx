export function PermissionMatrix({ registry, value, onChange, allowed, compact }) {
  const locked = !onChange;
  const privileged = new Set(registry.privileged);
  const isAllowed = (code) => !allowed || allowed.has(code);
  const rightsOf = (s) => [...Object.values(s.actions).map((a) => a.code), ...s.extras.map((x) => x.code)];
  const set = (codes, on) => {
    if (!onChange) return;
    const next = new Set(value);
    for (const code of codes) {
      if (!isAllowed(code)) continue;
      if (on) {
        next.add(code);
        const view = registry.dependencies[code];
        if (view && isAllowed(view)) next.add(view);
      } else {
        next.delete(code);
        // Removing View removes everything that depends on it.
        Object.entries(registry.dependencies).forEach(([c, v]) => v === code && isAllowed(c) && next.delete(c));
      }
    }
    onChange(next);
  };
  const screens = registry.sections.flatMap((s) => s.screens);
  const preset = (kind) => {
    if (!onChange) return;
    const next = new Set([...value].filter((c) => !isAllowed(c)));
    if (kind !== 'none')
      screens.forEach((s) => {
        const codes = kind === 'full' ? rightsOf(s) : [s.viewCode];
        codes.forEach((c) => isAllowed(c) && next.add(c));
      });
    onChange(next);
  };
  const toggleColumn = (action) => {
    const codes = screens.map((s) => s.actions[action]?.code).filter((c) => !!c && isAllowed(c));
    const allOn = codes.every((c) => value.has(c));
    set(codes, !allOn);
  };
  const rowSet = (s, kind) => {
    if (kind === 'none') return set([s.viewCode], false);
    if (kind === 'read') {
      const others = rightsOf(s).filter((c) => c !== s.viewCode);
      const next = new Set(value);
      others.forEach((c) => isAllowed(c) && next.delete(c));
      if (isAllowed(s.viewCode)) next.add(s.viewCode);
      onChange?.(next);
      return;
    }
    set(rightsOf(s), true);
  };
  const onCount = registry.all.filter((c) => value.has(c)).length;
  const colspan = registry.actions.length + (locked ? 1 : 2);
  const title = (code, description) =>
    description +
    (privileged.has(code) ? ' (sensitive)' : '') +
    (!locked && !isAllowed(code) ? ' — you do not hold this right yourself' : '');
  return (
    <div className="pg">
      {!locked && (
        <div className="pg-toolbar">
          <div className="pg-presets">
            <span className="text-sm text-muted">Quick set:</span>
            <button type="button" className="btn btn-secondary btn-xs" onClick={() => preset('none')}>
              <i className="fa-solid fa-ban" /> No access
            </button>
            <button type="button" className="btn btn-secondary btn-xs" onClick={() => preset('read')}>
              <i className="fa-regular fa-eye" /> View only
            </button>
            <button type="button" className="btn btn-secondary btn-xs" onClick={() => preset('full')}>
              <i className="fa-solid fa-check-double" /> Full access
            </button>
          </div>
          <div className="pg-legend">
            <span>
              <i className="fa-solid fa-triangle-exclamation" style={{ color: 'var(--warning)' }} /> Sensitive right
            </span>
            <span className="text-sm">
              <strong>{onCount}</strong> <span className="text-muted">of {registry.all.length} rights</span>
            </span>
          </div>
        </div>
      )}
      <div className="table-wrap">
        <table className={`pg-table ${compact ? 'pg-compact' : ''}`}>
          <thead>
            <tr>
              <th className="pg-module-col">Module</th>
              {registry.actions.map((a) => (
                <th key={a.key} className="pg-col">
                  {locked ? (
                    <span>
                      <i className={`fa-solid ${a.icon}`} /> {a.label}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="pg-colbtn"
                      onClick={() => toggleColumn(a.key)}
                      title={`Toggle ${a.label.toLowerCase()} for every module`}
                    >
                      <i className={`fa-solid ${a.icon}`} /> {a.label}
                    </button>
                  )}
                </th>
              ))}
              {!locked && <th className="pg-quick-col">Row</th>}
            </tr>
          </thead>
          {registry.sections.map((section) => (
            <tbody key={section.name}>
              <tr className="pg-section">
                <td colSpan={colspan}>{section.name}</td>
              </tr>
              {section.screens.map((s) => {
                const visible = value.has(s.viewCode);
                return (
                  <tr key={s.key} className={`pg-row ${visible ? '' : 'is-off'}`}>
                    <td>
                      <div className="pg-module">
                        <span className="pg-ico">
                          <i className={`fa-solid ${s.icon}`} />
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div className="pg-name">{s.label}</div>
                          {!compact && <div className="cell-sub">{s.description}</div>}
                          {s.extras.length > 0 && (
                            <div className="pg-extras">
                              {s.extras.map((x) => (
                                <label key={x.code} className="pg-chip" title={title(x.code, x.description)}>
                                  <input
                                    type="checkbox"
                                    checked={value.has(x.code)}
                                    disabled={locked || !isAllowed(x.code)}
                                    onChange={(e) => set([x.code], e.target.checked)}
                                  />
                                  <i className="fa-solid fa-check pg-chip-mark" /> {x.label}
                                  {privileged.has(x.code) && (
                                    <i
                                      className="fa-solid fa-triangle-exclamation"
                                      style={{ color: 'var(--warning)', fontSize: 10 }}
                                    />
                                  )}
                                </label>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    {registry.actions.map((a) => {
                      const right = s.actions[a.key];
                      if (!right)
                        return (
                          <td key={a.key} className="pg-cell">
                            <span className="pg-na" title="Not applicable to this module">
                              —
                            </span>
                          </td>
                        );
                      return (
                        <td key={a.key} className="pg-cell">
                          <label className="pg-box" title={title(right.code, right.description)}>
                            <input
                              type="checkbox"
                              checked={value.has(right.code)}
                              disabled={locked || !isAllowed(right.code)}
                              aria-label={`${s.label}: ${a.label}`}
                              onChange={(e) => set([right.code], e.target.checked)}
                            />
                            <span className="pg-mark">
                              <i className="fa-solid fa-check" />
                            </span>
                            {privileged.has(right.code) && <i className="fa-solid fa-triangle-exclamation pg-priv" />}
                          </label>
                        </td>
                      );
                    })}
                    {!locked && (
                      <td className="pg-quick">
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon btn-xs"
                          onClick={() => rowSet(s, 'full')}
                          title={`Everything in ${s.label}`}
                        >
                          <i className="fa-solid fa-check-double" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon btn-xs"
                          onClick={() => rowSet(s, 'read')}
                          title="View only"
                        >
                          <i className="fa-regular fa-eye" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon btn-xs"
                          onClick={() => rowSet(s, 'none')}
                          title={`No access to ${s.label}`}
                        >
                          <i className="fa-solid fa-ban" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}
/** What the menu of a holder of `codes` will show, with their rights per screen. */
export function MenuPreview({ registry, codes }) {
  const screens = registry.sections.flatMap((s) => s.screens).filter((s) => codes.has(s.viewCode));
  return (
    <ul className="menu-preview">
      {screens.length === 0 && <li className="mp-empty">No screens. Only My Account and Notifications.</li>}
      {screens.map((s) => {
        const rights = [
          ...registry.actions.filter((a) => s.actions[a.key] && codes.has(s.actions[a.key].code)).map((a) => a.label),
          ...s.extras.filter((x) => codes.has(x.code)).map((x) => x.label),
        ];
        return (
          <li key={s.key}>
            <span className="mp-ico">
              <i className={`fa-solid ${s.icon}`} />
            </span>
            <span className="mp-body">
              <span className="mp-name">{s.label}</span>
              <span className="mp-rights">
                {rights.map((r) => (
                  <span key={r}>{r}</span>
                ))}
              </span>
            </span>
          </li>
        );
      })}
      <li className="mp-fixed">
        <span className="mp-ico">
          <i className="fa-solid fa-user-gear" />
        </span>
        <span className="mp-body">
          <span className="mp-name">My Account · Notifications</span>
          <span className="text-xs text-muted">Always available</span>
        </span>
      </li>
    </ul>
  );
}
export function SodWarnings({ registry, codes }) {
  const hits = registry.sod.filter((r) => codes.has(r.first) && codes.has(r.second));
  if (hits.length === 0)
    return (
      <div className="sod-ok">
        <i className="fa-solid fa-circle-check" /> No segregation-of-duties conflicts.
      </div>
    );
  return (
    <div className="sod-list">
      {hits.map((h) => (
        <div key={h.id} className="sod-item">
          <i className="fa-solid fa-triangle-exclamation" />
          <div>
            <div className="fw-600 text-sm">
              {h.id}: {registry.labels[h.first]} + {registry.labels[h.second]}
            </div>
            <div className="text-xs text-2">{h.risk}</div>
          </div>
        </div>
      ))}
    </div>
  );
}
